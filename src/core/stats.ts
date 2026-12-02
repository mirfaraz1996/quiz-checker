/** Numbers behind the dashboards. */
import type { Database, Quiz, Section, Student, Submission } from '../types';
import { isCorrect, keyComplete, matches, mcqScore, totalMax, totalScore, unconfirmed } from './grade';

/** Percentage for a finished sheet, or null while the key or written marks are missing. */
export function percent(quiz: Quiz, s: Submission): number | null {
  if (!keyComplete(quiz) || unconfirmed(s) || (quiz.partBMax > 0 && s.partB === null) || !totalMax(quiz)) return null;
  return (totalScore(quiz, s) / totalMax(quiz)) * 100;
}

/** Like percent, but falls back to the boxes alone so there is something to show early. */
export function provisional(quiz: Quiz, s: Submission): { value: number; max: number; partial: boolean } | null {
  if (!keyComplete(quiz) || s.web?.needs.includes('reading')) return null;
  if (quiz.partBMax > 0 && s.partB === null)
    return { value: mcqScore(quiz, s.answers), max: Math.round(quiz.questions * quiz.marksPerQuestion * 100) / 100, partial: true };
  return { value: totalScore(quiz, s), max: totalMax(quiz), partial: unconfirmed(s) };
}

export const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);

export function median(v: number[]) {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
}

export function quizStats(quiz: Quiz, subs: Submission[], passPercent: number) {
  const done = subs.map((s) => percent(quiz, s)).filter((p): p is number => p !== null);
  const bins = [0, 0, 0, 0, 0];
  for (const p of done) bins[Math.min(4, Math.floor(p / 20))]++;
  return {
    sheets: subs.length,
    complete: done.length,
    average: mean(done),
    median: median(done),
    highest: done.length ? Math.max(...done) : null,
    lowest: done.length ? Math.min(...done) : null,
    passed: done.filter((p) => p >= passPercent - 1e-9).length,
    bins,
  };
}

export function questionStats(quiz: Quiz, all: Submission[]) {
  // A sheet nobody has read yet says nothing about any question.
  const subs = all.filter((s) => !s.web?.needs.includes('reading'));
  return Array.from({ length: quiz.questions }, (_, q) => {
    const counts: Record<string, number> = { '': 0 };
    for (const l of 'ABCDE'.slice(0, quiz.options)) counts[l] = 0;
    let right = 0;
    for (const s of subs) {
      const letter = s.answers[q]?.letter ?? '';
      counts[letter] = (counts[letter] ?? 0) + 1;
      if (isCorrect(letter, quiz.key[q] ?? '')) right++;
    }
    return { q, key: quiz.key[q] ?? '', counts, right, correct: subs.length ? (right / subs.length) * 100 : 0, sheets: subs.length };
  });
}

/** A student's result in each of the section's quizzes, oldest first. */
export function history(db: Database, section: Section, student: Student) {
  return db.quizzes
    .filter((q) => q.sectionId === section.id)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((quiz) => {
      const sub = db.submissions.find((s) => s.quizId === quiz.id && matches(student, s));
      return { quiz, sub, percent: sub ? percent(quiz, sub) : null };
    });
}

export function ranking(db: Database, section: Section) {
  return section.roster
    .map((student) => {
      const results = history(db, section, student);
      const done = results.map((r) => r.percent).filter((p): p is number => p !== null);
      return { student, average: mean(done), taken: results.filter((r) => r.sub).length };
    })
    .sort((a, b) => (b.average ?? -1) - (a.average ?? -1));
}
