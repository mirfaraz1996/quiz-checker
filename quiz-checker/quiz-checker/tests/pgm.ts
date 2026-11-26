import type { Gray } from '../src/core/image';
/** Minimal reader for binary PGM (P5) test images. */
export function pgm(buf: Uint8Array): Gray {
  let at = 0;
  const token = () => {
    while (buf[at] <= 32) at++;
    let s = '';
    while (buf[at] > 32) s += String.fromCharCode(buf[at++]);
    return s;
  };
  token();
  const width = Number(token()), height = Number(token());
  token();
  return { data: buf.slice(at + 1, at + 1 + width * height), width, height };
}
