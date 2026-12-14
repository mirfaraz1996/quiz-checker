/** The best, average and worst sheet of a quiz. */
import type { Database, Quiz, Submission } from '../types';
import { keptNos } from './online';
import { percent } from './stats';

export type Kind = 'best' | 'average' | 'worst';
export const KIND_NAMES: Record<Kind, string> = { best: 'Best', average: 'Average', worst: 'Worst' };

/**
 * The three sheets worth keeping, in that order, one sheet at most once. For a
 * quiz on the class page that has been finalized these are the ones picked
 * there. Otherwise they are chosen from the finished sheets that have pictures
 * here: the highest, the lowest, and the one closest to the class average.
 */
export function samplesOf(db: Database, quiz: Quiz): { kind: Kind; sub: Submission }[] {
  const subs = db.submissions.filter((s) => s.quizId === quiz.id);
  const out: { kind: Kind; sub: Submission }[] = [];
  const add = (kind: Kind, sub: Submission | undefined) => {
    if (sub && !out.some((o) => o.sub === sub)) out.push({ kind, sub });
  };
  const picks = quiz.online?.finalized ? quiz.online.picks : null;
  if (picks) {
    for (const kind of ['best', 'average', 'worst'] as const) add(kind, subs.find((s) => s.web && s.web.no === picks[kind]));
    return out;
  }
  const marked = subs.map((s) => ({ s, p: percent(quiz, s) })).filter((x): x is { s: Submission; p: number } => x.p !== null);
  if (!marked.length) return out;
  const mean = marked.reduce((n, x) => n + x.p, 0) / marked.length;
  const withPictures = marked.filter((x) => x.s.pages.length);
  const first = (rank: (a: { s: Submission; p: number }, b: { s: Submission; p: number }) => number) =>
    withPictures.slice().sort((a, b) => rank(a, b) || a.s.id.localeCompare(b.s.id))[0]?.s;
  add('best', first((a, b) => b.p - a.p));
  add('worst', first((a, b) => a.p - b.p));
  // The average sheet is neither of the other two, where there are others to choose from.
  const rest = withPictures.filter((x) => !out.some((o) => o.sub === x.s));
  const near = (list: typeof withPictures) => list.slice().sort((a, b) => Math.abs(a.p - mean) - Math.abs(b.p - mean) || a.s.id.localeCompare(b.s.id))[0]?.s;
  add('average', near(rest.length ? rest : withPictures));
  return (['best', 'average', 'worst'] as const).flatMap((k) => out.filter((o) => o.kind === k));
}

export { keptNos };
