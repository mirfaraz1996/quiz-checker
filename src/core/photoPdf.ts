/**
 * Writes a PDF with one photo to a page, each under two lines of words: enough
 * for a course folder, with nothing to install.
 */
export interface PdfPage {
  title: string;
  detail: string;
  jpeg: Uint8Array;
  width: number;
  height: number;
}

const A4 = [595, 842];
const EDGE = 36;

/** Text in the PDF's own Latin lettering; anything else becomes a question mark. */
const words = (text: string) =>
  Array.from(text.normalize('NFC'))
    .map((c) => (c.charCodeAt(0) < 256 && c >= ' ' ? c : '?'))
    .join('')
    .replace(/[\\()]/g, '\\$&');

export function photoPdf(pages: PdfPage[]): Uint8Array {
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const put = (part: string | Uint8Array) => {
    const bytes = typeof part === 'string' ? Uint8Array.from(part, (c) => c.charCodeAt(0)) : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (n: number, ...parts: (string | Uint8Array)[]) => {
    offsets[n] = length;
    put(`${n} 0 obj\n`);
    parts.forEach(put);
    put('\nendobj\n');
  };
  put('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  // 1 the list of contents, 2 the pages, 3 and 4 the letters; then three objects a page.
  const first = 5;
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${first + i * 3} 0 R`).join(' ')}] >>`);
  object(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  object(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  pages.forEach((page, i) => {
    const n = first + i * 3;
    const [w, h] = A4;
    const room = [w - EDGE * 2, h - EDGE * 2 - 44];
    const scale = Math.min(room[0] / page.width, room[1] / page.height);
    const size = [page.width * scale, page.height * scale];
    const draw =
      `BT /B 14 Tf ${EDGE} ${h - EDGE - 12} Td (${words(page.title)}) Tj ET\n` +
      `BT /R 10.5 Tf ${EDGE} ${h - EDGE - 29} Td (${words(page.detail)}) Tj ET\n` +
      `q ${size[0].toFixed(2)} 0 0 ${size[1].toFixed(2)} ${((w - size[0]) / 2).toFixed(2)} ${(h - EDGE - 44 - size[1]).toFixed(2)} cm /P Do Q`;
    object(
      n,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${n + 1} 0 R /Resources << /Font << /B 3 0 R /R 4 0 R >> /XObject << /P ${n + 2} 0 R >> >> >>`,
    );
    object(n + 1, `<< /Length ${draw.length} >>\nstream\n`, draw, '\nendstream');
    object(
      n + 2,
      `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`,
      page.jpeg,
      '\nendstream',
    );
  });
  const table = length;
  put(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (let n = 1; n < offsets.length; n++) put(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
  put(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`);
  const out = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}
