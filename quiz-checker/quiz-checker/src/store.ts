/** Everything is saved on the phone, in the app's private Library folder. */
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import type { Database, Submission } from './types';

const ROOT = 'quizchecker';
const DB = `${ROOT}/db.json`;
const BACKUP = `${ROOT}/db.backup.json`;
const directory = Directory.Library;

export let db: Database = { version: 1, sections: [], quizzes: [], submissions: [] };

const listeners = new Set<() => void>();
export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function isDatabase(v: unknown): v is Database {
  const d = v as Database;
  return !!d && d.version === 1 && [d.sections, d.quizzes, d.submissions].every(Array.isArray);
}

async function read(path: string): Promise<{ text: string; data: Database } | null> {
  try {
    const { data } = await Filesystem.readFile({ path, directory, encoding: Encoding.UTF8 });
    const parsed = JSON.parse(data as string);
    return isDatabase(parsed) ? { text: data as string, data: parsed } : null;
  } catch {
    return null;
  }
}

async function exists(path: string) {
  try {
    await Filesystem.stat({ path, directory });
    return true;
  } catch {
    return false;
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

const write = (path: string, data: string) =>
  Filesystem.writeFile({ path, data, directory, encoding: Encoding.UTF8, recursive: true });

/** Apply a change, redraw, and save. Saves run one after another. */
export function update(change: (db: Database) => void): Promise<void> {
  change(db);
  listeners.forEach((fn) => fn());
  const text = JSON.stringify(db);
  const done = queue.then(async () => {
    try {
      if (lastGood) await write(BACKUP, lastGood);
      await write(DB, text);
      lastGood = text;
      saveError = '';
    } catch (e) {
      saveError = 'Could not save. Free some space on your phone, then make any change to retry.';
      console.error(e);
    }
    listeners.forEach((fn) => fn());
  });
  queue = done;
  return done;
}

const pagePath = (id: string) => `${ROOT}/pages/${id}.jpg`;
const urls = new Map<string, string>();

export async function savePage(id: string, jpegBase64: string) {
  await Filesystem.writeFile({ path: pagePath(id), data: jpegBase64, directory, recursive: true });
}

/** A URL for a saved page image, or null if the picture is gone (e.g. restored backup). */
export async function pageUrl(id: string): Promise<string | null> {
  const cached = urls.get(id);
  if (cached) return cached;
  try {
    const { data } = await Filesystem.readFile({ path: pagePath(id), directory });
    const bin = atob(data as string);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    urls.set(id, url);
    return url;
  } catch {
    return null;
  }
}

export async function deletePages(subs: Submission[]) {
  for (const page of subs.flatMap((s) => s.pages)) {
    const url = urls.get(page.id);
    if (url) URL.revokeObjectURL(url);
    urls.delete(page.id);
    await Filesystem.deleteFile({ path: pagePath(page.id), directory }).catch(() => {});
  }
}

export async function removeSubmissions(match: (s: Submission) => boolean) {
  const gone = db.submissions.filter(match);
  await update((d) => (d.submissions = d.submissions.filter((s) => !match(s))));
  await deletePages(gone);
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
  });
}
