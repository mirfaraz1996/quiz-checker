// Fitting the classes read from SAP into the teacher's own. No DOM, no storage.
import type { Section } from '../types';
import { normalise } from './names';
import type { QrStudent } from './qr';

/** One class as SAP has it, with its students. */
export interface SapList {
  /** "module|event", as SAP's calendar is known. */
  key: string;
  title: string;
  /** The module, such as "CSC206". */
  code: string;
  students: QrStudent[];
}

/** A class from the timetable, the class page or this phone. */
export interface OwnClass {
  id: string;
  name: string;
  detail: string;
  /** The SAP class it was used for before. */
  course?: string;
}

/** "Software Engineering SEC C" and "Programming Fundamentals-D" name their section. */
export function sectionOf(title: string): string {
  const m = title.match(/\bsec(?:tion|\.)?\s*[-:]?\s*([a-z]\d?)\b/i) ?? title.match(/-\s*([a-z]\d?)\s*$/i);
  return m ? m[1].toUpperCase() : '';
}

/** The sections one of the teacher's classes is for, as in "BS CS 3A, BS CS 3B". */
export function sectionsOf(c: { name: string; detail: string }): string[] {
  const found = c.detail.split(',').map((part) => part.trim().match(/(?:^|\s)\d{0,2}([A-Z]\d?)$/)?.[1] ?? sectionOf(part));
  return [...found, sectionOf(c.name)].filter(Boolean);
}

const isLab = (text: string) => /\blab\b|practical/i.test(text);

const codeIn = (text: string) => normalise(text.match(/\b[A-Z]{2,5}[- ]?\d{3}[A-Z]?\b/)?.[0] ?? '');

const subjectWords = (text: string): string[] =>
  (text.replace(/\bsec(?:tion|\.)?\s*[-:]?\s*[a-z]\d?\b|-\s*[a-z]\d?\s*$/gi, ' ').toLowerCase().match(/[a-z]{2,}/g) ?? []).filter(
    (w) => !['lab', 'practical', 'of', 'and', 'to', 'the'].includes(w),
  );

/** The same course: by its code where both have one, otherwise by every word of SAP's name for it. */
function sameSubject(sap: { title: string; code: string }, own: OwnClass): boolean {
  const a = normalise(sap.code);
  const b = codeIn(own.name);
  if (/\d/.test(a) && b) {
    // A lab's module often has a letter the timetable leaves out, as "CSC101P".
    const lab = isLab(sap.title);
    return a === b || (lab && (a === `${b}p` || a === `${b}l` || b === `${a}p` || b === `${a}l`));
  }
  const wanted = subjectWords(sap.title);
  const has = subjectWords(own.name);
  return wanted.length > 1 && wanted.every((w) => has.includes(w));
}

/**
 * Which of the teacher's classes each SAP class is. Only clear cases are
 * answered; the rest are left for the teacher.
 * @param own the teacher's classes, those linked on this phone first
 */
export function matchClasses(lists: Pick<SapList, 'key' | 'title' | 'code'>[], own: OwnClass[]): (OwnClass | undefined)[] {
  const taken = new Set<string>();
  // The class used for this SAP class before.
  const found = lists.map((list) => {
    const linked = own.find((c) => c.course === list.key && !taken.has(c.id));
    if (linked) taken.add(linked.id);
    return linked;
  });
  const kind = (l: Pick<SapList, 'title' | 'code'>) => `${normalise(l.code)}|${isLab(l.title)}`;
  const guesses = lists.map((list, i) => {
    if (found[i]) return undefined;
    const section = sectionOf(list.title);
    const fits = own.filter((c) => {
      const sections = sectionsOf(c);
      return (
        !c.course &&
        !taken.has(c.id) &&
        isLab(list.title) === isLab(c.name) &&
        sameSubject(list, c) &&
        !(section && sections.length && !sections.includes(section))
      );
    });
    const exact = fits.filter((c) => section && sectionsOf(c).includes(section));
    const best = exact.length ? exact : fits;
    // Without a section to go by, there must be nothing else it could be.
    const alone = lists.filter((l) => kind(l) === kind(list)).length === 1;
    return best.length === 1 && (exact.length || alone) ? best[0] : undefined;
  });
  // Two SAP classes pointing at one class is not a clear case.
  return found.map((c, i) => c ?? (guesses.filter((g) => g?.id === guesses[i]?.id).length === 1 ? guesses[i] : undefined));
}

/**
 * Puts SAP's lists into the classes of Marking, changing `sections`. Students a
 * class already has are never removed.
 */
export function addToSections(sections: Section[], lists: SapList[], newId: () => string) {
  const count = { added: 0, updated: 0 };
  const plain = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  for (const list of lists) {
    // Marking knows students by the number they write on a sheet, which is the registration number.
    const students = list.students.map((s) => ({ student: s, roll: s.reg || s.no }));
    const section =
      sections.find((s) => !s.sample && s.course === list.key) ??
      sections.find((s) => !s.sample && !s.course && plain(s.name) === plain(list.title));
    if (!section) {
      sections.push({
        id: newId(),
        name: list.title,
        course: list.key,
        roster: students.map(({ student, roll }) => ({ roll, name: student.name })),
      });
      count.added++;
      continue;
    }
    section.course = list.key;
    for (const { student, roll } of students) {
      const numbers = [student.reg, student.no].map(normalise).filter(Boolean);
      const had =
        section.roster.find((r) => numbers.includes(normalise(r.roll))) ??
        section.roster.find((r) => !r.roll && normalise(r.name) === normalise(student.name));
      if (!had) section.roster.push({ roll, name: student.name });
      else {
        had.name = student.name;
        had.roll ||= roll;
      }
    }
    count.updated++;
  }
  return count;
}
