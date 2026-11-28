// The teacher's own present and absent marks, between this phone and the class page.
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error: plain JavaScript, deployed as it is
import { createApp } from '../cloudflare/src/app.js';
import { inSap, numberFor, peopleIn, presentNow, readClosingCode } from '../src/core/qr';
import type { Database } from '../src/types';

const phone = vi.hoisted(() => ({ db: {} as any }));
vi.mock('../src/store', () => ({
  get db() {
    return phone.db as Database;
  },
  update: (change: (db: Database) => void) => (change(phone.db), Promise.resolve()),
}));

const { getResults, keepResult, markSaved, pushChanges, record, setMark, setServer, syncResult } = await import('../src/qr/actions');

const PASS = 'a-long-passcode';
const students = [1, 2, 3, 4].map((n) => ({ no: `5000000${n}`, reg: `023-23-000${n}`, name: `Sample ${n}` }));
let online = true;
let calls: string[] = [];
let session = '';
let handle: (r: Request) => Promise<Response>;

/** Sends one request to the class page as the teacher. */
async function page(method: string, path: string, body?: unknown, token = '') {
  const response = await handle(
    new Request(`https://class.example/api/${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  return (await response.json()) as any;
}

let token = '';
const teacher = (method: string, path: string, body?: unknown) => page(method, `teacher/${path}`, body, token);
const onPage = () => teacher('GET', `sessions/${session}`);
const settle = () => new Promise((r) => setTimeout(r, 30));
const [one, two, three] = students.map((s) => s.no);

/** A class where student one checked in, closed, and its code kept on the phone. */
async function closed({ connected = true } = {}) {
  await teacher('PUT', 'classes', { classes: [{ id: 'se', name: 'Software Engineering', students }] });
  session = (await teacher('POST', 'sessions', { class: 'se', date: '2026-09-07' })).id;
  await teacher('POST', `sessions/${session}/mark`, { no: one, present: true });
  const done = await teacher('POST', `sessions/${session}/end`, {});
  if (connected) await setServer({ url: 'https://class.example', token });
  await keepResult(readClosingCode(done.code)!);
  return done.code as string;
}

beforeEach(async () => {
  const db = new DatabaseSync(':memory:');
  handle = createApp({
    query: (sql: string, ...values: (string | number | null)[]) => db.prepare(sql).all(...values),
    passcode: () => PASS,
  });
  phone.db = { version: 1, sections: [], quizzes: [], submissions: [] };
  online = true;
  calls = [];
  token = (await page('POST', 'link', { passcode: PASS })).token;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!online) throw new TypeError('offline');
    calls.push(`${init.method} ${new URL(url).pathname.replace('/api/teacher/', '').replace(/sessions\/[^/]+/, 'session')}`);
    return handle(new Request(url, { method: init.method, headers: init.headers, body: init.body }));
  });
});

describe('changing marks on the phone', () => {
  it('works with no class page at all', async () => {
    await closed({ connected: false });
    await setMark(session, two, true);
    await setMark(session, one, false);
    expect(presentNow(record(session)!)).toEqual([two]);
    expect(record(session)!.mine).toEqual([two, one]);
    await setMark(session, two, false);
    await setMark(session, one, true);
    expect(record(session)!.changes).toBeUndefined();
    expect(record(session)!.mine).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('keeps them when the same code is scanned again', async () => {
    const code = await closed({ connected: false });
    await setMark(session, three, true);
    expect(await keepResult(readClosingCode(code)!)).toBe('same');
    expect(presentNow(record(session)!).sort()).toEqual([one, three]);
  });

  it('sends them to the class page', async () => {
    await closed();
    await setMark(session, two, true);
    await setMark(session, one, false);
    expect(await syncResult(session)).toBe(0);
    expect(record(session)!.changes).toBeUndefined();
    expect(record(session)!.present).toEqual([two]);
    expect(record(session)!.absent).toEqual([one, three, students[3].no]);
    const after = await onPage();
    expect(after.students.filter((s: any) => s.present).map((s: any) => s.no)).toEqual([two]);
  });

  it('holds them while offline and sends them with Get results', async () => {
    await closed();
    online = false;
    await setMark(session, two, true);
    expect(await syncResult(session)).toBe(1);
    expect(presentNow(record(session)!).sort()).toEqual([one, two]);
    online = true;
    await getResults();
    expect(record(session)!.changes).toBeUndefined();
    expect((await onPage()).present).toBe(2);
  });

  it('sends the last choice when a mark changes while it is on its way', async () => {
    await closed();
    await setMark(session, two, true);
    const first = pushChanges(session);
    await setMark(session, two, false);
    expect(pushChanges(session)).toBe(first);
    expect(await first).toEqual({ sent: 2, waiting: 0 });
    expect(presentNow(record(session)!)).toEqual([one]);
    expect((await onPage()).present).toBe(1);
  });

  it('starts a new run for a change made after the last one finished', async () => {
    await closed();
    await setMark(session, two, true);
    await pushChanges(session);
    await setMark(session, three, true);
    expect(await pushChanges(session)).toEqual({ sent: 1, waiting: 0 });
    expect(await pushChanges(session)).toEqual({ sent: 0, waiting: 0 });
    await setMark(session, three, false);
    expect(await pushChanges(session)).toEqual({ sent: 1, waiting: 0 });
  });

  it('does not let one student who left the list hold up the rest', async () => {
    await closed();
    await teacher('PUT', 'classes', { classes: [{ id: 'se', students: students.filter((s) => s.no !== two) }] });
    await setMark(session, two, true);
    await setMark(session, three, true);
    expect(await pushChanges(session)).toEqual({ sent: 1, waiting: 1 });
    expect(presentNow(record(session)!).sort()).toEqual([one, two, three]);
  });
});

describe('what counts as saved in SAP', () => {
  it('stops counting when a mark changes, and counts again when it is put back', async () => {
    await closed();
    await markSaved(session);
    await settle();
    expect((await onPage()).sap).toBeTruthy();
    await setMark(session, two, true);
    expect(inSap(record(session)!)).toBe(false);
    await syncResult(session);
    expect((await onPage()).sap).toBeNull();
    await setMark(session, two, false);
    await syncResult(session);
    expect(inSap(record(session)!)).toBe(true);
    expect((await onPage()).sap).toBeTruthy();
  });

  it('ticks the page only once it has the marks that were saved', async () => {
    await closed();
    online = false;
    await setMark(session, two, true);
    await markSaved(session);
    await settle();
    online = true;
    expect((await onPage()).sap).toBeNull();
    await getResults();
    const after = await onPage();
    expect([after.present, !!after.sap]).toEqual([2, true]);
  });

  it('stops counting when the marks are changed on the class page', async () => {
    await closed();
    await markSaved(session);
    await settle();
    await teacher('POST', `sessions/${session}/mark`, { no: two, present: true });
    expect(await getResults()).toEqual({ added: 0, updated: 1 });
    expect(inSap(record(session)!)).toBe(false);
  });

  it('is not lost by results saved before this version', async () => {
    await closed({ connected: false });
    record(session)!.saved = 1;
    expect(inSap(record(session)!)).toBe(true);
    await setMark(session, two, true);
    expect(inSap(record(session)!)).toBe(false);
    await setMark(session, two, false);
    expect(inSap(record(session)!)).toBe(true);
  });
});

describe('finding an SAP student in an attendance', () => {
  const row = { no: '50000001', reg: '023-23-0001', name: 'Sample 1' };
  it('goes by either number', () => {
    expect(numberFor(row, [{ no: '023 23 0001', reg: '', name: 'Sample 1' }], [])).toBe('023 23 0001');
    expect(numberFor(row, undefined, ['023-23-0001', '50000002'])).toBe('023-23-0001');
    expect(numberFor(row, undefined, ['50000002'])).toBeUndefined();
  });
});

describe('who is shown', () => {
  it('lists the absent students even without names', async () => {
    await closed({ connected: false });
    const { people, whole } = peopleIn(record(session)!);
    expect(whole).toBe(true);
    expect(people.map((p) => [p.name, p.here])).toEqual(students.map((s, i) => [s.no, i === 0]));
  });

  it('takes names and order from the class list', async () => {
    await closed({ connected: false });
    const { people } = peopleIn(record(session)!, undefined, [...students].reverse());
    expect(people.map((p) => p.name)).toEqual(['Sample 4', 'Sample 3', 'Sample 2', 'Sample 1']);
  });

  it('says so when an older code and no list leave the absent students unknown', () => {
    const old = { present: [one], total: 4 };
    expect(peopleIn(old)).toEqual({ people: [{ no: one, name: one, here: true }], whole: false });
    expect(peopleIn(old, students).people.filter((p) => !p.here)).toHaveLength(3);
  });
});
