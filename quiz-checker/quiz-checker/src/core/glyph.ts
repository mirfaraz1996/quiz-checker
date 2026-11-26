/** Turns one answer box into a 28x28 image of the handwritten mark inside it. */
import type { Gray } from './image';
import { percentile } from './image';
import type { Rect } from './grid';

export interface Glyph {
  /** null when the box is empty. */
  pixels: Float32Array | null;
  /** True when there seem to be several separate marks (e.g. a correction),
   *  or something too faint to read. */
  messy: boolean;
}

interface Blob {
  pts: number[];
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export function extractGlyph(page: Gray, cell: Rect): Glyph {
  // Step inside the border so the printed rules are not read as part of the letter.
  const mx = Math.max(3, Math.round(cell.w * 0.035)), my = Math.max(3, Math.round(cell.h * 0.07));
  const x = cell.x + mx, y = cell.y + my;
  const w = Math.min(page.width - x, cell.w - 2 * mx), h = Math.min(page.height - y, cell.h - 2 * my);
  const empty = { pixels: null, messy: false };
  if (w < 8 || h < 8 || x < 0 || y < 0) return empty;

  const paper = percentile(page, x, y, w, h, 0.8);
  const dark = percentile(page, x, y, w, h, 0.005);
  const contrast = paper - dark;
  // Very light pencil: do not call it blank without telling the teacher.
  if (contrast < 35) return { pixels: null, messy: contrast >= 24 };
  const threshold = Math.max(24, contrast * 0.4);

  const mask = new Uint8Array(w * h);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) mask[j * w + i] = paper - page.data[(y + j) * page.width + x + i] > threshold ? 1 : 0;

  const blobs: Blob[] = [];
  const seen = new Uint8Array(w * h);
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || seen[s]) continue;
    const b: Blob = { pts: [], x0: w, x1: 0, y0: h, y1: 0 };
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const p = stack.pop()!;
      const px = p % w, py = (p / w) | 0;
      b.pts.push(p);
      b.x0 = Math.min(b.x0, px);
      b.x1 = Math.max(b.x1, px);
      b.y0 = Math.min(b.y0, py);
      b.y1 = Math.max(b.y1, py);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = px + dx, ny = py + dy, n = ny * w + nx;
          if (nx >= 0 && ny >= 0 && nx < w && ny < h && mask[n] && !seen[n]) (seen[n] = 1), stack.push(n);
        }
    }
    const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1;
    const speck = b.pts.length < Math.max(6, h * h * 0.004) || Math.max(bw, bh) < h * 0.1;
    // Leftover slivers of the table border: long, thin and hugging an edge.
    const ruleH = (b.y0 <= 1 || b.y1 >= h - 2) && bh <= h * 0.14 && bw >= h * 0.3;
    const ruleV = (b.x0 <= 1 || b.x1 >= w - 2) && bw <= h * 0.14 && bh >= h * 0.5;
    if (!speck && !ruleH && !ruleV) blobs.push(b);
  }
  if (!blobs.length) return empty;

  blobs.sort((a, b) => b.pts.length - a.pts.length);
  const main = blobs[0];
  let { x0, x1, y0, y1 } = main;
  const kept = [main];
  let messy = false;
  // Join pieces that belong to the same letter (broken pen strokes).
  const near = h * 0.18;
  const rest = blobs.slice(1);
  for (let changed = true; changed; ) {
    changed = false;
    for (let k = rest.length - 1; k >= 0; k--) {
      const b = rest[k];
      if (b.x0 - x1 < near && x0 - b.x1 < near && b.y0 - y1 < near && y0 - b.y1 < near) {
        x0 = Math.min(x0, b.x0);
        x1 = Math.max(x1, b.x1);
        y0 = Math.min(y0, b.y0);
        y1 = Math.max(y1, b.y1);
        kept.push(b);
        rest.splice(k, 1);
        changed = true;
      }
    }
  }
  if (rest.some((b) => b.pts.length > main.pts.length * 0.3)) messy = true;

  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const total = kept.reduce((n, b) => n + b.pts.length, 0);
  if (Math.max(bw, bh) < h * 0.22 || total < h * h * 0.012) return empty;

  // Soft ink strength, padded by one pixel so anti-aliased edges survive.
  const soft = new Float32Array(bw * bh);
  for (const b of kept)
    for (const p of b.pts) {
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const px = (p % w) + dx, py = ((p / w) | 0) + dy;
          if (px < x0 || py < y0 || px > x1 || py > y1) continue;
          const v = (paper - page.data[(y + py) * page.width + x + px]) / (threshold * 1.5);
          soft[(py - y0) * bw + px - x0] = Math.max(0, Math.min(1, v));
        }
    }
  return { pixels: thicken(normalizeGlyph(soft, bw, bh), total / Math.max(bw, bh)), messy };
}

/** Thin pens become hair-thin after scaling down; widen them to match the training data. */
function thicken(img: Float32Array, inkPerLength: number): Float32Array {
  let filled = 0;
  for (const v of img) if (v > 0.5) filled++;
  if (filled > 95 || inkPerLength <= 0) return img;
  const out = new Float32Array(img.length);
  for (let y = 0; y < 28; y++)
    for (let x = 0; x < 28; x++) {
      const i = y * 28 + x;
      const around = Math.max(x ? img[i - 1] : 0, x < 27 ? img[i + 1] : 0, y ? img[i - 28] : 0, y < 27 ? img[i + 28] : 0);
      out[i] = Math.max(img[i], around * 0.7);
    }
  return out;
}

function areaMatrix(n: number, m: number): Float32Array {
  const a = new Float32Array(m * n);
  const s = n / m;
  for (let i = 0; i < m; i++) {
    const lo = i * s, hi = (i + 1) * s;
    for (let j = Math.floor(lo); j < Math.min(n, Math.ceil(hi)); j++)
      a[i * n + j] = Math.max(0, Math.min(hi, j + 1) - Math.max(lo, j)) / s;
  }
  return a;
}

/** Must stay identical to normalize() in training/train.py. */
export function normalizeGlyph(img: Float32Array, width: number, height: number): Float32Array {
  const out = new Float32Array(784);
  let max = 0;
  for (const v of img) max = Math.max(max, v);
  if (max <= 0) return out;
  let x0 = width, x1 = -1, y0 = height, y1 = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (img[y * width + x] > 0.25 * max) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, side = Math.max(w, h);
  const sq = new Float32Array(side * side);
  const ox = (side - w) >> 1, oy = (side - h) >> 1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) sq[(y + oy) * side + x + ox] = img[(y + y0) * width + x + x0] / max;
  const a = areaMatrix(side, 24);
  const tmp = new Float32Array(24 * side);
  for (let i = 0; i < 24; i++)
    for (let k = 0; k < side; k++) {
      const v = a[i * side + k];
      if (v) for (let j = 0; j < side; j++) tmp[i * side + j] += v * sq[k * side + j];
    }
  let mx = 0;
  for (let i = 0; i < 24; i++)
    for (let j = 0; j < 24; j++) {
      let s = 0;
      for (let k = 0; k < side; k++) s += tmp[i * side + k] * a[j * side + k];
      out[(i + 2) * 28 + j + 2] = s;
      mx = Math.max(mx, s);
    }
  if (mx > 0) for (let i = 0; i < 784; i++) out[i] /= mx;
  return out;
}
