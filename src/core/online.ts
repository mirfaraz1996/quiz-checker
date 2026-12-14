// A quiz that is also on the class page: what is sent there, and how what comes
// back is fitted into the phone's marks. No DOM, no storage.
import type { Database, Kept, Need, PageImage, Quiz, Section, Student, Submission } from '../types';
import { normalise } from './names';
import type { QrStudent } from './qr';
import { sectionsOf } from './sapimport';

export interface PagePaper {
  at: number;
  how: 'student' | 'teacher';
  pages: number;
  /** Null until the computer has read the photo. */
  answers: { letter: string; check: boolean }[] | null;
  partB: number | null;
  reviewed: boolean;
  gridMissing: boolean;
  photos: number[];
  needs: Need[];
}

/** One quiz as the class page describes it to the teacher. */
export interface PageQuiz {
  id: string;
  class: string;
  className: string;
  open: boolean;
  finalized: number | null;
  released: number | null;
  picks: Kept | null;
  deletes: number | null;
  students: (QrStudent & { listed: boolean; paper: PagePaper | null })[];
}

/** The quiz as the class page needs it, answer key included. */
export const setupFor = (quiz: Quiz, classId: string, pages: number) => ({
  class: classId,
  title: quiz.title,
  date: quiz.date,
  questions: quiz.questions,
  options: quiz.options,
  marksPerQuestion: quiz.marksPerQuestion,
  partBMax: quiz.partBMax,
  ...(quiz.weight && quiz.weight > 0 ? { weight: quiz.weight } : {}),
  pages,
  key: Array.from({ length: quiz.questions }, (_, i) => quiz.key[i] ?? ''),
});

export const signed = (quiz: Quiz, classId: string, pages: number) => JSON.stringify(setupFor(quiz, classId, pages));

/** The quiz was changed here since it was last sent. */
export const outOfDate = (quiz: Quiz) => !!quiz.online && quiz.online.sent !== signed(quiz, quiz.online.class, quiz.online.pages);

const words = (text: string): string[] => text.toLowerCase().match(/[a-z]{2,}/g) ?? [];

/**
 * The class page's class a Marking class most likely is: the one used before,
 * the one for the same SAP class, or else a clear match of name and section.
 * Empty when it is not clear.
 */
export function likelyClass(section: Section, classes: { id: string; name: string; detail: string; course?: string }[]): string {
  const known = classes.find((c) => c.id === section.pageClass) ?? (section.course ? classes.find((c) => c.course === section.course) : undefined);
  if (known) return known.id;
  const wanted = words(section.name);
  const mine = sectionsOf({ name: '', detail: section.name });
  const scored = classes
    .map((c) => {
      const theirs = sectionsOf(c);
      const shared = mine.some((x) => theirs.includes(x));
      // Another section of the same course is a different class.
      const other = mine.length > 0 && theirs.length > 0 && !shared;
      const score = wanted.filter((w) => words(`${c.name} ${c.detail}`).includes(w)).length + (shared ? 2 : 0);
      return { id: c.id, score: other ? 0 : score };
    })
    .sort((a, b) => b.score - a.score);
  return scored[0] && scored[0].score > 1 && scored[0].score > (scored[1]?.score ?? 0) ? scored[0].id : '';
}

/** The number a student of the class page writes on a sheet. */
const rollOf = (s: QrStudent) => s.reg || s.no;

/** The student of a Marking class who is this student of the class page. */
export function inRoster(section: Section, s: QrStudent): Student | undefined {
  const numbers = [s.reg, s.no].map(normalise).filter(Boolean);
  const byNumber = section.roster.find((r) => r.roll && numbers.includes(normalise(r.roll)));
  if (byNumber) return byNumber;
  const named = section.roster.filter((r) => normalise(r.name) === normalise(s.name));
  return named.length === 1 ? named[0] : undefined;
}

/**
 * The class page's student a sheet scanned on this phone is for: the one chosen
 * for it, or the one its number (or else its name) clearly points at.
 */
export function targetOf(quiz: Quiz, section: Section, sheet: Submission): QrStudent | undefined {
  const list = quiz.online?.students ?? [];
  if (sheet.to !== undefined) return list.find((s) => s.no === sheet.to);
  const roll = normalise(sheet.roll);
  if (roll) {
    const byNumber = list.find((s) => [s.reg, s.no].some((n) => normalise(n) === roll));
    if (byNumber) return byNumber;
    // The roll number kept in Marking may be a third one; the class list joins them.
    const known = list.filter((s) => normalise(inRoster(section, s)?.roll ?? '') === roll);
    if (known.length === 1) return known[0];
    return undefined;
  }
  const name = normalise(sheet.name);
  const named = name ? list.filter((s) => normalise(s.name) === name) : [];
  return named.length === 1 ? named[0] : undefined;
}

/** Sheets scanned here that the class page has not been given. */
export const unsent = (subs: Submission[], quizId: string) => subs.filter((s) => s.quizId === quizId && !s.web);

/**
 * The sheets scanned here that can be sent without another look: the student is
 * clear, there is only one for them, and the class page has none from them.
 */
export function readyToSend(db: Database, quiz: Quiz): Submission[] {
  const section = db.sections.find((s) => s.id === quiz.sectionId)!;
  const there = new Set(db.submissions.filter((s) => s.quizId === quiz.id).map((s) => s.web?.no));
  const found = unsent(db.submissions, quiz.id).map((sheet) => ({ sheet, no: targetOf(quiz, section, sheet)?.no }));
  return found
    .filter(({ sheet, no }) => no !== undefined && sheet.pages.length && !there.has(no) && found.filter((o) => o.no === no).length === 1)
    .map((f) => f.sheet);
}

/** Students of the class page with no sheet there, and none scanned here for them. */
export function notSent(db: Database, quiz: Quiz): QrStudent[] {
  const section = db.sections.find((s) => s.id === quiz.sectionId)!;
  const subs = db.submissions.filter((s) => s.quizId === quiz.id);
  const have = new Set(subs.map((s) => (s.web ? s.web.no : targetOf(quiz, section, s)?.no)));
  return (quiz.online?.students ?? []).filter((s) => !have.has(s.no));
}

export const webId = (quizId: string, no: string) => `web-${quizId}-${no.replace(/[^A-Za-z0-9]/g, '_')}`;

export const keptNos = (picks: Kept | null | undefined) =>
  picks ? [...new Set([picks.best, picks.average, picks.worst].filter((n): n is string => !!n))] : [];

/**
 * Puts what the class page has into the phone's data. Its results replace the
 * ones fetched before; sheets scanned here and not yet sent are left alone.
 * @returns saved pictures that are no longer wanted
 */
export function fitIn(db: Database, quizId: string, page: PageQuiz, now: number): PageImage[] {
  const quiz = db.quizzes.find((q) => q.id === quizId);
  if (!quiz?.online) return [];
  const section = db.sections.find((s) => s.id === quiz.sectionId)!;
  const old = new Map(db.submissions.filter((s) => s.quizId === quizId && s.web).map((s) => [s.web!.no, s]));
  const kept = keptNos(page.picks);
  const used = new Set<PageImage>();
  const results: Submission[] = [];
  for (const s of page.students) {
    const p = s.paper;
    if (!p) continue;
    const before = old.get(s.no);
    const who = inRoster(section, s) ?? { name: s.name, roll: rollOf(s) };
    // A saved picture stays while its sheet is one of the three, and unchanged.
    const pages = before && before.web!.at === p.at && kept.includes(s.no) ? before.pages : [];
    pages.forEach((x) => used.add(x));
    results.push({
      id: webId(quizId, s.no),
      quizId,
      name: who.name,
      roll: who.roll,
      answers: Array.from({ length: quiz.questions }, (_, i) => {
        const a = p.answers?.[i];
        return { letter: a?.letter ?? '', check: p.answers ? !!a?.check && !p.reviewed : true };
      }),
      partB: quiz.partBMax > 0 ? p.partB : null,
      pages,
      reviewed: p.reviewed,
      gridMissing: p.gridMissing,
      createdAt: p.at,
      web: { no: s.no, how: p.how, at: p.at, needs: p.needs, photos: p.photos },
    });
  }
  db.submissions = [...db.submissions.filter((s) => !(s.quizId === quizId && s.web)), ...results];
  quiz.online = {
    class: page.class,
    className: page.className,
    pages: quiz.online.pages,
    sent: quiz.online.sent,
    students: page.students.map(({ no, reg, name }) => ({ no, reg, name })),
    open: page.open,
    finalized: !!page.finalized,
    released: !!page.released,
    picks: page.picks,
    deletes: page.deletes,
    fetched: now,
  };
  return [...old.values()].flatMap((s) => s.pages).filter((x) => !used.has(x));
}
