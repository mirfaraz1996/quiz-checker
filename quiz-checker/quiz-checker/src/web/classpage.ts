// Built into cloudflare/public/lib by `npm run build:web`, so the class page
// reads timetables and student lists exactly as the app does.
import { addImport, gather, namesOf, type Timetable } from '../core/timetable';
import { readPdf } from '../tt/pdf';

export { classesFor, parseRoster } from '../core/qr';

/** Reads a timetable PDF in the browser. The file is not sent anywhere. */
export async function readTimetable(data: ArrayBuffer, progress?: (done: number, total: number) => void) {
  const read = await readPdf(data, progress);
  const file = gather('timetable.pdf', read.pages);
  if (!file.lessons.length) throw new Error(read.skipped[0]?.why ?? 'No lessons were found in that PDF.');
  let n = 0;
  const timetable: Timetable = addImport(undefined, file, 'replace', () => `w${++n}`, 0);
  return { timetable, teachers: namesOf(timetable, 'teacher') };
}
