// Changes to what the phone keeps for QR attendance, and what goes to the class page.
import { classesFor, readClosingCode, type QrResult, type QrStudent } from '../core/qr';
import type { Timetable } from '../core/timetable';
import { db, update } from '../store';
import type { QrData, QrRecord } from '../types';
import { classPage } from './api';

const blank = (): QrData => ({ classes: {}, records: [] });
export const qr = (): QrData => db.qr ?? blank();
const change = (edit: (q: QrData) => void) => update((d) => edit((d.qr ??= blank())));

export const setServer = (server: QrData['server']) => change((q) => (q.server = server));

export const page = () => {
  const server = db.qr?.server;
  return server ? classPage(server) : null;
};

export const record = (session: string) => db.qr?.records.find((r) => r.session === session);

/** The SAP class a result belongs to: chosen on this phone, or carried by the code. */
export const courseOf = (r: QrResult) => db.qr?.classes[r.classId]?.course || r.course;

const sameStudents = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/**
 * Keeps a result. A newer code of the same attendance replaces the older one,
 * and counts as not saved in SAP if the students differ.
 */
export async function keepResult(result: QrResult): Promise<'new' | 'same' | 'updated'> {
  const old = record(result.session);
  const same = !!old && sameStudents(old.present, result.present);
  const next: QrRecord = {
    ...result,
    added: old?.added ?? Date.now(),
    list: old?.list ?? db.qr?.classes[result.classId]?.students,
    ...(same && old.saved ? { saved: old.saved } : {}),
  };
  await change((q) => {
    q.records = [next, ...q.records.filter((r) => r.session !== result.session)]
      .sort((a, b) => b.started - a.started)
      .slice(0, 300);
  });
  return !old ? 'new' : same ? 'same' : 'updated';
}

/** Gets the class page's list, for showing names. Quietly does nothing when offline. */
export async function fetchNames(session: string) {
  const r = record(session);
  const server = page();
  if (!r || !server) return;
  try {
    const { students } = await server.roster(r.classId);
    await change((q) => {
      const found = q.records.find((x) => x.session === session);
      if (found) found.list = students.map(({ no, reg, name }) => ({ no, reg, name }));
    });
  } catch {
    /* names are a nicety; the numbers are enough to mark SAP */
  }
}

/**
 * Ticks "In SAP" on the class page. Only a tick, so nothing is said if it fails:
 * the phone may be offline or the page older. Get results tries again.
 */
async function tellPage(session: string) {
  try {
    await page()?.inSap(session);
  } catch {
    /* see above */
  }
}

export async function markSaved(session: string) {
  await change((q) => {
    const r = q.records.find((x) => x.session === session);
    if (r) r.saved = Date.now();
  });
  // Not waited for: a slow connection must not hold up the screen.
  void tellPage(session);
}

export const removeResult = (session: string) => change((q) => (q.records = q.records.filter((r) => r.session !== session)));

export const linkCourse = (classId: string, course: string) =>
  change((q) => (q.classes[classId] = { ...q.classes[classId], course }));

/** Downloads attendance the class page has and this phone does not. */
export async function getResults(): Promise<{ added: number; updated: number }> {
  const server = page();
  if (!server) return { added: 0, updated: 0 };
  const { sessions } = await server.state();
  const count = { added: 0, updated: 0 };
  for (const s of sessions.filter((s) => s.ended && s.present > 0)) {
    const old = record(s.id);
    // A saved result is looked at again when the page has no tick for it: the
    // marks may have been changed there, or the tick never arrived.
    if (old?.saved && old.present.length === s.present && s.sap !== null) continue;
    const code = (await server.session(s.id)).code;
    const result = code ? readClosingCode(code) : null;
    if (!result) continue;
    const what = await keepResult(result);
    if (what === 'new') count.added++;
    if (what === 'updated') count.updated++;
    if (what !== 'same') await fetchNames(s.id);
    else if (old?.saved && s.sap === null) await tellPage(s.id);
  }
  return count;
}

/** Sends the teacher's week, and any lists chosen on this phone, to the class page. */
export async function sendTimetable(t: Timetable, teacher: string): Promise<number> {
  const server = page();
  if (!server) return 0;
  const mine = qr().classes;
  const week = classesFor(t, { kind: 'teacher', name: teacher });
  // A list already on the page may be newer than the one here, so only missing ones are filled in.
  const listed = new Set((await server.state()).classes.filter((c) => c.count).map((c) => c.id));
  const missing = (id: string) => (listed.has(id) ? undefined : mine[id]?.students);
  if (week.length)
    await server.send(
      week.map((c) => ({ ...c, course: mine[c.id]?.course, students: missing(c.id) })),
      true,
    );
  const others = Object.entries(mine).filter(([id, c]) => c.name && !week.some((w) => w.id === id));
  if (others.length)
    await server.send(
      others.map(([id, c]) => ({ id, name: c.name, detail: c.detail, course: c.course, students: missing(id) })),
    );
  return week.length;
}

/**
 * Keeps a student list (and perhaps its SAP class) for one class, and sends it
 * to the class page if the phone is connected to it.
 * @param known whether the class page already has this class, and so its name
 * @returns whether it reached the class page
 */
export async function keepList(
  id: string,
  info: { name: string; detail: string },
  students: QrStudent[],
  course: string | undefined,
  known: boolean,
): Promise<boolean> {
  await change((q) => {
    q.classes[id] = {
      ...q.classes[id],
      // The page keeps the name it has; a class it does not know needs one from here.
      ...(known ? {} : info),
      ...(course ? { course } : {}),
      students,
    };
  });
  const server = page();
  if (!server) return false;
  await server.send([{ id, ...(known ? {} : info), course, students }]);
  return true;
}
