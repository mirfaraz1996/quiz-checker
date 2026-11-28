// Changes to what the phone keeps for QR attendance, and what goes to the class page.
import {
  classesFor,
  inSap,
  presentNow,
  readClosingCode,
  signature,
  type QrResult,
  type QrStudent,
} from '../core/qr';
import { addToSections, type SapList } from '../core/sapimport';
import type { Timetable } from '../core/timetable';
import { db, newId, update } from '../store';
import type { QrData, QrRecord } from '../types';
import { ApiError, classPage } from './api';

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
 * Keeps a result. A newer code of the same attendance replaces the older one.
 * Marks the teacher changed on this phone stay changed.
 */
export async function keepResult(result: QrResult): Promise<'new' | 'same' | 'updated'> {
  const old = record(result.session);
  const same = !!old && sameStudents(old.present, result.present);
  const next: QrRecord = {
    ...result,
    added: old?.added ?? Date.now(),
    list: old?.list ?? db.qr?.classes[result.classId]?.students,
    ...(same && !result.absent && old.absent ? { absent: old.absent } : {}),
    ...(old?.changes ? { changes: old.changes } : {}),
    ...(old?.mine ? { mine: old.mine } : {}),
    // SAP still holds what was saved then; `inSap` compares it with the marks now.
    ...(old?.saved ? { saved: old.saved, savedAs: old.savedAs ?? signature(presentNow(old)) } : {}),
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

/** The teacher's own mark for one student. It is kept here, then sent to the class page. */
export async function setMark(session: string, no: string, here: boolean) {
  const r = record(session);
  if (!r || presentNow(r).includes(no) === here) return;
  await change((q) => {
    const x = q.records.find((x) => x.session === session)!;
    if (x.saved && x.savedAs === undefined) x.savedAs = signature(presentNow(x));
    const changes = { ...x.changes, [no]: here };
    // With no class page to tell, a mark put back is no change at all.
    if (!q.server && x.present.includes(no) === here) delete changes[no];
    x.changes = Object.keys(changes).length ? changes : undefined;
    x.mine = x.mine?.includes(no) ? x.mine.filter((n) => n !== no) : [...(x.mine ?? []), no];
  });
}

const sending = new Map<string, Promise<{ sent: number; waiting: number }>>();

/**
 * Sends the teacher's changes to the class page, one at a time. Whatever does
 * not get there stays on this phone and is tried again another time.
 */
export function pushChanges(session: string): Promise<{ sent: number; waiting: number }> {
  const running = sending.get(session);
  if (running) return running;
  const job = (async () => {
    let sent = 0;
    const refused = new Set<string>();
    try {
      for (;;) {
        const server = page();
        const changes = record(session)?.changes ?? {};
        const no = Object.keys(changes).find((n) => !refused.has(n));
        if (!server || no === undefined) break;
        const here = changes[no];
        try {
          const code = (await server.mark(session, no, here)).code;
          const now = code ? readClosingCode(code) : null;
          await change((q) => {
            const x = q.records.find((x) => x.session === session);
            if (!x) return;
            if (x.saved && x.savedAs === undefined) x.savedAs = signature(presentNow(x));
            if (now) {
              x.present = now.present;
              x.total = now.total;
              x.absent = now.absent;
            } else {
              // Reopened on the page, so there is no closing code to read.
              x.present = here ? [...new Set([...x.present, no])] : x.present.filter((n) => n !== no);
              if (x.absent) x.absent = here ? x.absent.filter((n) => n !== no) : [...new Set([...x.absent, no])];
            }
            // Changed again while this was on its way: the newer mark goes next.
            if (x.changes?.[no] === here) {
              delete x.changes[no];
              if (!Object.keys(x.changes).length) delete x.changes;
            }
          });
          sent++;
        } catch (e) {
          if ((e as ApiError).reason === 'offline') break;
          refused.add(no);
        }
      }
    } finally {
      // In the same step as the last look, so a change made now starts a new run.
      sending.delete(session);
    }
    return { sent, waiting: Object.keys(record(session)?.changes ?? {}).length };
  })();
  // A run with nothing to do has already finished and must not be kept.
  if (Object.keys(record(session)?.changes ?? {}).length && page()) sending.set(session, job);
  return job;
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

/**
 * Brings the class page up to date with this phone. Sending a mark removes the
 * page's "In SAP" tick, so it is put back if SAP still matches.
 */
export async function syncResult(session: string) {
  const { sent, waiting } = await pushChanges(session);
  const r = record(session);
  if (sent && !waiting && r && inSap(r)) await tellPage(session);
  return waiting;
}

export async function markSaved(session: string) {
  await change((q) => {
    const r = q.records.find((x) => x.session === session);
    if (!r) return;
    r.saved = Date.now();
    r.savedAs = signature(presentNow(r));
  });
  // Not waited for: a slow connection must not hold up the screen.
  // The page is told only once it has the same marks.
  void pushChanges(session).then(({ waiting }) => (waiting ? undefined : tellPage(session)));
}

export const removeResult = (session: string) => change((q) => (q.records = q.records.filter((r) => r.session !== session)));

export const linkCourse = (classId: string, course: string) =>
  change((q) => (q.classes[classId] = { ...q.classes[classId], course }));

/** Downloads attendance the class page has and this phone does not. */
export async function getResults(): Promise<{ added: number; updated: number }> {
  const server = page();
  if (!server) return { added: 0, updated: 0 };
  // The phone's own changes go first, so that what comes back includes them.
  for (const r of qr().records) if (r.changes) await syncResult(r.session);
  const { sessions } = await server.state();
  const count = { added: 0, updated: 0 };
  for (const s of sessions.filter((s) => s.ended && s.present > 0)) {
    const old = record(s.id);
    // A saved result is looked at again when the page has no tick for it: the
    // marks may have been changed there, or the tick never arrived.
    if (old && inSap(old) && !old.changes && old.present.length === s.present && s.sap !== null) continue;
    const code = (await server.session(s.id)).code;
    const result = code ? readClosingCode(code) : null;
    if (!result) continue;
    const what = await keepResult(result);
    if (what === 'new') count.added++;
    if (what === 'updated') count.updated++;
    if (what !== 'same') await fetchNames(s.id);
    const now = record(s.id)!;
    if (!now.changes && inSap(now) && s.sap === null) await tellPage(s.id);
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

/** The lists chosen or imported on this phone that the class page does not have yet. */
export const pendingLists = () => Object.entries(qr().classes).filter(([, c]) => c.pending && c.students?.length);

/**
 * Sends those lists to the class page.
 * @returns how many were sent
 */
export async function sendPending(): Promise<number> {
  const server = page();
  const waiting = pendingLists();
  if (!server || !waiting.length) return 0;
  let { classes } = await server.state();
  // A class page with no week yet gets this phone's, so that the classes land on their days.
  const t = db.timetable;
  if (t?.me?.kind === 'teacher' && !classes.some((c) => c.slots.length)) {
    const week = new Set(classesFor(t, t.me).map((c) => c.id));
    if (waiting.some(([id]) => week.has(id))) {
      await sendTimetable(t, t.me.name);
      ({ classes } = await server.state());
    }
  }
  // The page keeps the names it has; a class it does not know needs one from here.
  const known = new Set(classes.map((c) => c.id));
  // The page takes up to 80 classes at once.
  for (let from = 0; from < waiting.length; from += 80)
    await server.send(
      waiting.slice(from, from + 80).map(([id, c]) => ({
        id,
        ...(known.has(id) ? {} : { name: c.name || 'Class', detail: c.detail ?? '' }),
        course: c.course,
        students: c.students,
      })),
    );
  await change((q) => {
    // A list changed while this was on its way still has to go.
    for (const [id, c] of waiting) if (q.classes[id]?.students === c.students) delete q.classes[id].pending;
  });
  return waiting.length;
}

/** One SAP class and the class it goes into. */
export interface ImportInto {
  list: SapList;
  id: string;
  name: string;
  detail: string;
}

/**
 * Keeps imported lists on this phone, ready to be sent to the class page.
 * @param marking whether to put them into Marking's classes too
 */
export async function saveImport(into: ImportInto[], marking: boolean): Promise<void> {
  await update((d) => {
    const q = (d.qr ??= blank());
    for (const { list, id, name, detail } of into) {
      // An SAP class belongs to one class; an older choice gives way.
      for (const other of Object.values(q.classes)) if (other.course === list.key) delete other.course;
      q.classes[id] = { ...q.classes[id], name, detail, course: list.key, students: list.students, pending: true };
    }
    if (marking)
      addToSections(
        d.sections,
        into.map((x) => x.list),
        newId,
      );
  });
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
      pending: true,
    };
  });
  const server = page();
  if (!server) return false;
  await server.send([{ id, ...(known ? {} : info), course, students }]);
  await change((q) => delete q.classes[id].pending);
  return true;
}
