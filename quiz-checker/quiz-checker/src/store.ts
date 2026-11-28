/** Everything is saved on the phone. */
import { exists, readBase64, readText, remove, writeBase64, writeText } from './files';
import { isTimetable, mergeTimetables } from './core/timetable';
import { samplePage } from './sample';
import type { Database, Settings, Submission } from './types';

const ROOT = 'quizchecker';
const DB = `${ROOT}/db.json`;
const BACKUP = `${ROOT}/db.backup.json`;

export let db: Database = { version: 1, sections: [], quizzes: [], submissions: [] };

export const DEFAULTS: Settings = {
  theme: 'system',
  accent: 'indigo',
  haptics: true,
  passPercent: 50,
  onboarded: false,
  questions: 15,
  options: 4,
  marksPerQuestion: 1,
  partBMax: 15,
  module: 'marking',
  portalUrl: '',
  checkOnSap: true,
};

export const settings = (): Settings => ({ ...DEFAULTS, ...db.settings });

const listeners = new Set<() => void>();
export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
export const redraw = () => listeners.forEach((fn) => fn());

/** What goes in a backup file: everything but the sign-in to the class page. */
export const backupText = () => JSON.stringify(db.qr ? { ...db, qr: { ...db.qr, server: undefined } } : db);

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function isDatabase(v: unknown): v is Database {
  const d = v as Database;
  return !!d && d.version === 1 && [d.sections, d.quizzes, d.submissions].every(Array.isArray);
}

async function read(path: string): Promise<{ text: string; data: Database } | null> {
  try {
    const text = await readText(path);
    const data = JSON.parse(text);
    return isDatabase(data) ? { text, data } : null;
  } catch {
    return null;
  }
}

let lastGood = '';

export async function load() {
  const found = (await read(DB)) ?? (await read(BACKUP));
  if (found) {
    db = found.data;
    lastGood = found.text;
  } else if ((await exists(DB)) || (await exists(BACKUP))) {
    // Never start empty over data we could not read: the next save would erase it.
    throw new Error('Your saved marks could not be read. Close the app and open it again.');
  }
}

let queue: Promise<unknown> = Promise.resolve();
export let saveError = '';

/** Apply a change, redraw, and save. Saves run one after another. */
export function update(change: (db: Database) => void): Promise<void> {
  change(db);
  redraw();
  const text = JSON.stringify(db);
  const done = queue.then(async () => {
    const before = saveError;
    try {
      if (lastGood) await writeText(BACKUP, lastGood);
      await writeText(DB, text);
      lastGood = text;
      saveError = '';
    } catch (e) {
      saveError = 'Could not save. Free some space on your phone, then make any change to retry.';
      console.error(e);
    }
    if (saveError !== before) redraw();
  });
  queue = done;
  return done;
}

export const setSetting = (change: Partial<Settings>) => update((d) => (d.settings = { ...d.settings, ...change }));

const pagePath = (id: string) => `${ROOT}/pages/${id}.jpg`;
const urls = new Map<string, string>();

export async function savePage(id: string, jpegBase64: string) {
  await writeBase64(pagePath(id), jpegBase64);
}

/** Shows a picture that is only held while the app is open. */
export const holdPage = (id: string, url: string) => void urls.set(id, url);
export const heldPage = (id: string) => urls.has(id);

/** The saved picture itself, or null if it is gone. */
export async function pageData(id: string): Promise<string | null> {
  try {
    return id.startsWith('sample:') ? null : await readBase64(pagePath(id));
  } catch {
    return null;
  }
}

/** A URL for a saved page image, or null if the picture is gone (e.g. restored backup). */
export async function pageUrl(id: string): Promise<string | null> {
  const cached = urls.get(id);
  if (cached) return cached;
  try {
    let url: string;
    if (id.startsWith('sample:')) url = samplePage(id);
    else {
      const bin = atob(await readBase64(pagePath(id)));
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    }
    urls.set(id, url);
    return url;
  } catch {
    return null;
  }
}

export async function deletePages(subs: Submission[]) {
  for (const page of subs.flatMap((s) => s.pages)) {
    const url = urls.get(page.id);
    if (url?.startsWith('blob:')) URL.revokeObjectURL(url);
    urls.delete(page.id);
    if (!page.id.startsWith('sample:')) await remove(pagePath(page.id));
  }
}

export async function removeSubmissions(match: (s: Submission) => boolean) {
  const gone = db.submissions.filter(match);
  await update((d) => (d.submissions = d.submissions.filter((s) => !match(s))));
  await deletePages(gone);
}

/**
 * Removes one sheet but keeps its pictures until `commit` is called,
 * so the teacher can undo.
 */
export function removeWithUndo(id: string) {
  const index = db.submissions.findIndex((s) => s.id === id);
  if (index < 0) return null;
  const gone = db.submissions[index];
  update((d) => d.submissions.splice(index, 1));
  let undone = false;
  return {
    undo() {
      undone = true;
      update((d) => {
        // The quiz may have been deleted in the meantime.
        if (d.quizzes.some((q) => q.id === gone.quizId)) d.submissions.splice(index, 0, gone);
      });
    },
    commit() {
      if (!undone) deletePages([gone]);
    },
  };
}

export async function removeQuiz(id: string) {
  await removeSubmissions((s) => s.quizId === id);
  await update((d) => (d.quizzes = d.quizzes.filter((q) => q.id !== id)));
}

export async function removeSection(id: string) {
  const quizzes = new Set(db.quizzes.filter((q) => q.sectionId === id).map((q) => q.id));
  await removeSubmissions((s) => quizzes.has(s.quizId));
  await update((d) => {
    d.quizzes = d.quizzes.filter((q) => q.sectionId !== id);
    d.sections = d.sections.filter((s) => s.id !== id);
  });
}

export async function eraseAll() {
  await removeSubmissions(() => true);
  await update((d) => {
    d.sections = [];
    d.quizzes = [];
    delete d.timetable;
    delete d.qr;
  });
  // Overwrite the automatic backup too, so "erase" really erases.
  await update(() => {});
}

/** Adds what is in a backup. Records with the same id are replaced. */
export function mergeBackup(incoming: Database) {
  return update((d) => {
    const merge = <T extends { id: string }>(old: T[], add: T[]) => [
      ...new Map([...old, ...add].map((x) => [x.id, x])).values(),
    ];
    d.sections = merge(d.sections, incoming.sections);
    d.quizzes = merge(d.quizzes, incoming.quizzes);
    d.submissions = merge(d.submissions, incoming.submissions);
    if (isTimetable(incoming.timetable)) d.timetable = mergeTimetables(d.timetable, incoming.timetable);
    if (incoming.qr && Array.isArray(incoming.qr.records)) {
      const records = new Map([...(d.qr?.records ?? []), ...incoming.qr.records].map((r) => [r.session, r]));
      d.qr = {
        // The sign-in to the class page stays as it is on this phone.
        server: d.qr?.server,
        classes: { ...d.qr?.classes, ...incoming.qr.classes },
        records: [...records.values()].sort((a, b) => b.started - a.started),
      };
    }
  });
}
