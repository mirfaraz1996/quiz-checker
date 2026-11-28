// Runs in the teacher's browser, off to one side: reads the answers on a
// student's photo, with the same reader as the app.
import { readPhoto } from '../core/photoread';

interface Request {
  id: number;
  data: ArrayBuffer;
  width: number;
  height: number;
  questions: number;
  options: number;
  /** Whether to send back the page as it was read, for showing single boxes. */
  page?: boolean;
}

const scope = self as unknown as {
  onmessage: (e: MessageEvent<Request>) => void;
  postMessage: (message: unknown, transfer?: ArrayBuffer[]) => void;
};

scope.onmessage = ({ data: m }) => {
  try {
    const image = { data: new Uint8Array(m.data), width: m.width, height: m.height };
    const sheet = readPhoto(image, m.questions, m.options);
    const answers = sheet?.answers.map(({ letter, check, box }) => ({ letter, check, box })) ?? null;
    const page = m.page && sheet ? { data: sheet.page.data.slice().buffer, width: sheet.page.width, height: sheet.page.height } : null;
    scope.postMessage({ id: m.id, answers, page }, page ? [page.data] : []);
  } catch (e) {
    scope.postMessage({ id: m.id, error: String(e) });
  }
};
