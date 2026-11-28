// Runs on a student's phone, off to one side: can the answer table be seen in
// this photo? It says nothing about the answers, and never sees the key.
import { findPhotoGrid } from '../core/flatten';

const scope = self as unknown as {
  onmessage: (e: MessageEvent<{ data: ArrayBuffer; width: number; height: number; questions: number }>) => void;
  postMessage: (message: { ok: boolean }) => void;
};

scope.onmessage = ({ data: m }) => {
  const image = { data: new Uint8Array(m.data), width: m.width, height: m.height };
  scope.postMessage({ ok: !!findPhotoGrid(image, m.questions) });
};
