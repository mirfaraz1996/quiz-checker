// The app's side of a quiz on the class page, fed with what the real class page
// answers (run against SQLite in memory).
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
// @ts-expect-error: plain JavaScript, deployed as it is
import { createApp } from '../cloudflare/src/app.js';
import { gradebookCsv, issues, quizCsv } from '../src/core/grade';
import { fitIn, likelyClass, notSent, outOfDate, readyToSend, setupFor, signed, targetOf, webId, type PageQuiz } from '../src/core/online';
import { percent, provisional, questionStats, quizStats } from '../src/core/stats';
import type { Database, Quiz, Section, Submission } from '../src/types';

const students = [1, 2, 3, 4, 5].map((n) => ({ no: `5000000${n}`, reg: `023-23-000${n}`, name: `Sample ${n}` }));
const [s1, s2, s3, s4, s5] = students.map((s) => s.no);
const photo = (tag: string) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(tag.padEnd(200, '.'))]).toString('base64');

function data(): { db: Database; quiz: Quiz; section: Section } {
  const section: Section = {
    id: 'm',
    name: 'Software Engineering 5B',
    // The third student is known here by another number, the fourth by name only.
    roster: [
      { roll: '023-23-0001', name: 'Sample One' },
      { roll: '50000002', name: 'Sample 2' },
      { roll: '23F-3', name: 'Sample 3' },
      { roll: '', name: 'Sample 4' },
    ],
  };
  const quiz: Quiz = { id: 'q1', sectionId: 'm', title: 'Quiz 2', date: '2026-09-07', questions: 4, options: 4, marksPerQuestion: 2, partBMax: 10, key: ['A', 'B', 'C', 'D'] };
  quiz.online = { class: 'se', className: 'SE', pages: 1, sent: signed(quiz, 'se', 1), students: [], open: false, finalized: false, released: false, picks: null, deletes: null, fetched: 0 };
  return { db: { version: 1, sections: [section], quizzes: [quiz], submissions: [] }, quiz, section };
}

async function page(quiz: Quiz) {
  const sql = new DatabaseSync(':memory:');
  const handle = createApp({ query: (q: string, ...v: (string | number | null)[]) => sql.prepare(q).all(...v), passcode: () => 'a-long-passcode', now: () => Date.UTC(2026, 8, 7, 4) });
  let cookie = '';
  const call = async (method: string, path: string, body?: unknown) => {
    const r: Response = await handle(
      new Request(`https://class.example/api/${path}`, { method, headers: { 'content-type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) }),
    );
    cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    const out: any = await r.json();
    expect(r.status, `${method} ${path}: ${out.error}`).toBe(200);
    return out;
  };
  await call('POST', 'login', { passcode: 'a-long-passcode' });
  await call('PUT', 'teacher/classes', { classes: [{ id: 'se', name: 'SE', students }] });
  await call('PUT', `teacher/quizzes/${quiz.id}`, setupFor(quiz, 'se', 1));
  const get = (): Promise<PageQuiz> => call('GET', `teacher/quizzes/${quiz.id}`);
  /** A sheet on the page: `right` of the four boxes match the key, null = not read yet. */
  const sheet = async (no: string, right: number | null, partB: number | null = null) => {
    await call('PUT', `teacher/quizzes/${quiz.id}/papers/${no}/pages/1`, { data: photo(no) });
    await call('POST', `teacher/quizzes/${quiz.id}/papers/${no}`, {
      scanned: true,
      partB,
      ...(right === null ? {} : { answers: ['A', 'B', 'C', 'D'].map((l, i) => ({ letter: i < right ? l : '', check: false })), reviewed: true }),
    });
  };
  return { call, get, sheet };
}

const local = (change: Partial<Submission>): Submission => ({
  id: 'local',
  quizId: 'q1',
  name: '',
  roll: '',
  answers: [],
  partB: null,
  pages: [{ id: 'p', width: 10, height: 10 }],
  reviewed: false,
  gridMissing: false,
  createdAt: 1,
  ...change,
});

describe('fetching results', () => {
  it('puts them under the Marking class’s names and numbers', async () => {
    const { db, quiz } = data();
    const server = await page(quiz);
    await server.sheet(s1, 4, 9);
    await server.sheet(s2, 2, 5);
    await server.sheet(s3, 1, 1);
    await server.sheet(s4, 3, 2);
    await server.sheet(s5, 0, 0);
    fitIn(db, 'q1', await server.get(), 100);
    expect(db.submissions.map((s) => [s.name, s.roll])).toEqual([
      ['Sample One', '023-23-0001'],
      ['Sample 2', '50000002'],
      // Joined by name, as neither number is the one used here.
      ['Sample 3', '23F-3'],
      ['Sample 4', ''],
      ['Sample 5', '023-23-0005'],
    ]);
    // Out of 18: four boxes of 2 marks and 10 written.
    expect(db.submissions.map((s) => percent(db.quizzes[0], s))).toEqual([17, 9, 3, 8, 0].map((n) => (n / 18) * 100));
    expect(db.quizzes[0].online!.students).toHaveLength(5);
    expect(notSent(db, db.quizzes[0])).toEqual([]);
    // Fetching again changes nothing and adds nothing.
    const before = JSON.stringify(db.submissions);
    fitIn(db, 'q1', await server.get(), 200);
    expect(JSON.stringify(db.submissions)).toBe(before);
  });

  it('gives no score for a sheet that is not read, and no total for one not finished', async () => {
    const { db, quiz, section } = data();
    const server = await page(quiz);
    await server.sheet(s1, null);
    await server.sheet(s2, 4);
    fitIn(db, 'q1', await server.get(), 100);
    const [unread, unwritten] = db.submissions;
    const q = db.quizzes[0];
    expect(provisional(q, unread)).toBeNull();
    expect(percent(q, unread)).toBeNull();
    expect(provisional(q, unwritten)).toEqual({ value: 8, max: 8, partial: true });
    expect(issues(unread, db.submissions, section)).toEqual(['Waiting to be read']);
    expect(quizStats(q, db.submissions, 50).complete).toBe(0);
    // The unread sheet counts for no question.
    expect(questionStats(q, db.submissions)[0]).toMatchObject({ sheets: 1, correct: 100 });
    const rows = quizCsv(db, q).trim().split('\r\n');
    expect(rows[1].startsWith('023-23-0001,Sample One,Software Engineering 5B,Quiz 2,,,,Waiting to be read')).toBe(true);
    expect(gradebookCsv(db, section)).toContain('incomplete');
  });

  it('keeps sheets scanned here, other quizzes, and drops results removed there', async () => {
    const { db, quiz } = data();
    const server = await page(quiz);
    await server.sheet(s1, 4, 9);
    await server.sheet(s2, 2, 5);
    db.submissions.push(local({ id: 'mine', to: s3 }), local({ id: 'other', quizId: 'q9' }));
    fitIn(db, 'q1', await server.get(), 100);
    await server.call('DELETE', `teacher/quizzes/q1/papers/${s2}`);
    fitIn(db, 'q1', await server.get(), 200);
    expect(db.submissions.map((s) => s.id).sort()).toEqual(['mine', 'other', webId('q1', s1)].sort());
    expect(notSent(db, db.quizzes[0]).map((s) => s.no)).toEqual([s2, s4, s5]);
  });

  it('lets saved pictures stay only on the three kept sheets', async () => {
    const { db, quiz } = data();
    const server = await page(quiz);
    for (const [i, no] of [s1, s2, s3, s4].entries()) await server.sheet(no, 4 - i, 5);
    await server.call('POST', 'teacher/quizzes/q1/finalize', {});
    const first = await server.get();
    fitIn(db, 'q1', first, 100);
    const kept = [first.picks!.best!, first.picks!.average!, first.picks!.worst!];
    expect(db.quizzes[0].online).toMatchObject({ finalized: true, picks: first.picks });
    for (const s of db.submissions) if (kept.includes(s.web!.no)) s.pages = [{ id: `saved-${s.web!.no}`, width: 1, height: 1 }];
    expect(fitIn(db, 'q1', await server.get(), 200)).toEqual([]);
    expect(db.submissions.filter((s) => s.pages.length)).toHaveLength(3);
    const spare = [s1, s2, s3, s4].find((no) => !kept.includes(no))!;
    await server.call('POST', 'teacher/quizzes/q1/finalize', { picks: { ...first.picks, worst: spare } });
    expect(fitIn(db, 'q1', await server.get(), 300).map((p) => p.id)).toEqual([`saved-${kept[2]}`]);
    expect(db.submissions.filter((s) => s.pages.length)).toHaveLength(2);
    // A sheet scanned again loses the saved picture of the old one.
    await server.sheet(kept[0], 4, 10);
    const changed = await server.get();
    changed.students.find((s) => s.no === kept[0])!.paper!.at += 1;
    expect(fitIn(db, 'q1', changed, 400).map((p) => p.id)).toEqual([`saved-${kept[0]}`]);
  });
});

describe('sheets scanned on the phone', () => {
  const quizWith = () => {
    const d = data();
    d.quiz.online!.students = students;
    return d;
  };

  it('goes to the student chosen, or the one its number or name points at', () => {
    const { quiz, section } = quizWith();
    const to = (change: Partial<Submission>) => targetOf(quiz, section, local(change))?.no;
    expect(to({ to: s4, roll: '023-23-0001' })).toBe(s4);
    expect(to({ roll: '023-23-0002' })).toBe(s2);
    expect(to({ roll: '50000005' })).toBe(s5);
    // Marking's own number for the third student.
    expect(to({ roll: '23F-3' })).toBe(s3);
    expect(to({ name: 'sample 4' })).toBe(s4);
    expect(to({ roll: '999', name: 'Sample 4' })).toBeUndefined();
    expect(to({})).toBeUndefined();
    expect(to({ to: 'gone' })).toBeUndefined();
  });

  it('is sent without another look only when nothing could be overwritten', () => {
    const { db, quiz } = quizWith();
    db.submissions.push(
      local({ id: 'fine', to: s1 }),
      // The class page has this student's own sheet.
      local({ id: 'over', to: s2 }),
      local({ id: 'theirs', roll: '023-23-0002', web: { no: s2, how: 'student', at: 1, needs: [], photos: [1] } }),
      // Two for one student.
      local({ id: 'twice', to: s3 }),
      local({ id: 'again', roll: '23F-3' }),
      local({ id: 'nobody' }),
      local({ id: 'bare', to: s5, pages: [] }),
    );
    expect(readyToSend(db, quiz).map((s) => s.id)).toEqual(['fine']);
  });

  it('takes its student off the list of those still to send', () => {
    const { db, quiz } = quizWith();
    db.submissions.push(local({ to: s2 }));
    expect(notSent(db, quiz).map((s) => s.no)).toEqual([s1, s3, s4, s5]);
  });
});

describe('sending the quiz', () => {
  it('knows when it was changed here since', () => {
    const { quiz } = data();
    expect(outOfDate(quiz)).toBe(false);
    quiz.key = ['A', 'B', 'C', 'AD'];
    expect(outOfDate(quiz)).toBe(true);
    quiz.online!.sent = signed(quiz, 'se', 1);
    expect(outOfDate(quiz)).toBe(false);
  });

  it('suggests a class only when it is clear', () => {
    const { section } = data();
    const classes = [
      { id: 'a', name: 'XYZ100 Software Engineering', detail: 'SE 5A' },
      { id: 'b', name: 'XYZ100 Software Engineering', detail: 'SE 5B' },
      { id: 'c', name: 'XYZ200 Data Structures', detail: 'CS 3B' },
    ];
    expect(likelyClass(section, classes)).toBe('b');
    expect(likelyClass({ ...section, name: 'Software Engineering' }, classes)).toBe('');
    expect(likelyClass({ ...section, pageClass: 'c' }, classes)).toBe('c');
    expect(likelyClass({ ...section, course: 'XYZ|E1' }, [{ ...classes[0], course: 'XYZ|E1' }, classes[1]])).toBe('a');
    expect(likelyClass({ ...section, name: 'Evening group' }, classes)).toBe('');
  });
});
