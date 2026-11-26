/** Runs the small letter-recognition network (trained by training/train.py). */
import weights from './model.json';

interface Layer {
  type: 'conv' | 'dense';
  shape: number[];
  w: Float32Array;
  b: Float32Array;
}

function decode(b64: string): Float32Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}

export const CLASSES: string[] = weights.classes;
let layers: Layer[] | null = null;

/** Probability for each entry of CLASSES, for a 28x28 glyph. */
export function predict(glyph: Float32Array): number[] {
  layers ??= weights.layers.map((l) => ({
    type: l.type as Layer['type'],
    shape: l.shape,
    w: decode(l.w),
    b: decode(l.b),
  }));
  let x = glyph;
  let size = 28;
  let channels = 1;
  for (let n = 0; n < layers.length; n++) {
    const { type, shape, w, b } = layers[n];
    if (type === 'conv') {
      const outC = shape[3];
      const conv = new Float32Array(size * size * outC);
      for (let y = 0; y < size; y++)
        for (let xx = 0; xx < size; xx++) {
          const o = (y * size + xx) * outC;
          for (let ky = 0; ky < 3; ky++) {
            const sy = y + ky - 1;
            if (sy < 0 || sy >= size) continue;
            for (let kx = 0; kx < 3; kx++) {
              const sx = xx + kx - 1;
              if (sx < 0 || sx >= size) continue;
              const i = (sy * size + sx) * channels;
              const k = (ky * 3 + kx) * channels * outC;
              for (let c = 0; c < channels; c++) {
                const v = x[i + c];
                if (v === 0) continue;
                for (let d = 0; d < outC; d++) conv[o + d] += v * w[k + c * outC + d];
              }
            }
          }
          for (let d = 0; d < outC; d++) conv[o + d] = Math.max(0, conv[o + d] + b[d]);
        }
      // 2x2 max pooling
      const half = size >> 1;
      const pooled = new Float32Array(half * half * outC);
      for (let y = 0; y < half; y++)
        for (let xx = 0; xx < half; xx++)
          for (let d = 0; d < outC; d++) {
            const i = (2 * y * size + 2 * xx) * outC + d;
            pooled[(y * half + xx) * outC + d] = Math.max(
              conv[i], conv[i + outC], conv[i + size * outC], conv[i + size * outC + outC],
            );
          }
      x = pooled;
      size = half;
      channels = outC;
    } else {
      const [inN, outN] = shape;
      const out = new Float32Array(outN);
      for (let i = 0; i < inN; i++) {
        const v = x[i];
        if (v === 0) continue;
        for (let o = 0; o < outN; o++) out[o] += v * w[i * outN + o];
      }
      const last = n === layers.length - 1;
      for (let o = 0; o < outN; o++) out[o] = last ? out[o] + b[o] : Math.max(0, out[o] + b[o]);
      x = out;
    }
  }
  const max = Math.max(...x);
  const exp = Array.from(x, (v) => Math.exp(v - max));
  const sum = exp.reduce((a, c) => a + c, 0);
  return exp.map((v) => v / sum);
}
