// Sheets whose answer table is only boxes, with the question numbers printed above it.
import { describe, expect, test } from 'vitest';
import { findGrid } from '../src/core/grid';

/** A white page with a ruled table of `rows` by `cols` empty boxes and no number cells. */
function plain(rows: number, cols: number) {
  const width = 1200, height = 1600, data = new Uint8Array(width * height).fill(245);
  const bw = 90, bh = 55, x0 = 100, y0 = 300;
  const dark = (x: number, y: number) => (data[y * width + x] = 30);
  for (let r = 0; r <= rows; r++) for (let x = x0; x <= x0 + cols * bw; x++) for (let t = 0; t < 3; t++) dark(x, y0 + r * (bh + 22) + t);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c <= cols; c++) for (let y = y0 + r * (bh + 22); y <= y0 + r * (bh + 22) + bh + 22; y++) for (let t = 0; t < 3; t++) dark(x0 + c * bw + t, y);
  return { data, width, height };
}

describe('an answer table with no number cells', () => {
  test('is found, every row being answers', () => {
    const grid = findGrid(plain(2, 10), 20);
    expect(grid?.cells.length).toBe(20);
    // Question 11 is the first box of the second row.
    expect(grid!.cells[10].y).toBeGreaterThan(grid!.cells[9].y);
    expect(grid!.cells[10].x).toBeLessThan(grid!.cells[9].x);
  });
  test('is not taken for the answers when it has fewer boxes than questions', () => {
    expect(findGrid(plain(2, 10), 25)).toBeNull();
  });
});
