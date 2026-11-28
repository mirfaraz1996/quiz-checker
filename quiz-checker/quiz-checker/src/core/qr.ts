// QR attendance rules shared by the app and the class page. No DOM, no storage.
import { parseSubject, sessionsFor, shortGroup, type Timetable, type Who } from './timetable';

export interface QrStudent {
  no: string;
  reg: string;
  name: string;
}

export interface QrSlot {
  day: number; // 0 = Monday
  start: number;
  end: number;
  room: string;
}

export interface QrClass {
  id: string;
  name: string;
  detail: string;
  slots: QrSlot[];
}

/** "023-23-0123" and "023 23 0123" are the same number. */
export const plainId = (id: string) => id.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** An SAP class key, "module|event", as shown to the teacher. */
export const courseName = (key: string) => key.split('|').reverse().filter(Boolean).join(', ');

/** FNV-1a, twice with different starts: short, and the same on every device. */
export function hash(text: string): string {
  return [0x811c9dc5, 0x050c5d1f]
    .map((start) => {
      let h = start;
      for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
      return (h >>> 0).toString(36);
    })
    .join('');
}

/** The same subject for the same students keeps its id when a new timetable arrives. */
export const classId = (subject: string, groups: string[]) =>
  'c' + hash([subject, ...groups.slice().sort()].map((s) => s.trim().toLowerCase().replace(/\s+/g, ' ')).join('|'));

/** The classes one person teaches (or attends), each with its times in the week. */
export function classesFor(t: Timetable, who: Who): QrClass[] {
  const found = new Map<string, QrClass>();
  for (const s of sessionsFor(t, who)) {
    const id = classId(s.subject, s.groups);
    const subject = parseSubject(s.subject);
    let c = found.get(id);
    if (!c) {
      const groups = s.groups.map(shortGroup).filter((g, i, all) => g && all.indexOf(g) === i);
      c = {
        id,
        name: [subject.code, subject.title, subject.lab && !/\blab\b|practical/i.test(subject.title) ? '(lab)' : '']
          .filter(Boolean)
          .join(' '),
        detail: groups.join(', '),
        slots: [],
      };
      found.set(id, c);
    }
    c.slots.push({ day: s.day, start: s.start, end: s.end, room: s.room });
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name) || a.detail.localeCompare(b.detail));
}

/** Words that begin a heading row in a pasted list. */
const HEADING = /^(s\.?\s?(no|#)|sr|serial|student|roll|reg|registration|sap|id|name)\b/i;

/**
 * A pasted student list, one per line, as copied from a spreadsheet or typed:
 * "12345678  023-23-0001  Student Name" in any order.
 */
export function parseRoster(text: string): { students: QrStudent[]; skipped: string[] } {
  const students: QrStudent[] = [];
  const skipped: string[] = [];
  const seen: Record<string, true> = {};
  // A number has at least three digits and no spaces, e.g. "20CS001" or "023-23-0001".
  const isId = (word: string) => /^[A-Za-z0-9\-/._]+$/.test(word) && (word.match(/\d/g)?.length ?? 0) >= 3;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let cells = line.split(/\t|,|;|\|/).map((c) => c.trim()).filter(Boolean);
    // A leading row number such as "7" or "7." is not part of anything.
    if (cells.length > 1 && /^\d{1,3}[.)]?$/.test(cells[0])) cells = cells.slice(1);
    const ids: string[] = [];
    const words: string[] = [];
    cells.forEach((cell) => {
      if (isId(cell)) return void ids.push(cell);
      cell.split(/\s+/).forEach((word, i) => {
        if (isId(word)) ids.push(word);
        else if (!(i === 0 && !ids.length && !words.length && /^\d{1,3}[.)]?$/.test(word))) words.push(word);
      });
    });
    const [no = '', reg = ''] = ids;
    const name = words.join(' ');
    if (!no) {
      if (!HEADING.test(line)) skipped.push(line);
      continue;
    }
    const keys = [plainId(no), plainId(reg)].filter(Boolean);
    if (keys.some((k) => seen[k])) {
      skipped.push(line);
      continue;
    }
    keys.forEach((k) => (seen[k] = true));
    students.push({ no, reg, name: name || no });
  }
  return { students, skipped };
}

// ---------- the closing code ----------

export interface QrResult {
  session: string;
  date: string; // YYYY-MM-DD
  started: number;
  classId: string;
  name: string;
  /** The SAP class this was linked to, as "module|event". Empty if not linked. */
  course: string;
  total: number;
  present: string[];
  /** Who did not check in. Missing from the codes of an older class page, and from very long ones. */
  absent?: string[];
}

/** Reads the code the class page shows when attendance closes. Null if it is something else. */
export function readClosingCode(text: string): QrResult | null {
  if (!text.startsWith('QCA1:')) return null;
  try {
    const v = JSON.parse(text.slice(5));
    const strings = [v.s, v.d, v.c, v.n, v.k, v.p, v.a].every((x) => typeof x === 'string');
    if (!strings || !/^\d{4}-\d{2}-\d{2}$/.test(v.d) || ![v.t, v.o, v.w, v.x].every(Number.isFinite)) return null;
    const numbers = (packed: string, count: number): string[] | null => {
      let rest: string[] = count ? packed.split(v.w ? '.' : ',') : [];
      if (v.w) {
        // Each entry is the step from the number before it, in base 36.
        let n = 0;
        rest = rest.map((step) => String((n += parseInt(step, 36))).padStart(v.w, '0'));
        if (rest.some((x) => x.length !== v.w || !/^\d+$/.test(x))) return null;
      }
      return rest.length === count ? rest.map((x) => v.p + x) : null;
    };
    const present = numbers(v.a, v.x);
    if (!present) return null;
    const result: QrResult = { session: v.s, date: v.d, started: v.t, classId: v.c, name: v.n, course: v.k, total: v.o, present };
    if (typeof v.m === 'string') {
      const absent = numbers(v.m, v.o - v.x);
      if (!absent) return null;
      result.absent = absent;
    }
    return result;
  } catch {
    return null;
  }
}

// ---------- connecting a phone ----------

/** Reads the code the class page shows for connecting a phone. Null if it is something else. */
export function readPairCode(text: string): { url: string; code: string } | null {
  if (!text.startsWith('PUP1:')) return null;
  try {
    const v = JSON.parse(text.slice(5));
    return typeof v.u === 'string' && typeof v.c === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(v.c)
      ? { url: v.u, code: v.c }
      : null;
  } catch {
    return null;
  }
}

// ---------- the teacher's own changes ----------

export interface Marks {
  /** Present according to the class page, as far as this phone has heard. */
  present: string[];
  /** Marks the teacher changed on this phone that the class page does not have yet. */
  changes?: Record<string, boolean>;
  /** When the marks were saved in SAP, and which students were present then. */
  saved?: number;
  savedAs?: string;
}

/** Who counts as present, the teacher's changes included. */
export function presentNow(r: Marks): string[] {
  if (!r.changes) return r.present;
  const here = new Set(r.present);
  for (const no of Object.keys(r.changes)) {
    if (r.changes[no]) here.add(no);
    else here.delete(no);
  }
  return [...here];
}

export const signature = (present: string[]) => present.slice().sort().join(',');

/** Saved in SAP, and not changed since. */
export const inSap = (r: Marks) =>
  !!r.saved && (r.savedAs === undefined || r.savedAs === signature(presentNow(r)));

export interface Person {
  no: string;
  name: string;
  here: boolean;
}

/**
 * Everyone in one attendance: who was there and who was not.
 * @param lists student lists that might know these numbers, best first
 * @returns `whole` is false when it is not known who the absent students are
 */
export function peopleIn(r: Marks & { total: number; absent?: string[] }, ...lists: (QrStudent[] | undefined)[]) {
  const known = lists.filter((l): l is QrStudent[] => !!l?.length);
  const names = new Map<string, string>();
  // The first list to know a number names it.
  for (const list of known) for (const s of list) if (!names.has(s.no)) names.set(s.no, s.name);

  // The code says who was on the list that day. Without that, the newest list has to do.
  const listed = r.absent ? [...r.present, ...r.absent] : (known[0]?.map((s) => s.no) ?? []);
  const wanted = new Set([...listed, ...r.present, ...Object.keys(r.changes ?? {})]);
  const order = new Map((known[0] ?? []).map((s, i) => [s.no, i]));
  const here = new Set(presentNow(r));
  const people: Person[] = [...wanted]
    .sort((a, b) => (order.get(a) ?? 1e9) - (order.get(b) ?? 1e9) || a.localeCompare(b, undefined, { numeric: true }))
    .map((no) => ({ no, name: names.get(no) ?? no, here: here.has(no) }));
  return { people, whole: !!r.absent || !!known.length };
}

// ---------- filling SAP's list ----------

export interface Fill {
  /** SAP student numbers to mark absent. */
  absent: string[];
  /** How many of SAP's students checked in. */
  present: number;
  /** Numbers that checked in but are not in this SAP class. */
  strangers: string[];
  /** SAP students the class page did not have, so they could not check in. */
  unlisted: { no: string; reg: string; name: string }[];
  /** False when too few numbers match for this to be the same class. */
  same: boolean;
}

/** Every number a student is known by. */
const keysOf = (s: { no: string; reg: string }) => [plainId(s.no), plainId(s.reg)].filter(Boolean);

/**
 * The number an attendance uses for one of SAP's students, if it has them.
 * @param known the numbers in that attendance
 */
export function numberFor(row: QrStudent, sent: QrStudent[] | undefined, known: string[]): string | undefined {
  const keys = keysOf(row);
  const listed = sent?.find((s) => keysOf(s).some((k) => keys.includes(k)));
  return listed?.no ?? known.find((no) => keys.includes(plainId(no)));
}

/**
 * Matches who checked in against SAP's list, by student or registration number.
 * @param sent the list the class page had, if this phone knows it
 */
export function fillFrom(present: string[], sent: QrStudent[] | undefined, rows: QrStudent[]): Fill {
  // Every number a student who checked in is known by, pointing at what the code said.
  const here = new Map<string, string>();
  for (const no of present) {
    const known = sent?.find((s) => s.no === no);
    for (const k of known ? keysOf(known) : [plainId(no)]) here.set(k, no);
  }
  const matched = new Set<string>();
  const absent: string[] = [];
  for (const r of rows) {
    const hit = keysOf(r).find((k) => here.has(k));
    if (hit === undefined) absent.push(r.no);
    else matched.add(here.get(hit)!);
  }
  const listed = new Set(sent?.flatMap(keysOf) ?? []);
  return {
    absent,
    present: rows.length - absent.length,
    strangers: present.filter((no) => !matched.has(no)),
    unlisted: sent?.length ? rows.filter((r) => !keysOf(r).some((k) => listed.has(k))) : [],
    same: rows.length > 0 && matched.size * 2 >= present.length,
  };
}
