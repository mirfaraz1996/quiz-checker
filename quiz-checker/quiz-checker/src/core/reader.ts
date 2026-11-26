/** Reads the letter in every answer box of a sheet. */
import { findGrid, type Rect } from './grid';
import { extractGlyph } from './glyph';
import { CLASSES, predict } from './model';
import type { Gray } from './image';

export interface ReadAnswer {
  /** 'A'..'E', or '' when blank or unreadable. */
  letter: string;
  /** 0..1 */
  confidence: number;
  /** The teacher should look at this one. */
  check: boolean;
  box: Rect;
}

export interface ReadSheet {
  page: Gray;
  angle: number;
  answers: ReadAnswer[];
}

/** Below this the box is highlighted for the teacher to confirm. */
export const CHECK_BELOW = 0.9;

export function readCell(page: Gray, box: Rect, options: number): ReadAnswer {
  const glyph = extractGlyph(page, box);
  if (!glyph.pixels) return { letter: '', confidence: 1, check: glyph.messy, box };
  const p = predict(glyph.pixels);
  let best = 0;
  for (let i = 1; i < options; i++) if (p[i] > p[best]) best = i;
  const other = p[CLASSES.indexOf('?')];
  const confidence = p[best];
  // Looks more like a scribble than any option: leave it for the teacher.
  if (confidence < 0.25 || other > 0.7) return { letter: '', confidence, check: true, box };
  return { letter: CLASSES[best], confidence, check: glyph.messy || confidence < CHECK_BELOW, box };
}

export function readSheet(image: Gray, questions: number, options: number): ReadSheet | null {
  const grid = findGrid(image, questions);
  if (!grid) return null;
  return { page: grid.page, angle: grid.angle, answers: grid.cells.map((box) => readCell(grid.page, box, options)) };
}
