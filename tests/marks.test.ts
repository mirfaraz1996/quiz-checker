import { describe, expect, test } from 'vitest';
import { gradebookCsv, issues, mcqScore, quizCsv, totalMax, totalScore } from '../src/core/grade';
import { percent, provisional } from '../src/core/stats';
import {
  cleanName, cleanRoll, findHeader, matchStudent, parseRoster, textInside, type OcrLine,
} from '../src/core/names';
import type { Database, Quiz, Submission } from '../src/types';

const quiz: Quiz = {
  id: 'q', sectionId: 's', title: 'Quiz 2', date: '2026-11-26', questions: 4, options: 4,
  marksPerQuestion: 1, partBMax: 15, key: ['C', 'A', 'BD', 'D'],
};
const sub = (id: string, roll: string, name: string, letters: string[], partB: number | null): Submission => ({
  id, quizId: 'q', roll, name, partB, pages: [], reviewed: false, gridMissing: false, createdAt: 0,
  answers: letters.map((letter) => ({ letter, check: false })),
});
const db: Database = {
  version: 1,
  sections: [{ id: 's', name: 'C', roster: [{ roll: '22F-3101', name: 'Ayesha Khan' }, { roll: '22F-3102', name: 'Bilal Ahmed' }] }],
  quizzes: [quiz],
  submissions: [sub('1', '22F-3101', 'Ayesha Khan', ['C', 'A', 'D', ''], 10)],
};

describe('marks', () => {
  test('scores boxes, accepts either letter when two are keyed, ignores blanks', () => {
    expect(mcqScore(quiz, db.submissions[0].answers)).toBe(3);
    expect(totalScore(quiz, db.submissions[0])).toBe(13);
  });
  test('a quiz that counts for fewer marks scales the total, not the boxes', () => {
    const twenty: Quiz = { ...quiz, questions: 20, partBMax: 0, key: Array(20).fill('A') };
    const s = sub('w', '22F-3101', 'Ayesha Khan', [...Array(13).fill('A'), ...Array(7).fill('B')], null);
    expect(totalScore(twenty, s)).toBe(13);
    const five = { ...twenty, weight: 5 };
    expect(totalMax(five)).toBe(5);
    expect(totalScore(five, s)).toBe(3.25);
    expect(mcqScore(five, s.answers)).toBe(13);
    expect(percent(five, s)).toBe(65);
    // With a written part, the weight covers the written marks too.
    const mixed = { ...quiz, weight: 5 };
    expect(totalScore(mixed, db.submissions[0])).toBe(3.42);
    expect(provisional({ ...mixed }, sub('p', 'x', 'y', ['C', 'A', 'BD', 'D'], null))).toMatchObject({ value: 1.05, max: 1.05, partial: true });
    expect(gradebookCsv({ ...db, quizzes: [five] }, db.sections[0])).toContain('Quiz 2 /5');
  });
  test('csv has the marks', () => {
    expect(quizCsv(db, quiz).split('\r\n')[1]).toBe('22F-3101,Ayesha Khan,C,Quiz 2,3,10,13,,C,A,D,');
  });
  test('csv leaves the total empty until the written part is marked', () => {
    const d = { ...db, submissions: [sub('2', '22F-3102', '=cmd', ['C', 'A', 'B', 'D'], null)] };
    const row = quizCsv(d, quiz).split('\r\n')[1];
    expect(row).toContain("'=cmd");
    expect(row).toContain(',4,,,');
  });
  test('gradebook lists every student', () => {
    const lines = gradebookCsv(db, db.sections[0]).trim().split('\r\n');
    expect(lines).toEqual(['Roll No,Name,Quiz 2 /19', '22F-3101,Ayesha Khan,13', '22F-3102,Bilal Ahmed,']);
  });
  test('flags duplicate roll numbers even after review', () => {
    const a = { ...sub('a', '1', 'x', [], 0), reviewed: true }, b = sub('b', '1', 'y', [], 0);
    expect(issues(a, [a, b], db.sections[0])).toEqual(['Same roll number as another sheet']);
  });
});

// Word boxes as OCR would report them for the name line (fractions of the page).
const word = (text: string, x: number, y: number, w: number) => ({ text, x, y, w, h: 0.012 });
const line = (...words: ReturnType<typeof word>[]): OcrLine => ({ ...words[0], text: words.map((w) => w.text).join(' '), words });
const page: OcrLine[] = [
  line(word('Software', 0.09, 0.07, 0.1), word('Section', 0.4, 0.07, 0.09), word('C', 0.5, 0.07, 0.02)),
  line(word('Name:', 0.091, 0.106, 0.047), word('Ayesha', 0.17, 0.103, 0.09), word('Khan', 0.27, 0.103, 0.06)),
  line(word('Roll', 0.44, 0.106, 0.028), word('No:', 0.473, 0.106, 0.027), word('22F-3101', 0.51, 0.104, 0.08)),
  line(word('Section:', 0.61, 0.106, 0.06), word('C', 0.69, 0.105, 0.02)),
  line(word('Part', 0.091, 0.124, 0.03), word('A', 0.125, 0.124, 0.01)),
];

describe('name line', () => {
  test('finds the name and roll number fields', () => {
    const f = findHeader(page)!;
    expect(cleanName(textInside(page, f.name))).toBe('Ayesha Khan');
    expect(cleanRoll(textInside(page, f.roll!))).toBe('22F-3101');
  });
  test('ignores "Name it" in the questions on the back page', () => {
    expect(findHeader([line(word('B1', 0.09, 0.1, 0.02), word('Name', 0.12, 0.1, 0.04), word('it', 0.17, 0.1, 0.02))])).toBeNull();
  });
  test('cleans OCR noise', () => {
    expect(cleanName('Name: __ Regina Rollins ___ Roll No')).toBe('Regina Rollins');
    expect(cleanRoll('No: 22f - 3101 _')).toBe('22F-3101');
    expect(cleanRoll('____')).toBe('');
  });
});

describe('class list', () => {
  const roster = parseRoster('Roll No, Name\n22F-3101, Ayesha Khan\n22F-3102\tBilal Ahmed\n3, 22F-3103, Hamza Ali\n22F-3104 Hamna Ali');
  test('parses pasted lines', () => {
    expect(roster).toEqual([
      { roll: '22F-3101', name: 'Ayesha Khan' }, { roll: '22F-3102', name: 'Bilal Ahmed' },
      { roll: '22F-3103', name: 'Hamza Ali' }, { roll: '22F-3104', name: 'Hamna Ali' },
    ]);
  });
  test('corrects small reading mistakes', () => {
    expect(matchStudent({ name: 'Ayesho Khon', roll: '' }, roster)?.roll).toBe('22F-3101');
    expect(matchStudent({ name: 'Bila', roll: '22F-31O2' }, roster)?.name).toBe('Bilal Ahmed');
    expect(matchStudent({ name: '', roll: '22F-3103' }, roster)?.name).toBe('Hamza Ali');
  });
  test('refuses to guess between similar students or when name and roll disagree', () => {
    expect(matchStudent({ name: 'Ham a Ali', roll: '' }, roster)).toBeNull();
    expect(matchStudent({ name: 'Bilal Ahmed', roll: '22F-3101' }, roster)).toBeNull();
    expect(matchStudent({ name: 'Zainab', roll: '' }, roster)).toBeNull();
  });
});
