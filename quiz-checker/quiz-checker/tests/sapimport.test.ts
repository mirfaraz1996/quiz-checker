// Classes from SAP: fitting them to the teacher's own, keeping them, and sending
// them to a class page the phone was connected to by scanning.
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error: plain JavaScript, deployed as it is
import { createApp, PAIR_LIFE } from '../cloudflare/src/app.js';
import { classesFor, readPairCode } from '../src/core/qr';
import { addToSections, matchClasses, sectionOf, sectionsOf, type OwnClass, type SapList } from '../src/core/sapimport';
import type { Database, Section } from '../src/types';

const phone = vi.hoisted(() => ({ db: {} as any, ids: 0 }));
vi.mock('../src/store', () => ({
  get db() {
    return phone.db as Database;
  },
  newId: () => `new${++phone.ids}`,
  update: (change: (db: Database) => void) => (change(phone.db), Promise.resolve()),
}));

const { claimPair, askPair, classPage } = await import('../src/qr/api');
const { keepList, pendingLists, saveImport, sendPending, setServer } = await import('../src/qr/actions');

const sap = (title: string, code: string) => ({ key: `${code}|${title}`, title, code });
const list = (title: string, code: string, from: number, count: number): SapList => ({
  ...sap(title, code),
  students: Array.from({ length: count }, (_, i) => ({
    no: String(50000000 + from + i),
    reg: `023-23-${String(from + i).padStart(4, '0')}`,
    name: `Sample ${from + i}`,
  })),
});

/** The classes a timetable gives, as the app and the class page name them. */
function timetable(...lessons: [string, ...string[]][]): OwnClass[] {
  return classesFor(
    {
      title: '',
      sources: [],
      periods: [],
      teachers: ['T'],
      remind: { on: false, lead: 10 },
      lessons: lessons.map(([subject, ...groups], i) => ({ id: `l${i}`, teacher: 'T', day: i % 5, start: 540, end: 595, subject, room: '', groups })),
    },
    { kind: 'teacher', name: 'T' },
  );
}
const group = (section: string, semester = '3rd', programme = 'Testing') => `F-25 BS ${programme} - Section ${section} (${semester} Semester)`;
const fits = (lists: ReturnType<typeof sap>[], own: OwnClass[]) => matchClasses(lists, own).map((c) => c && `${c.name}; ${c.detail}`);

describe('sections', () => {
  it('reads the section from the names SAP uses', () => {
    expect(sectionOf('Software Engineering SEC A')).toBe('A');
    expect(sectionOf('Software Engineering Section B2')).toBe('B2');
    expect(sectionOf('Programming Fundamentals-D')).toBe('D');
    expect(sectionOf('Programming Fundamentals Lab-D')).toBe('D');
    expect(sectionOf('Software Engineering')).toBe('');
    expect(sectionOf('Human-Computer Interaction')).toBe('');
    expect(sectionOf('Seminar')).toBe('');
  });
  it('reads the sections of a timetabled or typed class', () => {
    expect(sectionsOf({ name: 'X', detail: 'BS Testing 3A, BS Testing 3B' })).toEqual(['A', 'B']);
    expect(sectionsOf({ name: 'X', detail: 'Section C' })).toEqual(['C']);
    expect(sectionsOf({ name: 'X', detail: 'BS Testing 5, MS CS' })).toEqual([]);
  });
});

describe('fitting SAP’s classes to the teacher’s', () => {
  const own = timetable(
    ['ABC206 Software Engineering (3+0)', group('A', '5th')],
    ['ABC206 Software Engineering (3+0)', group('B', '5th')],
    ['ABC101 Programming Fundamentals (3+1)', group('D', '1st')],
    ['ABC101 Programming Fundamentals Lab', group('D', '1st')],
    ['ABC900 Seminar (1+0)', group('A', '7th')],
  );
  const lists = [
    sap('Software Engineering SEC A', 'ABC206'),
    sap('Software Engineering SEC B', 'ABC206'),
    sap('Software Engineering SEC C', 'ABC206'),
    sap('Programming Fundamentals-D', 'ABC101'),
    sap('Programming Fundamentals Lab-D', 'ABC101P'),
  ];
  it('goes by course, section and lab', () => {
    expect(fits(lists, own)).toEqual([
      'ABC206 Software Engineering; BS Testing 5A',
      'ABC206 Software Engineering; BS Testing 5B',
      undefined,
      'ABC101 Programming Fundamentals; BS Testing 1D',
      'ABC101 Programming Fundamentals Lab; BS Testing 1D',
    ]);
  });
  it('leaves it to the teacher when two classes would do', () => {
    const two = timetable(
      ['ABC206 Software Engineering', group('A', '5th')],
      ['ABC206 Software Engineering', group('A', '5th', 'Gaming')],
    );
    expect(fits([lists[0]], two)).toEqual([undefined]);
  });
  it('leaves it when two SAP classes would take one class', () => {
    const both = timetable(['ABC206 Software Engineering', group('A'), group('B')]);
    expect(fits(lists.slice(0, 2), both)).toEqual([undefined, undefined]);
  });
  it('takes the only class of a course when neither names a section', () => {
    const one = [{ id: 'x', name: 'ABC206 Software Engineering', detail: '' }];
    expect(matchClasses([sap('Software Engineering', 'ABC206')], one)[0]?.id).toBe('x');
    expect(matchClasses(lists.slice(0, 2), one)).toEqual([undefined, undefined]);
  });
  it('does not mix two courses, or a course with its lab', () => {
    const one = [{ id: 'x', name: 'ABC207 Software Engineering', detail: 'Section A' }];
    expect(matchClasses([lists[0]], one)).toEqual([undefined]);
    expect(matchClasses([lists[4]], [own.find((c) => c.name === 'ABC101 Programming Fundamentals')!])).toEqual([undefined]);
  });
  it('goes by the words when a typed class has no course code', () => {
    const typed = [{ id: 'x', name: 'Software Engineering', detail: 'Section B' }];
    expect(matchClasses(lists.slice(0, 2), typed).map((c) => c?.id)).toEqual([undefined, 'x']);
  });
  it('remembers the class used before, whatever it is called', () => {
    const linked = [...own, { id: 'm', name: 'Evening group', detail: '', course: lists[0].key }];
    expect(matchClasses(lists, linked)[0]?.id).toBe('m');
  });
});

describe('Marking’s classes', () => {
  let n = 0;
  const id = () => `s${++n}`;
  it('makes a class for each list, knowing students by registration number', () => {
    const sections: Section[] = [];
    expect(addToSections(sections, [list('Software Engineering SEC A', 'ABC206', 1, 2)], id)).toEqual({ added: 1, updated: 0 });
    expect(sections[0]).toMatchObject({ name: 'Software Engineering SEC A', course: 'ABC206|Software Engineering SEC A' });
    expect(sections[0].roster[0]).toEqual({ roll: '023-23-0001', name: 'Sample 1' });
  });
  it('adds newcomers to a class it knows, and removes nobody', () => {
    const sections: Section[] = [
      {
        id: 'mine',
        name: 'software engineering  sec a',
        roster: [
          { roll: '023 23 0001', name: 'Typed One' },
          { roll: '', name: 'Sample 2' },
          { roll: '77', name: 'Added By Hand' },
        ],
      },
    ];
    const lists = [list('Software Engineering SEC A', 'ABC206', 1, 3)];
    expect(addToSections(sections, lists, id)).toEqual({ added: 0, updated: 1 });
    expect(sections[0].roster).toEqual([
      { roll: '023 23 0001', name: 'Sample 1' },
      { roll: '023-23-0002', name: 'Sample 2' },
      { roll: '77', name: 'Added By Hand' },
      { roll: '023-23-0003', name: 'Sample 3' },
    ]);
    addToSections(sections, lists, id);
    expect(sections[0].roster).toHaveLength(4);
  });
  it('keeps theory and lab apart, though the students are the same', () => {
    const sections: Section[] = [];
    addToSections(sections, [list('Programming-D', 'ABC101', 1, 3), list('Programming Lab-D', 'ABC101P', 1, 3)], id);
    expect(sections).toHaveLength(2);
  });
});

// ---------- the class page ----------

const PASS = 'a-long-passcode';
const URL_ = 'https://class.example';
let handle: (r: Request) => Promise<Response>;
let clock = 0;
let online = true;

async function web(method: string, path: string, body?: unknown, cookie = '') {
  const response = await handle(
    new Request(`${URL_}/api/${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  return { status: response.status, data: (await response.json()) as any, headers: response.headers };
}

let cookie = '';
const computer = (method: string, path: string, body?: unknown) => web(method, `teacher/${path}`, body, cookie);

beforeEach(async () => {
  const db = new DatabaseSync(':memory:');
  clock = Date.parse('2026-11-28T09:00:00Z');
  handle = createApp({
    query: (sql: string, ...values: (string | number | null)[]) => db.prepare(sql).all(...values),
    passcode: () => PASS,
    now: () => clock,
  });
  online = true;
  vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
    online ? handle(new Request(url, { ...init, signal: null })) : Promise.reject(new TypeError('offline')),
  );
  phone.db = { version: 1, sections: [], quizzes: [], submissions: [] };
  const login = await web('POST', 'login', { passcode: PASS });
  cookie = login.headers.get('set-cookie')!.split(';')[0];
});

const show = async () => {
  const { data } = await computer('POST', 'pair', {});
  return { id: data.id as string, ...readPairCode(data.text)! };
};

describe('connecting a phone by scanning', () => {
  it('shows a code with the page’s address and no passcode', async () => {
    const { data } = await computer('POST', 'pair', {});
    expect(data.text).not.toContain(PASS);
    expect(readPairCode(data.text)).toMatchObject({ url: URL_ });
    expect(readPairCode('QCA1:{}')).toBeNull();
    expect(readPairCode('PUP1:{"u":"x"}')).toBeNull();
  });
  it('needs the teacher to be signed in to show one', async () => {
    expect((await web('POST', 'teacher/pair', {})).status).toBe(401);
  });
  it('lets the phone in only after the computer allows its number', async () => {
    const code = await show();
    expect((await computer('GET', `pair/${code.id}`)).data).toEqual({ state: 'waiting' });
    const { claim, number } = await claimPair(code.url, code.code);
    expect(number).toMatch(/^\d\d$/);
    expect((await computer('GET', `pair/${code.id}`)).data).toEqual({ state: 'asking', number });
    expect(await askPair(code.url, code.code, claim)).toEqual({ waiting: true });
    // An answer about another phone's number changes nothing.
    expect((await computer('POST', `pair/${code.id}`, { allow: true, number: 'no' })).data.state).toBe('asking');
    expect((await computer('POST', `pair/${code.id}`, { allow: true, number })).data.state).toBe('allowed');
    const { token } = await askPair(code.url, code.code, claim);
    expect(token).toMatch(/^app\./);
    expect((await computer('GET', `pair/${code.id}`)).data).toEqual({ state: 'connected' });
    expect((await classPage({ url: URL_, token: token! }).state()).classes).toEqual([]);
    // The token is handed out once.
    await expect(askPair(code.url, code.code, claim)).rejects.toMatchObject({ reason: 'used' });
  });
  it('serves one phone for each code', async () => {
    const code = await show();
    await claimPair(code.url, code.code);
    await expect(claimPair(code.url, code.code)).rejects.toMatchObject({ reason: 'used' });
    await expect(askPair(code.url, code.code, 'a-guess')).rejects.toMatchObject({ reason: 'used' });
  });
  it('gives nothing to a phone that is refused', async () => {
    const code = await show();
    const { claim, number } = await claimPair(code.url, code.code);
    await computer('POST', `pair/${code.id}`, { allow: false, number });
    await expect(askPair(code.url, code.code, claim)).rejects.toMatchObject({ reason: 'refused' });
    // Saying yes afterwards is too late.
    expect((await computer('POST', `pair/${code.id}`, { allow: true, number })).data.state).toBe('refused');
  });
  it('lets codes run out, and keeps only the newest', async () => {
    const old = await show();
    clock += PAIR_LIFE + 1;
    await expect(claimPair(old.url, old.code)).rejects.toMatchObject({ reason: 'expired' });
    expect((await computer('GET', `pair/${old.id}`)).data.state).toBe('expired');
    const first = await show();
    await show();
    await expect(claimPair(first.url, first.code)).rejects.toMatchObject({ reason: 'expired' });
  });
});

describe('keeping imported classes', () => {
  const into = (l: SapList, id: string, name = l.title) => ({ list: l, id, name, detail: l.code });
  const connect = async () => {
    const { data } = await web('POST', 'link', { passcode: PASS });
    await setServer({ url: URL_, token: data.token });
  };
  const onPage = async (id: string) => (await computer('GET', `classes/${id}`)).data;
  const a = list('Software Engineering SEC A', 'ABC206', 1, 3);
  const b = list('Data Structures SEC C', 'ABC200', 10, 2);

  it('keeps them for later when the phone is not connected, then sends them', async () => {
    await saveImport([into(a, 'ca'), into(b, 'cb')], true);
    expect(phone.db.sections.map((s: Section) => s.name)).toEqual([a.title, b.title]);
    expect(pendingLists()).toHaveLength(2);
    expect(await sendPending()).toBe(0);
    await connect();
    expect(await sendPending()).toBe(2);
    expect(pendingLists()).toEqual([]);
    expect(await onPage('ca')).toMatchObject({ name: a.title, detail: 'ABC206', course: a.key, count: 3 });
    expect((await onPage('ca')).students[0]).toMatchObject({ no: '50000001', reg: '023-23-0001', name: 'Sample 1' });
    expect(await sendPending()).toBe(0);
  });
  const week = () => ({
    title: '',
    sources: [],
    periods: [],
    teachers: ['T'],
    me: { kind: 'teacher' as const, name: 'T' },
    remind: { on: false, lead: 10 },
    lessons: [
      { id: 'l1', teacher: 'T', day: 0, start: 540, end: 595, subject: 'ABC206 Software Engineering', room: 'R1', groups: [group('A')] },
      { id: 'l2', teacher: 'T', day: 1, start: 540, end: 595, subject: 'ABC300 Other', room: 'R2', groups: [group('B')] },
    ],
  });
  it('gives a class page with no week the phone’s, so imported classes land on their days', async () => {
    phone.db.timetable = week();
    const [own] = classesFor(phone.db.timetable, { kind: 'teacher', name: 'T' });
    await connect();
    await saveImport([into(a, own.id, own.name)], false);
    await sendPending();
    const classes = (await computer('GET', 'state')).data.classes;
    expect(classes).toHaveLength(2);
    expect(classes.find((c: any) => c.id === own.id)).toMatchObject({ count: 3, course: a.key, slots: [{ day: 0, room: 'R1' }] });
  });
  it('leaves a week the class page already has as it is', async () => {
    phone.db.timetable = week();
    const [own] = classesFor(phone.db.timetable, { kind: 'teacher', name: 'T' });
    const slots = [{ day: 4, start: 600, end: 660, room: 'Newer' }];
    await computer('PUT', 'classes', { classes: [{ id: 'newer', name: 'Newer timetable', slots }], timetable: true });
    await connect();
    await saveImport([into(a, own.id, own.name)], false);
    await sendPending();
    const classes = (await computer('GET', 'state')).data.classes;
    expect(classes.find((c: any) => c.id === 'newer').slots).toEqual(slots);
    expect(classes.find((c: any) => c.id === own.id).slots).toEqual([]);
  });
  it('keeps the name the class page already has', async () => {
    await computer('PUT', 'classes', { classes: [{ id: 'ca', name: 'ABC206 Software Engineering', detail: 'BS Testing 5A' }] });
    await connect();
    await saveImport([into(a, 'ca', 'Something else')], false);
    await sendPending();
    expect(await onPage('ca')).toMatchObject({ name: 'ABC206 Software Engineering', detail: 'BS Testing 5A', count: 3 });
    expect(phone.db.sections).toEqual([]);
  });
  it('still has them after a failed send', async () => {
    await connect();
    await saveImport([into(a, 'ca')], false);
    online = false;
    await expect(sendPending()).rejects.toMatchObject({ reason: 'offline' });
    expect(pendingLists()).toHaveLength(1);
    online = true;
    expect(await sendPending()).toBe(1);
  });
  it('moves an SAP class to the class chosen last', async () => {
    await saveImport([into(a, 'ca')], false);
    await saveImport([into(a, 'other')], false);
    expect(phone.db.qr.classes.ca.course).toBeUndefined();
    expect(phone.db.qr.classes.other.course).toBe(a.key);
  });
  it('marks a list chosen by hand as sent once it arrives', async () => {
    await keepList('ca', { name: 'A', detail: '' }, a.students, a.key, false);
    expect(pendingLists()).toHaveLength(1);
    await connect();
    await keepList('ca', { name: 'A', detail: '' }, a.students, a.key, false);
    expect(pendingLists()).toEqual([]);
  });
});
