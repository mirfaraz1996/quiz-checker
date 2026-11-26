// Pulls the text and ruled lines out of a PDF and hands each page to the
// timetable reader. pdf.js is loaded only when a file is imported.
import { readPage, type Line, type ReadPage, type TextBit } from '../core/timetableParse';
import './polyfills';

export interface ReadFile {
  pages: Array<ReadPage & { page: number }>;
  skipped: Array<{ page: number; why: string }>;
}

type Matrix = [number, number, number, number, number, number];

const multiply = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];
const point = (m: Matrix, x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/* eslint-disable @typescript-eslint/no-explicit-any */
export function pageText(items: any[], base: Matrix): TextBit[] {
  return items.flatMap((item) => {
    if (typeof item.str !== 'string' || !item.str.trim()) return [];
    const [a, b, c, d, e, f] = item.transform as Matrix;
    const along = Math.hypot(a, b) || 1;
    const up = Math.hypot(c, d) || 1;
    const corners = [0, item.width].flatMap((w) =>
      [0, item.height].map((h) => point(base, e + (a / along) * w + (c / up) * h, f + (b / along) * w + (d / up) * h)),
    );
    const xs = corners.map((p) => p[0]);
    const ys = corners.map((p) => p[1]);
    return [
      {
        str: item.str as string,
        x0: Math.min(...xs),
        y0: Math.min(...ys),
        x1: Math.max(...xs),
        y1: Math.max(...ys),
        size: up * Math.hypot(base[2], base[3]),
      },
    ];
  });
}

/** Every straight horizontal or vertical stroke on the page. */
export function pageLines(fnArray: number[], argsArray: any[], OPS: Record<string, number>, base: Matrix): Line[] {
  const lines: Line[] = [];
  const stack: Matrix[] = [];
  let ctm = base;
  let path: Line[] = [];
  // The pen position outlives one operator: long pages split a path in two.
  let at = [0, 0];
  let first = [0, 0];
  const painted = [
    OPS.stroke,
    OPS.closeStroke,
    OPS.fill,
    OPS.eoFill,
    OPS.fillStroke,
    OPS.eoFillStroke,
    OPS.closeFillStroke,
    OPS.closeEOFillStroke,
  ];
  for (let i = 0; i < fnArray.length; i++) {
    const op = fnArray[i];
    const args = argsArray[i];
    if (op === OPS.save) stack.push(ctm);
    else if (op === OPS.restore) ctm = stack.pop() ?? base;
    else if (op === OPS.transform) ctm = multiply(ctm, args as Matrix);
    else if (op === OPS.paintFormXObjectBegin) {
      stack.push(ctm);
      if (args?.[0]) ctm = multiply(ctm, args[0] as Matrix);
    } else if (op === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? base;
    else if (op === OPS.constructPath) {
      const [codes, coords] = args as [number[], number[]];
      let k = 0;
      const add = (from: number[], to: number[]) => {
        const [x1, y1] = point(ctm, from[0], from[1]);
        const [x2, y2] = point(ctm, to[0], to[1]);
        if (Math.abs(x1 - x2) < 0.6 || Math.abs(y1 - y2) < 0.6) path.push({ x1, y1, x2, y2 });
      };
      for (const code of codes) {
        if (code === OPS.moveTo) {
          at = first = [coords[k++], coords[k++]];
        } else if (code === OPS.lineTo) {
          const to = [coords[k++], coords[k++]];
          add(at, to);
          at = to;
        } else if (code === OPS.rectangle) {
          const [x, y, w, h] = [coords[k++], coords[k++], coords[k++], coords[k++]];
          add([x, y], [x + w, y]);
          add([x + w, y], [x + w, y + h]);
          add([x + w, y + h], [x, y + h]);
          add([x, y + h], [x, y]);
          at = first = [x, y];
        } else if (code === OPS.curveTo) {
          k += 6;
          at = [coords[k - 2], coords[k - 1]];
        } else if (code === OPS.curveTo2 || code === OPS.curveTo3) {
          k += 4;
          at = [coords[k - 2], coords[k - 1]];
        } else if (code === OPS.closePath) {
          add(at, first);
          at = first;
        }
      }
    } else if (painted.includes(op)) {
      lines.push(...path);
      path = [];
    } else if (op === OPS.endPath) path = []; // a clipping outline, never drawn
  }
  return lines;
}

let loading: Promise<any> | null = null;

function pdfjs(): Promise<any> {
  loading ??= (async () => {
    const [lib, worker] = await Promise.all([
      import('pdfjs-dist/legacy/build/pdf.min.js'),
      import('pdfjs-dist/legacy/build/pdf.worker.min.js'),
    ]);
    // Run the parser on this thread: it needs no extra file to be served.
    (globalThis as any).pdfjsWorker = (worker as any).default ?? worker;
    return (lib as any).default ?? lib;
  })().catch((error) => {
    loading = null;
    throw error;
  });
  return loading;
}

export async function readPdf(data: ArrayBuffer, progress?: (done: number, total: number) => void): Promise<ReadFile> {
  const lib = await pdfjs();
  const task = lib.getDocument({ data: new Uint8Array(data), isEvalSupported: false, disableFontFace: true });
  let doc: any;
  try {
    doc = await task.promise;
  } catch (error: any) {
    await task.destroy().catch(() => {});
    if (error?.name === 'PasswordException') throw new Error('This PDF is locked with a password.');
    throw new Error('That file could not be opened as a PDF.');
  }
  const out: ReadFile = { pages: [], skipped: [] };
  try {
    if (doc.numPages > 400) throw new Error('This PDF has more than 400 pages. Export only the teacher timetables.');
    for (let n = 1; n <= doc.numPages; n++) {
      try {
        const page = await doc.getPage(n);
        // Upright page coordinates with the origin at the bottom left.
        const view = page.getViewport({ scale: 1 });
        const base = multiply([1, 0, 0, -1, 0, view.height], view.transform as Matrix);
        const text = await page.getTextContent();
        const ops = await page.getOperatorList();
        const result = readPage(pageText(text.items, base), pageLines(ops.fnArray, ops.argsArray, lib.OPS, base));
        if ('error' in result) out.skipped.push({ page: n, why: result.error });
        else out.pages.push({ ...result, page: n });
        page.cleanup();
      } catch {
        out.skipped.push({ page: n, why: 'This page could not be read.' });
      }
      progress?.(n, doc.numPages);
      // Let the screen redraw between pages.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  } finally {
    await task.destroy().catch(() => {});
  }
  return out;
}
