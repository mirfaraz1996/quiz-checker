/** Questions about the saved data that several screens ask. */
import { issues, matches, byRoll } from '../core/grade';
import { mean, percent } from '../core/stats';
import { shareFile } from '../share';
import { db, newId, update } from '../store';
import type { Quiz, Section, Student, Submission } from '../types';
import { showToast } from './overlay';

export const sectionOf = (quiz: Quiz) => db.sections.find((s) => s.id === quiz.sectionId)!;

export const subsOf = (quizId: string) => db.submissions.filter((s) => s.quizId === quizId);

export const quizzesOf = (sectionId: string) =>
  db.quizzes.filter((q) => q.sectionId === sectionId).sort((a, b) => b.date.localeCompare(a.date) || b.title.localeCompare(a.title, undefined, { numeric: true }));

/** Something is unsure, or the written part still has no marks. */
export const needsCheck = (s: Submission, quiz: Quiz, section: Section, others = subsOf(quiz.id)) =>
  // Results from the class page are checked there.
  !s.web && (issues(s, others, section).length > 0 || (quiz.partBMax > 0 && s.partB === null));

/** Ids of sheets waiting for the teacher, newest quiz first. */
export function checkQueue(quizId?: string): string[] {
  const quizzes = quizId ? db.quizzes.filter((q) => q.id === quizId) : [...db.quizzes].sort((a, b) => b.date.localeCompare(a.date));
  return quizzes.flatMap((quiz) => {
    const section = sectionOf(quiz);
    if (!section) return [];
    const subs = subsOf(quiz.id).sort(byRoll);
    return subs.filter((s) => needsCheck(s, quiz, section, subs)).map((s) => s.id);
  });
}

export const percents = (quiz: Quiz) =>
  subsOf(quiz.id)
    .map((s) => percent(quiz, s))
    .filter((p): p is number => p !== null);

export const quizAverage = (quiz: Quiz) => mean(percents(quiz));

export const sectionAverage = (sectionId: string) => mean(db.quizzes.filter((q) => q.sectionId === sectionId).flatMap(percents));

export const sheetFor = (quiz: Quiz, student: Student) => subsOf(quiz.id).find((s) => matches(student, s));

/** A sheet typed in rather than scanned. */
export function addByHand(quiz: Quiz, student?: Student): string {
  const id = newId();
  update((d) =>
    d.submissions.push({
      id,
      quizId: quiz.id,
      name: student?.name ?? '',
      roll: student?.roll ?? '',
      answers: Array.from({ length: quiz.questions }, () => ({ letter: '', check: false })),
      partB: null,
      pages: [],
      reviewed: false,
      gridMissing: false,
      createdAt: Date.now(),
    }),
  );
  return id;
}

export async function exportCsv(filename: string, content: string) {
  try {
    showToast(await shareFile(filename, content, 'text/csv'));
  } catch (e) {
    showToast(`Could not export: ${(e as Error).message}`);
  }
}

export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
