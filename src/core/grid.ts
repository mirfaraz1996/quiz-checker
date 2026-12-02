/**
 * Finds the answer grid on a quiz sheet: a ruled table whose rows alternate
 * between question numbers (shaded / shorter) and empty answer boxes.
 */
import { binarize, deskew, estimateSkew, percentile, type Gray } from './image';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface GridResult {
  /** The straightened page. All rects refer to this image. */
  page: Gray;
  /** Rotation (radians) that was removed to straighten it. */
  angle: number;
  /** One box per question, in question order. */
  cells: Rect[];
}

/**
 * Adds pixels that are darker than the paper on both sides of them. This keeps
 * faint printed rules that the local average misses when dark writing is close by.
 */
function withRidges(page: Gray, ink: Uint8Array, step: number, reach: number): Uint8Array {
  const { data } = page;
  const out = new Uint8Array(ink);
  for (let i = step * reach; i < data.length - step * reach; i++) {
    if (Math.min(data[i - step * reach], data[i + step * reach]) - data[i] > 14) out[i] = 1;
  }
  return out;
}

/** Keeps only ink that is part of a long horizontal or vertical stroke. */
function lineMask(page: Gray, ink: Uint8Array, minH: number, minV: number): Uint8Array {
  const { width: w, height: h } = page;
  const reach = Math.max(3, Math.round(Math.min(w, h) / 400));
  const flat = withRidges(page, ink, w, reach);
  const upright = withRidges(page, ink, 1, reach);
  // Thicken by one pixel so slightly tilted rules still form unbroken runs.
  const thickV = new Uint8Array(ink.length);
  const thickH = new Uint8Array(ink.length);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      thickV[i] = flat[i] | flat[i - w] | flat[i + w];
      thickH[i] = upright[i] | upright[i - 1] | upright[i + 1];
    }
  }
  const out = new Uint8Array(ink.length);
  for (let y = 0; y < h; y++) {
    let start = 0;
    for (let x = 0; x <= w; x++) {
      if (x < w && thickV[y * w + x]) continue;
      if (x - start >= minH) out.fill(1, y * w + start, y * w + x);
      start = x + 1;
    }
  }
  for (let x = 0; x < w; x++) {
    let start = 0;
    for (let y = 0; y <= h; y++) {
      if (y < h && thickH[y * w + x]) continue;
      if (y - start >= minV) for (let k = start; k < y; k++) out[k * w + x] = 1;
      start = y + 1;
    }
  }
  return out;
}

/** Enclosed blank regions that are shaped like table cells. */
function findBoxes(lines: Uint8Array, w: number, h: number, ref: number): Rect[] {
  const seen = new Uint8Array(lines);
  const stack = new Int32Array(w * h);
  const boxes: Rect[] = [];
  for (let seed = 0; seed < seen.length; seed++) {
    if (seen[seed]) continue;
    let top = 0, area = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    stack[top++] = seed;
    seen[seed] = 1;
    while (top) {
      const i = stack[--top];
      const x = i % w, y = (i / w) | 0;
      area++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0 && !seen[i - 1]) (seen[i - 1] = 1), (stack[top++] = i - 1);
      if (x < w - 1 && !seen[i + 1]) (seen[i + 1] = 1), (stack[top++] = i + 1);
      if (y > 0 && !seen[i - w]) (seen[i - w] = 1), (stack[top++] = i - w);
      if (y < h - 1 && !seen[i + w]) (seen[i + w] = 1), (stack[top++] = i + w);
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (bw < ref * 0.035 || bw > ref * 0.3 || bh < ref * 0.014 || bh > ref * 0.14) continue;
    if (area < bw * bh * 0.55) continue;
    boxes.push({ x: x0, y: y0, w: bw, h: bh });
  }
  return boxes;
}

const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];

/** Groups boxes into tables, and fills in any box that a stray pen stroke broke up. */
export function buildTables(boxes: Rect[]): Rect[][][] {
  const rows: Rect[][] = [];
  for (const b of [...boxes].sort((a, c) => a.y + a.h / 2 - (c.y + c.h / 2))) {
    const row = rows.find(
      (r) => Math.abs(r[0].y + r[0].h / 2 - (b.y + b.h / 2)) < Math.min(r[0].h, b.h) * 0.4,
    );
    if (row) row.push(b);
    else rows.push([b]);
  }
  const good = rows
    .map((r) => {
      const mw = median(r.map((b) => b.w));
      return r.filter((b) => Math.abs(b.w - mw) < mw * 0.25).sort((a, b) => a.x - b.x);
    })
    .filter((r) => r.length >= 3)
    .sort((a, b) => a[0].y - b[0].y);

  const groups: Rect[][][] = [];
  for (const row of good) {
    const group = groups.find((g) => {
      const prev = g[g.length - 1];
      const ph = median(prev.map((b) => b.h)), rh = median(row.map((b) => b.h));
      const gap = median(row.map((b) => b.y)) - (median(prev.map((b) => b.y)) + ph);
      const pw = median(prev.map((b) => b.w)), rw = median(row.map((b) => b.w));
      const overlap =
        Math.min(prev[prev.length - 1].x + pw, row[row.length - 1].x + rw) - Math.max(prev[0].x, row[0].x);
      return gap < Math.max(ph, rh) * 0.7 && gap > -rh * 0.3 && Math.abs(pw - rw) < pw * 0.2 && overlap > pw;
    });
    if (group) group.push(row);
    else groups.push([row]);
  }

  return groups.map((g) => {
    const cw = median(g.flat().map((b) => b.w));
    const columns: number[][] = [];
    for (const x of g.flat().map((b) => b.x + b.w / 2).sort((a, b) => a - b)) {
      const last = columns[columns.length - 1];
      if (last && x - last[last.length - 1] < cw * 0.5) last.push(x);
      else columns.push([x]);
    }
    const centres = columns.filter((c) => c.length >= Math.max(1, Math.floor(g.length / 2))).map(median);
    return g.map((row) => {
      const h = median(row.map((b) => b.h));
      // A box of the wrong height has merged with its neighbour through a gap in a rule.
      const sound = row.filter((b) => Math.abs(b.h - h) < h * 0.2);
      // Rows can still slope slightly (perspective), so estimate missing boxes along the slope.
      const slopes: number[] = [];
      for (const a of sound) for (const b of sound) if (b.x - a.x > cw) slopes.push((b.y - a.y) / (b.x - a.x));
      const slope = slopes.length ? median(slopes) : 0;
      const base = median(sound.map((b) => b.y - slope * b.x));
      return centres.map((cx) => {
        const x = Math.round(cx - cw / 2);
        return (
          sound.find((b) => Math.abs(b.x + b.w / 2 - cx) < cw * 0.35) ?? { x, y: Math.round(base + slope * x), w: cw, h }
        );
      });
    });
  });
}

/** Picks the answer boxes out of a table whose rows go: numbers, answers, numbers, answers... */
function answerCells(page: Gray, table: Rect[][], questions: number): Rect[] {
  const stats = table.map((row) => ({
    h: median(row.map((b) => b.h)),
    paper: median(row.map((b) => percentile(page, b.x + 2, b.y + 2, b.w - 4, b.h - 4, 0.7))),
  }));
  const cells: Rect[] = [];
  for (let i = 0; i + 1 < table.length; ) {
    const head = stats[i], body = stats[i + 1];
    const taller = body.h > head.h * 1.18;
    const whiter = body.paper - head.paper > 9 && body.h > head.h * 0.85;
    if (taller || whiter) {
      cells.push(...table[i + 1]);
      i += 2;
    } else i += 1;
  }
  if (cells.length >= questions) return cells;
  // Some sheets print the numbers above the table, so every row of it is answer boxes.
  const all = table.flat();
  const same = table.every((row) => row.length === table[0].length) && table.every((row) => Math.abs(median(row.map((b) => b.h)) - stats[0].h) < stats[0].h * 0.25);
  // Answer boxes are close to square; the long, thin cells of a marks table are not.
  const squarish = median(all.map((b) => b.w / b.h)) < 3;
  return same && squarish && table[0].length >= 4 && all.length >= questions ? all : cells;
}

/** Returns null when no table with at least `questions` answer boxes is visible. */
export function findGrid(input: Gray, questions: number): GridResult | null {
  // Sizes are relative to the short side, which is the page width on a portrait scan.
  const ref = Math.min(input.width, input.height);
  const radius = Math.max(8, Math.round(ref / 90));
  for (const offset of [12, 6, 22]) {
    const rough = binarize(input, radius, offset);
    const angle = estimateSkew(rough, input.width, input.height);
    const turned = Math.abs(angle) > 0.0015;
    const page = turned ? deskew(input, angle) : input;
    const { width: w, height: h } = page;
    const ink = turned ? binarize(page, radius, offset) : rough;
    const lines = lineMask(page, ink, Math.round(ref * 0.035), Math.round(ref * 0.022));
    let best: Rect[] = [];
    for (const table of buildTables(findBoxes(lines, w, h, ref))) {
      const cells = answerCells(page, table, questions);
      if (cells.length >= questions && (!best.length || cells[0].y < best[0].y)) best = cells;
    }
    if (best.length) return { page, angle: turned ? angle : 0, cells: best.slice(0, questions) };
  }
  return null;
}
