// Reads students' photos in this browser, one at a time and out of the way, with
// the same reader as the app. The marks are worked out by the class page.

import { api } from './ui.js';

let worker = null;
let asked = 0;
const waiting = new Map();

function reader() {
  if (worker) return worker;
  worker = new Worker('lib/read-worker.js');
  worker.onmessage = ({ data }) => {
    const done = waiting.get(data.id);
    waiting.delete(data.id);
    if (done) data.error ? done.reject(new Error(data.error)) : done.resolve(data);
  };
  worker.onerror = () => {
    for (const done of waiting.values()) done.reject(new Error('This browser could not run the sheet reader.'));
    waiting.clear();
    worker.terminate();
    worker = null;
  };
  return worker;
}

export const photoAddress = (quiz, no, page) => `/api/teacher/quizzes/${quiz}/papers/${encodeURIComponent(no)}/pages/${page}`;

/** A photo as the grey picture the reader works on. */
async function grey(address) {
  const response = await fetch(address, { credentials: 'same-origin' });
  if (!response.ok) throw Object.assign(new Error('That photo could not be fetched.'), { status: response.status });
  const url = URL.createObjectURL(await response.blob());
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const data = new Uint8Array(canvas.width * canvas.height);
    for (let i = 0; i < data.length; i++) data[i] = (pixels[i * 4] * 77 + pixels[i * 4 + 1] * 150 + pixels[i * 4 + 2] * 29) >> 8;
    return { data, width: canvas.width, height: canvas.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Reads page 1 of one sheet. `answers` is null if the table was not found.
 * @param page also give back the page as read, for showing each box
 */
export async function readSheetPhoto(quiz, setup, no, page = false) {
  const image = await grey(photoAddress(quiz, no, 1));
  const id = ++asked;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    reader().postMessage({ id, data: image.data.buffer, width: image.width, height: image.height, questions: setup.questions, options: setup.options, page }, [image.data.buffer]);
  });
}

const queue = [];
const queued = new Set();
const listeners = new Set();
let running = false;
export let trouble = '';

/** Calls `fn` after each sheet is read; returns how to stop. */
export function onRead(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

async function run() {
  if (running) return;
  running = true;
  while (queue.length) {
    const job = queue.shift();
    try {
      const { answers } = await readSheetPhoto(job.quiz, job.setup, job.no);
      await api('POST', `teacher/quizzes/${job.quiz}/papers/${encodeURIComponent(job.no)}`, {
        read: true,
        at: job.at,
        // A sheet with no table found is left blank, for the teacher to fill in.
        answers: answers ?? Array.from({ length: job.setup.questions }, () => ({ letter: '', check: true })),
        gridMissing: !answers,
      });
      trouble = '';
    } catch (e) {
      // Tried again the next time the quiz is looked at.
      queued.delete(job.key);
      trouble = e.message;
    }
    listeners.forEach((fn) => fn());
  }
  running = false;
}

/** Puts every sheet of a quiz that has not been read in line. */
export function readNew(quiz) {
  for (const s of quiz.students) {
    const p = s.paper;
    if (!p || p.answers || !p.photos.includes(1)) continue;
    const key = `${quiz.id}|${s.no}|${p.at}`;
    if (queued.has(key)) continue;
    queued.add(key);
    queue.push({ key, quiz: quiz.id, setup: quiz.setup, no: s.no, at: p.at });
  }
  run();
}
