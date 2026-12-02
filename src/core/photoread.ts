// Reads the letters off a photograph of a sheet. No DOM.
import { findPhotoGrid } from './flatten';
import { deskew, type Gray } from './image';
import { readCell, type ReadSheet } from './reader';

/**
 * Null if the answer table cannot be seen. Boxes in the answer refer to `page`
 * of what comes back, which is the photo redrawn square on.
 */
export function readPhoto(image: Gray, questions: number, options: number): ReadSheet | null {
  const found = findPhotoGrid(image, questions);
  if (!found) return null;
  const { view, grid } = found;
  const page = grid.angle ? deskew(view, grid.angle) : view;
  // Each letter is read twice, from a sharpened copy and from the picture as it
  // was. A box either reading is unsure of, or where they differ, is one for the
  // teacher.
  const answers = grid.cells.map((box) => {
    const a = readCell(grid.page, box, options);
    const b = readCell(page, box, options);
    const best = b.confidence > a.confidence ? b : a;
    return { ...best, check: a.letter !== b.letter || a.check || b.check };
  });
  return { page, angle: grid.angle, answers };
}
