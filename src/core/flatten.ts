// A sheet photographed by hand is seen at an angle. The answer table is the one
// big ruled shape on it, so its four corners say how the page was seen, and the
// picture can be redrawn square on. No DOM: this runs in the app, on the class
// page and in the tests.
import { findGrid, type GridResult } from './grid';
import { binarize, type Gray } from './image';

export type Point = [number, number];
/** Top left, top right, bottom right, bottom left. */
export type Quad = [Point, Point, Point, Point];

/** Shrinks by averaging, which keeps thin printed rules visible. */
export function shrink(img: Gray, longest: number): Gray {
  const scale = Math.max(img.width, img.height) / longest;
  if (scale <= 1) return img;
  const width = Math.round(img.width / scale);
  const height = Math.round(img.height / scale);
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor(y * scale);
    const y1 = Math.min(img.height, Math.max(y0 + 1, Math.floor((y + 1) * scale)));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor(x * scale);
      const x1 = Math.min(img.width, Math.max(x0 + 1, Math.floor((x + 1) * scale)));
      let sum = 0;
      for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) sum += img.data[j * img.width + i];
      data[y * width + x] = sum / ((x1 - x0) * (y1 - y0));
    }
  }
  return { data, width, height };
}

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Whether the corners go round once without folding back, as a seen rectangle does. */
function convex(q: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = q[i];
    const [bx, by] = q[(i + 1) % 4];
    const [cx, cy] = q[(i + 2) % 4];
    const turn = Math.sign((bx - ax) * (cy - by) - (by - ay) * (cx - bx));
    if (!turn || (sign && turn !== sign)) return false;
    sign = turn;
  }
  return true;
}

/** A repeatable stream of numbers, so that a photo is always read the same way. */
function numbers(seed: number) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}

/**
 * The straight line v = a*u + b that most of the points lie on, however far off
 * the rest are. Null if too few agree.
 */
function mainLine(points: Point[], close: number): [number, number] | null {
  if (points.length < 12) return null;
  const next = numbers(points.length + 7);
  let best: Point[] = [];
  for (let k = 0; k < 120; k++) {
    const p = points[Math.floor(next() * points.length)];
    const q = points[Math.floor(next() * points.length)];
    if (Math.abs(q[0] - p[0]) < 8) continue;
    const a = (q[1] - p[1]) / (q[0] - p[0]);
    if (Math.abs(a) > 1) continue;
    const near = points.filter((r) => Math.abs(r[1] - p[1] - a * (r[0] - p[0])) <= close);
    if (near.length > best.length) best = near;
  }
  if (best.length < points.length * 0.3) return null;
  const mean = [0, 1].map((i) => best.reduce((n, p) => n + p[i], 0) / best.length);
  let top = 0, bottom = 0;
  for (const [u, v] of best) (top += (u - mean[0]) * (v - mean[1])), (bottom += (u - mean[0]) ** 2);
  return [top / bottom, mean[1] - (top / bottom) * mean[0]];
}

/** Where y = a*x + b meets x = c*y + d. */
const meet = ([a, b]: [number, number], [c, d]: [number, number]): Point => {
  const x = (c * b + d) / (1 - c * a);
  return [x, a * x + b];
};

const usable = (quad: Quad, least: number) => {
  if (!convex(quad)) return false;
  const sides = [0, 1, 2, 3].map((k) => distance(quad[k], quad[(k + 1) % 4]));
  // Opposite sides of a rectangle seen at a slant stay roughly alike.
  const alike = (a: number, b: number) => Math.min(a, b) > Math.max(a, b) * 0.55;
  return alike(sides[0], sides[2]) && alike(sides[1], sides[3]) && Math.min(...sides) >= least;
};

/**
 * Outlines of big, mostly empty shapes made of dark lines, biggest first. Each
 * shape gives its corners twice over: where the straight lines along its four
 * sides meet, and its furthest points towards each diagonal.
 */
export function tableOutlines(img: Gray, offset: number, look = 1000, most = 4): Quad[] {
  const small = shrink(img, look);
  const back = img.width / small.width;
  const { width: w, height: h } = small;
  const ref = Math.min(w, h);
  const ink = binarize(small, Math.max(6, Math.round(ref / 60)), offset);
  const stack = new Int32Array(w * h);
  const shapes: { pixels: number[]; cut: boolean }[] = [];
  for (let seed = 0; seed < ink.length; seed++) {
    if (!ink[seed]) continue;
    let top = 0;
    const pixels: number[] = [];
    let x0 = w, x1 = 0, y0 = h, y1 = 0;
    stack[top++] = seed;
    ink[seed] = 0;
    while (top) {
      const i = stack[--top];
      const x = i % w, y = (i / w) | 0;
      pixels.push(i);
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const n = ny * w + nx;
          if (ink[n]) (ink[n] = 0), (stack[top++] = n);
        }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (Math.max(bw, bh) < ref * 0.35 || Math.min(bw, bh) < ref * 0.05 || pixels.length > bw * bh * 0.4) continue;
    // A table is inside the picture; what runs off it is usually the desk or the page's edge.
    shapes.push({ pixels, cut: x0 === 0 || y0 === 0 || x1 === w - 1 || y1 === h - 1 });
  }
  const quads: Quad[] = [];
  const scaled = (q: Quad) => q.map(([x, y]): Point => [x * back, y * back]) as Quad;
  shapes.sort((a, b) => Number(a.cut) - Number(b.cut) || b.pixels.length - a.pixels.length);
  for (const { pixels } of shapes.slice(0, most)) {
    // The outermost pixel of every column and every row.
    const above = new Map<number, number>(), below = new Map<number, number>();
    const before = new Map<number, number>(), after = new Map<number, number>();
    const corner = [0, 0, 0, 0];
    const reach = [Infinity, -Infinity, -Infinity, Infinity];
    for (const i of pixels) {
      const x = i % w, y = (i / w) | 0;
      if (!(above.get(x)! <= y)) above.set(x, y);
      if (!(below.get(x)! >= y)) below.set(x, y);
      if (!(before.get(y)! <= x)) before.set(y, x);
      if (!(after.get(y)! >= x)) after.set(y, x);
      const down = x + y, across = x - y;
      if (down < reach[0]) (reach[0] = down), (corner[0] = i);
      if (across > reach[1]) (reach[1] = across), (corner[1] = i);
      if (down > reach[2]) (reach[2] = down), (corner[2] = i);
      if (across < reach[3]) (reach[3] = across), (corner[3] = i);
    }
    const top = mainLine([...above], 2.5), bottom = mainLine([...below], 2.5);
    const left = mainLine([...before], 2.5), right = mainLine([...after], 2.5);
    const least = ref * 0.05;
    if (top && bottom && left && right) {
      const q: Quad = [meet(top, left), meet(top, right), meet(bottom, right), meet(bottom, left)];
      const inside = q.every(([x, y]) => x > -w * 0.1 && y > -h * 0.1 && x < w * 1.1 && y < h * 1.1);
      if (inside && usable(q, least)) quads.push(scaled(q));
    }
    const far = corner.map((i): Point => [i % w, (i / w) | 0]) as Quad;
    if (usable(far, least)) quads.push(scaled(far));
  }
  return quads;
}

/** The projective map taking each of `from` to the matching point of `to`. */
export function homography(from: Quad, to: Quad): number[] {
  const m: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = from[i];
    const [u, v] = to[i];
    m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    m.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c || !m[r][c]) continue;
      const k = m[r][c] / m[c][c];
      for (let j = c; j < 9; j++) m[r][j] -= k * m[c][j];
    }
  }
  return [...m.map((row, i) => row[8] / row[i]), 1];
}

/**
 * Redraws the picture so that `quad` becomes an upright rectangle in a portrait
 * page, of which the rectangle takes `share` of the width.
 */
export function squareOn(img: Gray, quad: Quad, share: number): Gray {
  const wide = (distance(quad[0], quad[1]) + distance(quad[3], quad[2])) / 2;
  const tall = (distance(quad[0], quad[3]) + distance(quad[1], quad[2])) / 2;
  const width = Math.round(Math.min(2200, wide / share));
  const scale = width / (wide / share);
  const rw = wide * scale, rh = tall * scale;
  // A whole page needs little room around it; a table has the page around it.
  const height = Math.round(Math.max(width * 1.2, rh * (share > 0.9 ? 1.06 : 2)));
  const left = (width - rw) / 2, top = (height - rh) / 2;
  const h = homography(
    [[left, top], [left + rw, top], [left + rw, top + rh], [left, top + rh]],
    quad,
  );
  const out = new Uint8Array(width * height).fill(255);
  const { data, width: sw, height: sh } = img;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const d = h[6] * x + h[7] * y + 1;
      const sx = (h[0] * x + h[1] * y + h[2]) / d;
      const sy = (h[3] * x + h[4] * y + h[5]) / d;
      const x0 = Math.floor(sx), y0 = Math.floor(sy);
      if (x0 < 0 || y0 < 0 || x0 >= sw - 1 || y0 >= sh - 1) continue;
      const fx = sx - x0, fy = sy - y0, i = y0 * sw + x0;
      out[y * width + x] =
        (data[i] * (1 - fx) + data[i + 1] * fx) * (1 - fy) + (data[i + sw] * (1 - fx) + data[i + sw + 1] * fx) * fy + 0.5;
    }
  }
  return { data: out, width, height };
}

/** The average of each pixel and its neighbours within `r`. */
function soften({ data, width: w, height: h }: Gray, r: number): Float32Array {
  const across = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let x = -r; x <= r; x++) sum += data[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      across[row + x] = sum / (2 * r + 1);
      sum += data[row + Math.min(w - 1, x + r + 1)] - data[row + Math.max(0, x - r)];
    }
  }
  const sum = new Float32Array(w);
  for (let y = -r; y <= r; y++) {
    const row = Math.min(h - 1, Math.max(0, y)) * w;
    for (let x = 0; x < w; x++) sum[x] += across[row + x];
  }
  for (let y = 0; y < h; y++) {
    const row = y * w, next = Math.min(h - 1, y + r + 1) * w, last = Math.max(0, y - r) * w;
    for (let x = 0; x < w; x++) {
      out[row + x] = sum[x] / (2 * r + 1);
      sum[x] += across[next + x] - across[last + x];
    }
  }
  return out;
}

/** Steepens edges. A camera blurs a table's faint rules until they are lost. */
export function sharpen(img: Gray): Gray {
  const soft = soften(img, 2);
  const data = new Uint8Array(img.data.length);
  for (let i = 0; i < data.length; i++) {
    data[i] = Math.max(0, Math.min(255, 2 * img.data[i] - soft[i] + 0.5));
  }
  return { data, width: img.width, height: img.height };
}

/** Two outlines so close that trying both would tell nothing new. */
const same = (a: Quad, b: Quad, close: number) => a.every((p, i) => distance(p, b[i]) < close);

/** The ways of looking for the table: how dark a line must be. */
const OFFSETS = [12, 6];

/** Where the answer table was found, in a picture of a sheet. */
export interface PhotoGrid {
  /** The picture the table was found in: the photo, redrawn square on. */
  view: Gray;
  /** Boxes in `grid` refer to `grid.page`, which may be a sharpened, turned copy of `view`. */
  grid: GridResult;
}

/**
 * Finds the answer table in a photograph of a sheet, however it was held. Null
 * if it cannot be seen well enough: the photo should be taken again.
 */
export function findPhotoGrid(image: Gray, questions: number): PhotoGrid | null {
  const look = (view: Gray): PhotoGrid | null => {
    const grid = findGrid(sharpen(view), questions);
    return grid && { view, grid };
  };
  const close = Math.max(image.width, image.height) * 0.006;
  const seen: Quad[] = [];
  const sideways: Quad[] = [];
  for (const offset of OFFSETS) {
    for (const quad of tableOutlines(image, offset)) {
      if (seen.some((q) => same(q, quad, close))) continue;
      seen.push(quad);
      const slim = distance(quad[1], quad[2]) / distance(quad[0], quad[1]);
      // An answer table is much wider than it is tall. One far taller is on its side.
      if (slim > 1.9) {
        sideways.push(quad);
        continue;
      }
      // The shape may be the sheet itself, or the table, which takes most of the
      // page's width (or, on some sheets, rather less).
      for (const share of slim > 1.1 ? [0.97] : [0.82, 0.6]) {
        const found = look(squareOn(image, quad, share));
        if (found) return found;
      }
    }
  }
  // A flat scan, or a table whose outline was not found.
  const grid = findGrid(image, questions);
  const straight = grid ? { view: image, grid } : look(image);
  if (straight) return straight;
  for (const [a, b, c, d] of sideways.slice(0, 3)) {
    for (const quad of [[b, c, d, a], [d, a, b, c]] as Quad[]) {
      const found = look(squareOn(image, quad, 0.82));
      if (found) return found;
    }
  }
  return null;
}
