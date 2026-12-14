import { describe, expect, test } from 'vitest';
import { photoPdf } from '../src/core/photoPdf';
import { samplesOf } from '../src/core/samples';
import type { Database, Quiz, Submission } from '../src/types';

const quiz: Quiz = { id: 'q', sectionId: 's', title: 'Quiz 4', date: '2026-12-01', questions: 4, options: 4, marksPerQuestion: 1, partBMax: 0, key: ['A', 'A', 'A', 'A'] };
const sheet = (id: string, right: number, pictures = 1): Submission => ({
  id, quizId: 'q', roll: id, name: `Student ${id}`, partB: null, reviewed: false, gridMissing: false, createdAt: 0,
  pages: Array.from({ length: pictures }, (_, i) => ({ id: `${id}-${i}`, width: 10, height: 10 })),
  answers: Array.from({ length: 4 }, (_, i) => ({ letter: i < right ? 'A' : 'B', check: false })),
});
const dbWith = (subs: Submission[], q: Quiz = quiz): Database =>
  ({ version: 1, sections: [{ id: 's', name: 'C', roster: [] }], quizzes: [q], submissions: subs }) as Database;
const ids = (db: Database, q = quiz) => samplesOf(db, q).map((x) => `${x.kind}:${x.sub.id}`);

describe('the best, average and worst sheets', () => {
  test('are the highest, the closest to the mean, and the lowest', () => {
    // 4, 3, 3, 2, 0 right: the mean is 2.4 of 4.
    const db = dbWith([sheet('a', 4), sheet('b', 3), sheet('c', 3), sheet('d', 2), sheet('e', 0)]);
    expect(ids(db)).toEqual(['best:a', 'average:d', 'worst:e']);
  });
  test('are chosen only from sheets that have pictures, though the mean counts everyone', () => {
    const db = dbWith([sheet('a', 4), sheet('b', 4, 0), sheet('c', 0)]);
    // b has no picture, so a and c are all there is to choose from, and each is shown once.
    expect(ids(db)).toEqual(['best:a', 'worst:c']);
  });
  test('are fewer when the quiz has fewer sheets, and none without marks', () => {
    expect(ids(dbWith([sheet('a', 2)]))).toEqual(['best:a']);
    const blank = { ...quiz, key: ['', '', '', ''] };
    expect(ids(dbWith([sheet('a', 2)], blank), blank)).toEqual([]);
    expect(ids(dbWith([]))).toEqual([]);
  });
  test('follow the weighted marks the same way', () => {
    const five = { ...quiz, weight: 5 };
    const db = dbWith([sheet('a', 4), sheet('b', 1), sheet('c', 3)], five);
    expect(ids(db, five)).toEqual(['best:a', 'average:c', 'worst:b']);
  });
});

describe('a PDF of photos', () => {
  test('has a page for each photo and a table that points at them', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const text = Buffer.from(photoPdf([1, 2, 3].map((n) => ({ title: `Best sheet: S${n}`, detail: 'Quiz 4, C (ok)', jpeg, width: 100, height: 200 })))).toString('latin1');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Count 3');
    expect(text).toContain('Quiz 4, C \\(ok\\)');
    const start = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(start, start + 4)).toBe('xref');
  });
});
