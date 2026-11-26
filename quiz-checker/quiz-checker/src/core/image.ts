/** Grayscale image helpers. No DOM here, so everything is unit-testable in Node. */

export interface Gray {
  data: Uint8Array;
  width: number;
  height: number;
}

export function toGray(rgba: ArrayLike<number>, width: number, height: number): Gray {
  const data = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < data.length; i++, j += 4) {
    // Luma. Blue and red pen both stay clearly darker than paper.
    data[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  }
  return { data, width, height };
}

/** 1 = ink. A pixel is ink when it is clearly darker than its neighbourhood. */
export function binarize(img: Gray, radius: number, offset: number): Uint8Array {
  const { data, width: w, height: h } = img;
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += data[y * w + x];
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius), y1 = Math.min(h, y + radius + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius), x1 = Math.min(w, x + radius + 1);
      const mean =
        (sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]) /
        ((x1 - x0) * (y1 - y0));
      out[y * w + x] = data[y * w + x] < mean - offset ? 1 : 0;
    }
  }
  return out;
}

/**
 * Angle (radians) of the text lines / table borders. Found by trying angles and
 * keeping the one whose row histogram of ink is the most "peaky".
 */
export function estimateSkew(ink: Uint8Array, w: number, h: number, maxDeg = 8): number {
  const xs: number[] = [];
  const ys: number[] = [];
  // Ignore the margins, where desk edges and shadows can point any way.
  const left = Math.round(w * 0.12), right = w - left, top = Math.round(h * 0.1), bottom = h - top;
  let count = 0;
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) count += ink[y * w + x];
  const step = Math.max(1, Math.floor(count / 40000));
  for (let y = top, k = 0; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      if (ink[y * w + x] && k++ % step === 0) {
        xs.push(x - w / 2);
        ys.push(y - h / 2);
      }
    }
  }
  if (xs.length < 200) return 0;
  const bins = new Float64Array(h * 2);
  const score = (deg: number) => {
    const t = Math.tan((deg * Math.PI) / 180);
    bins.fill(0);
    for (let i = 0; i < xs.length; i++) bins[Math.round(ys[i] - xs[i] * t) + h]++;
    let s = 0;
    for (let i = 0; i < bins.length; i++) s += bins[i] * bins[i];
    return s;
  };
  let best = 0, bestScore = score(0);
  const search = (from: number, to: number, inc: number) => {
    for (let d = from; d <= to + 1e-9; d += inc) {
      const s = score(d);
      if (s > bestScore) [best, bestScore] = [d, s];
    }
  };
  search(-maxDeg, maxDeg, 0.5);
  search(best - 0.5, best + 0.5, 0.05);
  return (best * Math.PI) / 180;
}

/** Rotates by -angle about the centre (bilinear), filling the outside with white. */
export function deskew(img: Gray, angle: number): Gray {
  const { data, width: w, height: h } = img;
  const out = new Uint8Array(w * h).fill(255);
  const c = Math.cos(angle), s = Math.sin(angle);
  const cx = w / 2, cy = h / 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - cx, dy = y - cy;
      const sx = c * dx - s * dy + cx, sy = s * dx + c * dy + cy;
      const x0 = Math.floor(sx), y0 = Math.floor(sy);
      if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) continue;
      const fx = sx - x0, fy = sy - y0, i = y0 * w + x0;
      out[y * w + x] =
        (data[i] * (1 - fx) + data[i + 1] * fx) * (1 - fy) + (data[i + w] * (1 - fx) + data[i + w + 1] * fx) * fy + 0.5;
    }
  }
  return { data: out, width: w, height: h };
}

export function percentile(img: Gray, x: number, y: number, w: number, h: number, p: number): number {
  const hist = new Uint32Array(256);
  let n = 0;
  for (let j = Math.max(0, y); j < Math.min(img.height, y + h); j++) {
    for (let i = Math.max(0, x); i < Math.min(img.width, x + w); i++) {
      hist[img.data[j * img.width + i]]++;
      n++;
    }
  }
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= n * p) return v;
  }
  return 255;
}
