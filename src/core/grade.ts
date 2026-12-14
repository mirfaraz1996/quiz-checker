import type { Answer, Database, Quiz, Section, Submission } from '../types';
import { normalise } from './names';

export const isCorrect = (answer: string, key: string) => answer !== '' && key.includes(answer);

export const keyComplete = (quiz: Quiz) =>
  quiz.key.length >= quiz.questions && quiz.key.slice(0, quiz.questions).every((k) => k !== '');

export const mcqMax = (quiz: Quiz) => round(quiz.questions * quiz.marksPerQuestion);

/** Marks as marked, before the quiz's weight is applied. */
export const rawMax = (quiz: Quiz) => round(mcqMax(quiz) + quiz.partBMax);

/** What the quiz counts for: its weight, or else the marks as marked. */
export const totalMax = (quiz: Quiz) => (quiz.weight && quiz.weight > 0 ? round(quiz.weight) : rawMax(quiz));

/** Brings marks out of `rawMax` to the quiz's weight. */
export const weighted = (quiz: Quiz, marks: number) => {
  const raw = rawMax(quiz);
  return quiz.weight && quiz.weight > 0 && raw ? round((marks * quiz.weight) / raw) : marks;
};

const round = (n: number) => Math.round(n * 100) / 100;

export function mcqScore(quiz: Quiz, answers: Answer[]): number {
  let right = 0;
  for (let i = 0; i < quiz.questions; i++) if (isCorrect(answers[i]?.letter ?? '', quiz.key[i] ?? '')) right++;
  return round(right * quiz.marksPerQuestion);
}

export const totalScore = (quiz: Quiz, s: Submission) => weighted(quiz, round(mcqScore(quiz, s.answers) + (s.partB ?? 0)));

/** A sheet on the class page that has not been read or confirmed there yet. */
export const unconfirmed = (s: Submission) => !!s.web?.needs.some((n) => n !== 'written');

/** Reasons the teacher should open this sheet. Empty means it looks fine. */
export function issues(s: Submission, all: Submission[], section: Section): string[] {
  const out: string[] = [];
  const roll = normalise(s.roll);
  if (roll && all.some((o) => o.id !== s.id && o.quizId === s.quizId && normalise(o.roll) === roll))
    out.push('Same roll number as another sheet');
  // Results from the class page are checked there, so only say what is left.
  if (s.web) {
    if (s.web.needs.includes('reading')) out.push('Waiting to be read');
    if (s.web.needs.includes('check')) out.push('To check on the class page');
    return out;
  }
  if (s.reviewed) return out;
  if (s.gridMissing) out.push('Answer grid not found');
  const unsure = s.answers.filter((a) => a.check).length;
  if (unsure) out.push(unsure === 1 ? '1 answer to confirm' : `${unsure} answers to confirm`);
  if (!s.name.trim() && !s.roll.trim()) out.push('No name read');
  else if (section.roster.length && !section.roster.some((r) => matches(r, s))) out.push('Not on the class list');
  return out;
}

export const matches = (r: { roll: string; name: string }, s: { roll: string; name: string }) =>
  r.roll ? normalise(r.roll) === normalise(s.roll) : normalise(r.name) === normalise(s.name);

function csvCell(v: string | number | null): string {
  if (v === null) return '';
  let s = String(v);
  // Stop spreadsheet apps treating scanned text as a formula.
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const toCsv = (rows: (string | number | null)[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

export const byRoll = (a: { roll: string; name: string }, b: { roll: string; name: string }) =>
  a.roll.localeCompare(b.roll, undefined, { numeric: true }) || a.name.localeCompare(b.name);

export function quizCsv(db: Database, quiz: Quiz): string {
  const section = db.sections.find((s) => s.id === quiz.sectionId)!;
  const graded = keyComplete(quiz);
  const head = ['Roll No', 'Name', 'Section', 'Quiz', `MCQ /${mcqMax(quiz)}`];
  if (quiz.partBMax) head.push(`Part B /${quiz.partBMax}`);
  head.push(`Total /${totalMax(quiz)}`, 'Needs check');
  for (let i = 1; i <= quiz.questions; i++) head.push(`Q${i}`);
  const subs = db.submissions.filter((s) => s.quizId === quiz.id).sort(byRoll);
  const rows = subs.map((s) => {
    const row: (string | number | null)[] = [s.roll, s.name, section.name, quiz.title];
    row.push(graded && !s.web?.needs.includes('reading') ? mcqScore(quiz, s.answers) : null);
    if (quiz.partBMax) row.push(s.partB);
    // A total without the written marks would look final, so leave it empty.
    const complete = graded && !unconfirmed(s) && (!quiz.partBMax || s.partB !== null);
    row.push(complete ? totalScore(quiz, s) : null, issues(s, subs, section).join('; '));
    for (let i = 0; i < quiz.questions; i++) row.push(s.answers[i]?.letter ?? '');
    return row;
  });
  return toCsv([head, ...rows]);
}

/** One row per student, one column per quiz. */
export function gradebookCsv(db: Database, section: Section): string {
  const quizzes = db.quizzes.filter((q) => q.sectionId === section.id);
  const people = new Map<string, { roll: string; name: string; marks: Map<string, number | string> }>();
  const keyOf = (p: { roll: string; name: string }) => normalise(p.roll) || 'name:' + normalise(p.name);
  for (const r of section.roster) people.set(keyOf(r), { ...r, marks: new Map() });
  for (const quiz of quizzes) {
    for (const s of db.submissions.filter((x) => x.quizId === quiz.id)) {
      let k = keyOf(s);
      if (k === 'name:') k = 'sheet:' + s.id;
      const person = people.get(k) ?? { roll: s.roll, name: s.name, marks: new Map() };
      people.set(k, person);
      const complete = keyComplete(quiz) && !unconfirmed(s) && (!quiz.partBMax || s.partB !== null);
      const mark = complete ? totalScore(quiz, s) : 'incomplete';
      person.marks.set(quiz.id, person.marks.has(quiz.id) ? 'duplicate' : mark);
    }
  }
  const head = ['Roll No', 'Name', ...quizzes.map((q) => `${q.title} /${totalMax(q)}`)];
  const rows = [...people.values()]
    .sort(byRoll)
    .map((p) => [p.roll, p.name, ...quizzes.map((q) => p.marks.get(q.id) ?? null)]);
  return toCsv([head, ...rows]);
}
