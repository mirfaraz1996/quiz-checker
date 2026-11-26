// Timetable data and every question the app asks of it. No DOM, no storage.

export interface Period {
  start: number; // minutes after midnight
  end: number;
  label: string;
  break?: boolean;
}

export interface Lesson {
  id: string;
  teacher: string;
  day: number; // 0 = Monday
  start: number;
  end: number;
  subject: string;
  room: string;
  groups: string[]; // the classes attending, as written in the timetable
  manual?: boolean;
}

export type WhoKind = 'teacher' | 'class' | 'room' | 'subject';
export interface Who {
  kind: WhoKind;
  name: string;
}

export interface Source {
  name: string;
  added: number;
  teachers: number;
  lessons: number;
}

export interface Timetable {
  title: string; // the institution printed on the pages
  sources: Source[];
  periods: Period[];
  teachers: string[];
  lessons: Lesson[];
  me?: Who;
  remind: { on: boolean; lead: number };
}

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const LEADS = [5, 10, 15, 30];

export const DEFAULT_PERIODS: Period[] = [
  [540, 595, 'Lecture 1'],
  [595, 650, 'Lecture 2'],
  [650, 670, 'Break'],
  [670, 725, 'Lecture 3'],
  [725, 780, 'Lecture 4'],
  [780, 840, 'Break'],
  [840, 895, 'Lecture 5'],
  [895, 950, 'Lecture 6'],
  [950, 1005, 'Lecture 7'],
].map(([start, end, label]) => ({
  start: start as number,
  end: end as number,
  label: label as string,
  ...(label === 'Break' ? { break: true } : {}),
}));

export const emptyTimetable = (): Timetable => ({
  title: '',
  sources: [],
  periods: [],
  teachers: [],
  lessons: [],
  remind: { on: false, lead: 10 },
});

// ---------- words ----------

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/** Names sorted without their title, so "Dr. Zed" does not come before "Mr. Abe". */
export const bareName = (name: string) => name.replace(/^(?:(?:dr|mr|mrs|ms|miss|prof|engr|sir|madam)\b\.?\s*)+/i, '');
export const sortTeachers = (names: string[]) => names.slice().sort((a, b) => byName(bareName(a), bareName(b)));

export function clock(minutes: number, suffix = true): string {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${h % 12 || 12}:${String(m).padStart(2, '0')}${suffix ? (h < 12 ? ' AM' : ' PM') : ''}`;
}

export const span = (start: number, end: number) => `${clock(start, start < 720 !== end < 720)} – ${clock(end)}`;

export function duration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const d = Math.floor(total / 1440);
  const h = Math.floor((total % 1440) / 60);
  const m = total % 60;
  if (d) return h ? `${d} d ${h} h` : `${d} d`;
  if (h) return m ? `${h} h ${m} min` : `${h} h`;
  return `${m} min`;
}

export interface Group {
  full: string;
  batch: string;
  program: string;
  section: string;
  semester: number | null;
}

export function parseGroup(full: string): Group {
  let rest = full.replace(/\s+/g, ' ').trim();
  let semester: number | null = null;
  let batch = '';
  let section = '';
  const sem = rest.match(/\(\s*(\d+)\s*(?:st|nd|rd|th)?\s*sem(?:ester)?\.?\s*\)\s*$/i);
  if (sem) {
    semester = Number(sem[1]);
    rest = rest.slice(0, rest.length - sem[0].length).trim();
  }
  const sec = rest.match(/\s*[-–]?\s*\bsec(?:tion|\.)?\s+([A-Za-z0-9]{1,3})\s*$/i);
  if (sec) {
    section = sec[1].toUpperCase();
    rest = rest.slice(0, rest.length - sec[0].length).trim();
  }
  const year = rest.match(/^([A-Z]{1,2}-\d{2})\s+/);
  if (year) {
    batch = year[1];
    rest = rest.slice(year[0].length);
  }
  return { full, batch, program: rest, section, semester };
}

/** A class label short enough for a card: "BS AI 3A" is semester 3, section A. */
export function shortGroup(full: string): string {
  const g = parseGroup(full);
  const words = g.program.split(' ');
  let program = g.program;
  if (program.length > 16) {
    const degree = /^(BS|MS|B\.?|M\.?|BE|BBA|MBA|PhD)$/i.test(words[0]) ? words.shift()! : '';
    const initials = words.filter((w) => /^[A-Za-z]/.test(w) && !/^(and|of|the)$/i.test(w));
    program = [degree, initials.length > 1 ? initials.map((w) => w[0].toUpperCase()).join('') : words.join(' ')]
      .filter(Boolean)
      .join(' ');
  }
  return [program, `${g.semester ?? ''}${g.section}`].filter(Boolean).join(' ');
}

/** "CSC206 Software Engineering (3+0)" → code, title and the lab or credit note. */
export function parseSubject(subject: string): { code: string; title: string; note: string; lab: boolean } {
  let title = subject.trim();
  let code = '';
  let note = '';
  const c = title.match(/^([A-Z]{2,5}[- ]?\d{3}[A-Z]?)\s+/);
  if (c) {
    code = c[1];
    title = title.slice(c[0].length);
  }
  const n = title.match(/\s*\(([^()]*)\)\s*$/);
  if (n && /^(\d\s*\+\s*\d|lab|theory|th|pr|practical)$/i.test(n[1].trim())) {
    note = n[1].trim();
    title = title.slice(0, title.length - n[0].length);
  }
  return { code, title: title || subject, note, lab: /\blab\b|practical/i.test(subject) };
}

// ---------- lists ----------

function unique(values: string[]): string[] {
  const seen: Record<string, true> = {};
  return values.filter((v) => v && !seen[v] && (seen[v] = true));
}

export const classNames = (t: Timetable) => unique(t.lessons.flatMap((l) => l.groups)).sort(compareGroups);
export const roomNames = (t: Timetable) => unique(t.lessons.map((l) => l.room)).sort(byName);
export const subjectNames = (t: Timetable) =>
  unique(t.lessons.map((l) => l.subject)).sort((a, b) => byName(parseSubject(a).title, parseSubject(b).title));

export function compareGroups(a: string, b: string): number {
  const x = parseGroup(a);
  const y = parseGroup(b);
  return byName(x.program, y.program) || (x.semester ?? 99) - (y.semester ?? 99) || byName(x.section, y.section) || byName(a, b);
}

export function namesOf(t: Timetable, kind: WhoKind): string[] {
  if (kind === 'teacher') return sortTeachers(t.teachers);
  if (kind === 'class') return classNames(t);
  if (kind === 'room') return roomNames(t);
  return subjectNames(t);
}

export const exists = (t: Timetable, who: Who) =>
  who.kind === 'teacher' ? t.teachers.includes(who.name) : namesOf(t, who.kind).includes(who.name);

export function involves(l: Lesson, who: Who): boolean {
  if (who.kind === 'teacher') return l.teacher === who.name;
  if (who.kind === 'class') return l.groups.includes(who.name);
  if (who.kind === 'room') return l.room === who.name;
  return l.subject === who.name;
}

const byTime = (a: Lesson, b: Lesson) => a.day - b.day || a.start - b.start || a.end - b.end || byName(a.teacher, b.teacher);

export const lessonsFor = (t: Timetable, who: Who) => t.lessons.filter((l) => involves(l, who)).sort(byTime);

/** Days that appear anywhere in the timetable, in week order. */
export function weekDays(t: Timetable): number[] {
  const used = t.lessons.map((l) => l.day);
  const base = [0, 1, 2, 3, 4];
  return [0, 1, 2, 3, 4, 5, 6].filter((d) => base.includes(d) || used.includes(d));
}

/** The periods to lay a week out on; built from the lessons when a file gave none. */
export const periodsOf = (t: Timetable): Period[] => (t.periods.length ? t.periods : DEFAULT_PERIODS);
export const teaching = (t: Timetable) => periodsOf(t).filter((p) => !p.break);

/** How many lecture slots a stretch of time covers (at least one). */
export function lectures(t: Timetable, l: { start: number; end: number }): number {
  const n = teaching(t).filter((p) => Math.min(p.end, l.end) - Math.max(p.start, l.start) > (p.end - p.start) / 2).length;
  return Math.max(1, n);
}

// ---------- sessions ----------

/** One sitting: back-to-back lectures of the same class are one session. */
export interface Session extends Lesson {
  ids: string[];
  lectures: number;
  /** More than one when teachers share the sitting. */
  teachers: string[];
}

const sameClasses = (a: Lesson, b: Lesson) => a.groups.slice().sort().join('/') === b.groups.slice().sort().join('/');

/** The same subject, room and classes: teachers sharing a lesson, not a double booking. */
export const sameSitting = (a: Lesson, b: Lesson) => a.subject === b.subject && a.room === b.room && sameClasses(a, b);

export function sessions(t: Timetable, lessons: Lesson[]): Session[] {
  const each: Session[] = [];
  for (const l of lessons.slice().sort(byTime)) {
    const last = each.find(
      (s) => s.teacher === l.teacher && s.day === l.day && sameSitting(s, l) && l.start >= s.start && l.start <= s.end,
    );
    if (last) {
      last.end = Math.max(last.end, l.end);
      last.ids.push(l.id);
      last.lectures = lectures(t, last);
    } else each.push({ ...l, ids: [l.id], teachers: [l.teacher], lectures: lectures(t, l) });
  }
  const out: Session[] = [];
  for (const s of each) {
    const twin = out.find((o) => o.day === s.day && o.start === s.start && o.end === s.end && sameSitting(o, s));
    if (twin) {
      twin.ids.push(...s.ids);
      twin.teachers.push(...s.teachers);
    } else out.push(s);
  }
  return out;
}

export const teacherNames = (s: Session) => s.teachers.join(' and ');

export const sessionsFor = (t: Timetable, who: Who) => sessions(t, lessonsFor(t, who));

export interface DayLoad {
  day: number;
  sessions: Session[];
  lectures: number;
  start: number;
  end: number;
}

export function weekLoad(t: Timetable, who: Who): DayLoad[] {
  const all = sessionsFor(t, who);
  return weekDays(t).map((day) => {
    const list = all.filter((s) => s.day === day);
    return {
      day,
      sessions: list,
      lectures: list.reduce((n, s) => n + s.lectures, 0),
      start: list.length ? Math.min(...list.map((s) => s.start)) : 0,
      end: list.length ? Math.max(...list.map((s) => s.end)) : 0,
    };
  });
}

// ---------- now and next ----------

export interface Moment {
  day: number; // 0 = Monday
  minutes: number; // may be fractional
}

export const momentOf = (d: Date): Moment => ({
  day: (d.getDay() + 6) % 7,
  minutes: d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60,
});

export interface Upcoming {
  session: Session;
  inMinutes: number; // until it starts
  daysAhead: number;
}

export interface Status {
  current: Session[];
  next: Upcoming | null;
  today: Session[];
}

export function status(t: Timetable, who: Who, now: Moment): Status {
  const all = sessionsFor(t, who);
  const today = all.filter((s) => s.day === now.day);
  const current = today.filter((s) => s.start <= now.minutes && now.minutes < s.end);
  let next: Upcoming | null = null;
  for (const s of all) {
    let wait = (s.day - now.day) * 1440 + (s.start - now.minutes);
    if (wait <= 0) wait += 7 * 1440;
    // A session under way comes round again next week, but it is not "next".
    if (current.includes(s)) continue;
    if (!next || wait < next.inMinutes)
      next = { session: s, inMinutes: wait, daysAhead: Math.floor((now.minutes + wait) / 1440) };
  }
  return { current, next, today };
}

// ---------- who is free ----------

export const overlaps = (a: { start: number; end: number }, start: number, end: number) => a.start < end && start < a.end;

export const busyAt = (t: Timetable, day: number, start: number, end: number) =>
  t.lessons.filter((l) => l.day === day && overlaps(l, start, end)).sort(byTime);

export interface Availability {
  name: string;
  free: boolean;
  /** Free: when the next lesson starts (null = rest of the day). Busy: when free again. */
  until: number | null;
  lessons: Lesson[]; // what they are doing during the window
}

export function availability(t: Timetable, kind: WhoKind, day: number, start: number, end: number): Availability[] {
  const names = namesOf(t, kind);
  return names.map((name) => {
    const mine = lessonsFor(t, { kind, name }).filter((l) => l.day === day);
    const during = mine.filter((l) => overlaps(l, start, end));
    let until: number | null = null;
    if (during.length) {
      // Walk forward through back-to-back lessons to the first real gap.
      let at = Math.max(...during.map((l) => l.end));
      for (const l of mine) if (l.start <= at && l.end > at) at = l.end;
      until = at;
    } else {
      const later = mine.filter((l) => l.start >= end);
      until = later.length ? later[0].start : null;
    }
    return { name, free: !during.length, until, lessons: during };
  });
}

export interface Slot {
  day: number;
  start: number;
  end: number;
}

const slotsOn = (t: Timetable, day: number): Slot[] => teaching(t).map((p) => ({ day, start: p.start, end: p.end }));

/** Lecture slots in which none of the people, classes or rooms listed has a lesson. */
export function commonFree(t: Timetable, whos: Who[]): Slot[] {
  const mine = whos.map((w) => lessonsFor(t, w));
  return weekDays(t).flatMap((day) =>
    slotsOn(t, day).filter((s) => mine.every((ls) => !ls.some((l) => l.day === day && overlaps(l, s.start, s.end)))),
  );
}

export const freeRooms = (t: Timetable, s: Slot) => {
  const taken = busyAt(t, s.day, s.start, s.end).map((l) => l.room);
  return roomNames(t).filter((r) => !taken.includes(r));
};

// ---------- clashes ----------

export interface Clash {
  kind: 'teacher' | 'room' | 'class';
  name: string;
  a: Lesson;
  b: Lesson;
}

export function clashesBetween(a: Lesson, b: Lesson): Clash[] {
  if (a.id === b.id || a.day !== b.day || !overlaps(a, b.start, b.end)) return [];
  if (a.teacher !== b.teacher && sameSitting(a, b)) return [];
  const out: Clash[] = [];
  if (a.teacher === b.teacher) out.push({ kind: 'teacher', name: a.teacher, a, b });
  if (a.room && a.room === b.room && a.teacher !== b.teacher) out.push({ kind: 'room', name: a.room, a, b });
  if (a.teacher !== b.teacher) for (const g of a.groups) if (b.groups.includes(g)) out.push({ kind: 'class', name: g, a, b });
  return out;
}

export function clashes(t: Timetable): Clash[] {
  const sorted = t.lessons.slice().sort(byTime);
  const out: Clash[] = [];
  sorted.forEach((a, i) => {
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j];
      if (b.day !== a.day || b.start >= a.end) break;
      out.push(...clashesBetween(a, b));
    }
  });
  return out;
}

export const clashesWith = (t: Timetable, lesson: Lesson) => t.lessons.flatMap((other) => clashesBetween(lesson, other));

// ---------- reminders ----------

export interface Reminder {
  id: number;
  day: number; // 0 = Monday, the day the reminder fires
  minutes: number;
  title: string;
  body: string;
}

export const REMINDER_BASE = 410000;
export const REMINDER_LIMIT = 60; // iOS keeps at most 64 pending notifications

/** One weekly reminder before each session. */
export function reminders(t: Timetable, who: Who, lead: number): Reminder[] {
  return sessionsFor(t, who)
    .slice(0, REMINDER_LIMIT)
    .map((s, i) => {
      let minutes = s.start - lead;
      let day = s.day;
      if (minutes < 0) {
        minutes += 1440;
        day = (day + 6) % 7;
      }
      const subject = parseSubject(s.subject);
      const detail = who.kind === 'teacher' ? s.groups.map(shortGroup).join(', ') : teacherNames(s);
      return {
        id: REMINDER_BASE + i,
        day,
        minutes,
        title: `${subject.title}${subject.lab && !/lab/i.test(subject.title) ? ' (Lab)' : ''} in ${duration(lead)}`,
        body: [`${clock(s.start)}${s.room ? ` in ${s.room}` : ''}`, detail].filter(Boolean).join(', '),
      };
    });
}

// ---------- sharing ----------

const describe = (s: Session, who: Who) =>
  [s.subject, s.room, who.kind === 'teacher' ? s.groups.map(shortGroup).join(', ') : teacherNames(s)].filter(Boolean);

export function weekText(t: Timetable, who: Who): string {
  const days = weekLoad(t, who).filter((d) => d.sessions.length);
  const total = days.reduce((n, d) => n + d.lectures, 0);
  return [
    `Timetable: ${who.name}`,
    `${total} lecture${total === 1 ? '' : 's'} a week`,
    ...days.flatMap((d) => [
      '',
      DAYS[d.day],
      ...d.sessions.map((s) => `${span(s.start, s.end)}  ${describe(s, who).join(', ')}`),
    ]),
  ].join('\n');
}

const icsText = (v: string) =>
  v
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/([,;])/g, '\\$1');

/** iCalendar lines may be at most 75 bytes; longer ones continue after a space. */
function fold(line: string): string {
  const out: string[] = [];
  let part = '';
  let bytes = 0;
  for (const ch of line) {
    const code = ch.codePointAt(0)!;
    const size = code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
    if (bytes + size > 73) {
      out.push(part);
      part = '';
      bytes = 0;
    }
    part += ch;
    bytes += size;
  }
  out.push(part);
  return out.join('\r\n ');
}

/** A calendar file with each session repeating weekly, in the phone's local time. */
export function calendar(t: Timetable, who: Who, from: Date, weeks: number): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const stamp = (d: Date, minutes: number) =>
    `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}T${two(Math.floor(minutes / 60))}${two(minutes % 60)}00`;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Quiz Checker//Timetable//EN', 'CALSCALE:GREGORIAN'];
  const now = from.toISOString().replace(/[-:]|\.\d+/g, '');
  for (const s of sessionsFor(t, who)) {
    const first = new Date(from.getFullYear(), from.getMonth(), from.getDate());
    first.setDate(first.getDate() + ((s.day - momentOf(from).day + 7) % 7));
    const detail = who.kind === 'teacher' ? s.groups.join(', ') : teacherNames(s);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${s.ids[0]}-${s.day}-${s.start}@quizchecker`,
      `DTSTAMP:${now}`,
      `DTSTART:${stamp(first, s.start)}`,
      `DTEND:${stamp(first, s.end)}`,
      `RRULE:FREQ=WEEKLY;COUNT=${weeks}`,
      `SUMMARY:${icsText(s.subject)}`,
      ...(s.room ? [`LOCATION:${icsText(s.room)}`] : []),
      ...(detail ? [`DESCRIPTION:${icsText(detail)}`] : []),
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

// ---------- importing and editing ----------

export interface Imported {
  name: string;
  institution: string;
  periods: Period[];
  teachers: string[];
  lessons: Array<Omit<Lesson, 'id'>>;
}

/** Gathers the pages of one file. */
export function gather(
  name: string,
  pages: Array<{ teacher: string; institution: string; periods: Period[]; lessons: Array<Omit<Lesson, 'id' | 'teacher'>> }>,
): Imported {
  const widest = pages.reduce<Period[]>((best, p) => (p.periods.length > best.length ? p.periods : best), []);
  return {
    name,
    institution: pages.find((p) => p.institution)?.institution ?? '',
    periods: widest,
    teachers: unique(pages.map((p) => p.teacher)),
    lessons: pages.flatMap((p) =>
      p.lessons.map((l) => ({
        teacher: p.teacher,
        day: l.day,
        start: l.start,
        end: l.end,
        subject: l.subject,
        room: l.room,
        groups: l.groups,
      })),
    ),
  };
}

/**
 * "replace" starts afresh. "add" keeps what is there, except that teachers in
 * the new file get its lessons in place of their old imported ones.
 */
export function addImport(
  old: Timetable | undefined,
  file: Imported,
  mode: 'replace' | 'add',
  id: () => string,
  at: number,
): Timetable {
  const base = old && mode === 'add' ? old : { ...emptyTimetable(), remind: old?.remind ?? emptyTimetable().remind };
  const kept = base.lessons.filter((l) => l.manual || !file.teachers.includes(l.teacher));
  const periods = base.periods.slice();
  for (const p of file.periods) if (!periods.some((q) => overlaps(q, p.start, p.end))) periods.push(p);
  const next: Timetable = {
    title: file.institution || base.title,
    sources: [
      ...base.sources.filter((s) => s.name !== file.name),
      { name: file.name, added: at, teachers: file.teachers.length, lessons: file.lessons.length },
    ],
    periods: periods.sort((a, b) => a.start - b.start),
    teachers: sortTeachers(unique([...base.teachers, ...file.teachers])),
    lessons: [...kept, ...file.lessons.map((l) => ({ ...l, id: id() }))],
    remind: base.remind,
  };
  const me = old?.me;
  if (me && exists(next, me)) next.me = me;
  return next;
}

/** Two timetables from backups: lessons with the same id are taken from the incoming one. */
export function mergeTimetables(old: Timetable | undefined, incoming: Timetable): Timetable {
  if (!old) return incoming;
  const lessons = new Map([...old.lessons, ...incoming.lessons].map((l) => [l.id, l]));
  return {
    ...incoming,
    periods: incoming.periods.length ? incoming.periods : old.periods,
    teachers: sortTeachers(unique([...old.teachers, ...incoming.teachers])),
    lessons: [...lessons.values()],
    sources: [...old.sources.filter((a) => !incoming.sources.some((b) => b.name === a.name)), ...incoming.sources],
    me: incoming.me ?? old.me,
  };
}

export function isTimetable(v: unknown): v is Timetable {
  const t = v as Timetable;
  return !!t && [t.sources, t.periods, t.teachers, t.lessons].every(Array.isArray) && !!t.remind;
}
