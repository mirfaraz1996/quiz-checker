// Quizzes on the class page: collecting students' photos, marking, keeping
// three sample sheets, and who may see what. Run against a real SQLite database.
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
// @ts-expect-error: plain JavaScript, deployed as it is
import { createApp } from '../cloudflare/src/app.js';
// @ts-expect-error: plain JavaScript, deployed as it is
import { GRACE, KEEP_DAYS, needs, suggest } from '../cloudflare/src/quiz.js';

const PASS = 'a-long-passcode';
const DAY = 86400_000;
const students = [1, 2, 3, 4, 5].map((n) => ({ no: `5000000${n}`, reg: `023-23-000${n}`, name: `Sample ${n}` }));
const [s1, s2, s3, s4, s5] = students.map((s) => s.no);
const KEY = ['A', 'B', 'C', 'D'];
const setup = {
  class: 'se',
  title: 'Quiz 2',
  date: '2026-09-07',
  questions: 4,
  options: 4,
  marksPerQuestion: 2,
  partBMax: 10,
  pages: 2,
  key: KEY,
};

/** The first bytes make it a photo; the rest tells one photo from another. */
const photo = (tag: string, length = 200) =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(tag.padEnd(length, '.'))]).toString('base64');

function server() {
  const db = new DatabaseSync(':memory:');
  const clock = { now: Date.UTC(2026, 8, 7, 4, 0, 0) };
  const handle = createApp({
    query: (sql: string, ...values: (string | number | null)[]) => db.prepare(sql).all(...values),
    passcode: () => PASS,
    now: () => clock.now,
  });
  function visitor() {
    const jar: Record<string, string> = {};
    const me = {
      token: '',
      async raw(method: string, path: string, body?: unknown) {
        const headers: Record<string, string> = {};
        if (body !== undefined) headers['content-type'] = 'application/json';
        const cookies = Object.entries(jar).map(([k, v]) => `${k}=${v}`);
        if (cookies.length) headers.cookie = cookies.join('; ');
        if (me.token) headers.authorization = `Bearer ${me.token}`;
        const response: Response = await handle(
          new Request(`https://class.example/api/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
        );
        const set = response.headers.get('set-cookie');
        if (set) {
          const [name, value] = set.split(';')[0].split('=');
          if (value) jar[name] = value;
          else delete jar[name];
        }
        return response;
      },
      async call(method: string, path: string, body?: unknown) {
        const response = await me.raw(method, path, body);
        const data: any = await response.json();
        return { status: response.status, data, text: JSON.stringify(data) };
      },
    };
    return me;
  }
  const count = (table: string) => Number((db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n);
  return { visitor, clock, count };
}

async function ready(extra: Partial<typeof setup> = {}) {
  const s = server();
  const teacher = s.visitor();
  await teacher.call('POST', 'login', { passcode: PASS });
  await teacher.call('PUT', 'teacher/classes', { classes: [{ id: 'se', name: 'Software Engineering', students }] });
  await teacher.call('PUT', 'teacher/quizzes/q1', { ...setup, ...extra });
  const quiz = async () => (await teacher.call('GET', 'teacher/quizzes/q1')).data;
  const of = async (no: string) => (await quiz()).students.find((x: any) => x.no === no).paper;
  const collect = (minutes = 3) => teacher.call('POST', 'teacher/quizzes/q1/collect', { minutes });

  /** A student's phone that has scanned the code on the screen. */
  async function phone(no?: string) {
    const p = s.visitor();
    const scan = await p.call('POST', 'student/quiz/scan', { token: (await quiz()).token });
    const ticket = scan.data.ticket as string;
    if (no) await p.call('POST', 'student/quiz/register', { ticket, id: no });
    return Object.assign(p, {
      scan,
      ticket,
      page: (page: number, data = photo(`${no} page ${page}`)) => p.call('POST', 'student/quiz/page', { ticket, page, data }),
      send: () => p.call('POST', 'student/quiz/send', { ticket }),
    });
  }
  async function submit(no: string) {
    const p = await phone(no);
    await p.page(1);
    await p.page(2);
    await p.send();
    return p;
  }
  /** The computer reads a sheet: `right` of the four answers match the key. */
  async function read(no: string, right: number, unsure = false) {
    const answers = KEY.map((letter, i) => ({ letter: i < right ? letter : '', check: unsure && i === 0 }));
    const { at } = await of(no);
    return teacher.call('POST', `teacher/quizzes/q1/papers/${no}`, { read: true, at, answers, gridMissing: false });
  }
  const mark = (no: string, body: object) => teacher.call('POST', `teacher/quizzes/q1/papers/${no}`, body);
  const finalize = (body: object = {}) => teacher.call('POST', 'teacher/quizzes/q1/finalize', body);
  /** Five sheets with totals 18, 13, 10, 7 and 2, all marked. */
  async function allMarked() {
    await collect();
    const written = [10, 7, 6, 5, 2];
    const right = [4, 3, 2, 1, 0];
    for (const [i, { no }] of students.entries()) {
      await submit(no);
      await read(no, right[i]);
      await mark(no, { partB: written[i] });
    }
  }
  return { ...s, teacher, quiz, of, collect, phone, submit, read, mark, finalize, allMarked };
}

describe('sending a quiz to the class page', () => {
  it('keeps what the app sends and tidies the key', async () => {
    const { teacher, quiz } = await ready();
    expect((await quiz()).setup).toEqual({ ...setup, class: undefined, title: undefined, date: undefined, key: KEY });
    await teacher.call('PUT', 'teacher/quizzes/q1', { ...setup, key: ['DBZ', '', 'c', 'A', 'B'] });
    expect((await quiz()).setup.key).toEqual(['BD', '', '', 'A']);
    const list = (await teacher.call('GET', 'teacher/quizzes')).data.quizzes;
    expect(list).toMatchObject([{ id: 'q1', className: 'Software Engineering', title: 'Quiz 2', submitted: 0, students: 5 }]);
  });

  it('refuses what is not a quiz', async () => {
    const { teacher } = await ready();
    for (const bad of [{ questions: 0 }, { options: 9 }, { pages: 5 }, { title: ' ' }, { date: 'today' }, { class: 'nope' }]) {
      const r = await teacher.call('PUT', 'teacher/quizzes/q2', { ...setup, ...bad });
      expect([400, 404], JSON.stringify(bad)).toContain(r.status);
    }
  });

  it('is for the teacher only', async () => {
    const s = await ready();
    const stranger = s.visitor();
    for (const [method, path] of [
      ['GET', 'teacher/quizzes'],
      ['GET', 'teacher/quizzes/q1'],
      ['PUT', 'teacher/quizzes/q1'],
      ['POST', 'teacher/quizzes/q1/finalize'],
      ['GET', `teacher/quizzes/q1/papers/${s1}/pages/1`],
    ])
      expect((await stranger.call(method, path, method === 'GET' ? undefined : {})).status).toBe(401);
  });
});

describe('collecting sheets', () => {
  it('takes a registered student’s photos once, and never tells the phone the key', async () => {
    const s = await ready();
    expect((await s.quiz()).token).toBeUndefined();
    await s.collect();
    const p = await s.phone(s1);
    expect(p.scan.data).toMatchObject({ quiz: { title: 'Quiz 2', pages: 2, questions: 4 }, me: null, received: false });
    expect((await p.send()).data.reason).toBe('pages');
    await p.page(1);
    expect((await p.send()).data.reason).toBe('pages');
    await p.page(2);
    expect((await p.send()).data).toEqual({ received: true });
    expect((await p.page(1, photo('changed'))).data.reason).toBe('received');
    expect((await p.send()).data.reason).toBe('received');
    const paper = await s.of(s1);
    expect(paper).toMatchObject({ how: 'student', pages: 2, photos: [1, 2], needs: ['reading', 'written'], total: null });
    for (const answer of [p.scan, await p.send()]) expect(answer.text).not.toMatch(/"key"|marksPerQuestion/);

    const again = await p.call('POST', 'student/quiz/scan', { token: (await s.quiz()).token });
    expect(again.data).toMatchObject({ me: { name: 'Sample 1', listed: true }, received: true });
  });

  it('gives the teacher back exactly the photo that was sent', async () => {
    const s = await ready();
    await s.collect();
    await s.submit(s1);
    const r = await s.teacher.raw('GET', `teacher/quizzes/q1/papers/${s1}/pages/2`);
    expect(r.headers.get('content-type')).toBe('image/jpeg');
    expect(Buffer.from(await r.arrayBuffer()).toString('base64')).toBe(photo(`${s1} page 2`));
  });

  it('refuses codes that are old, forged or for attendance', async () => {
    const s = await ready();
    await s.collect();
    const { token } = await s.quiz();
    const p = s.visitor();
    s.clock.now += 40_000;
    expect((await p.call('POST', 'student/quiz/scan', { token })).data.reason).toBe('expired');
    expect((await p.call('POST', 'student/quiz/scan', { token: 'Q.q1.1.abc' })).data.reason).toBe('expired');
    const live = (await s.teacher.call('POST', 'teacher/sessions', { class: 'se', date: '2026-09-07' })).data;
    expect((await p.call('POST', 'student/quiz/scan', { token: live.token })).data.reason).toBe('expired');
    expect((await p.call('POST', 'student/scan', { token: (await s.quiz()).token })).status).toBeGreaterThanOrEqual(400);
  });

  it('stops when time is up, apart from photos already on their way', async () => {
    const s = await ready();
    await s.collect(2);
    const p = await s.phone(s1);
    await p.page(1);
    s.clock.now += 2 * 60_000 + 30_000;
    expect((await s.quiz()).open).toBe(false);
    expect((await p.page(2)).status).toBe(200);
    expect((await p.send()).status).toBe(200);
    const late = await s.collect(1).then(() => s.phone(s2));
    s.clock.now += 60_000 + GRACE + 1;
    expect((await late.page(1)).data.reason).toBe('closed');
    expect((await late.send()).data.reason).toBe('closed');
  });

  it('can be stopped by the teacher, and collects one quiz at a time', async () => {
    const s = await ready();
    await s.collect(5);
    await s.teacher.call('PUT', 'teacher/quizzes/q2', { ...setup, title: 'Quiz 3' });
    await s.teacher.call('POST', 'teacher/quizzes/q2/collect', { minutes: 5 });
    expect((await s.quiz()).open).toBe(false);
    await s.teacher.call('POST', 'teacher/quizzes/q2/collect', { minutes: 0 });
    expect((await s.teacher.call('GET', 'teacher/quizzes/q2')).data.open).toBe(false);
  });

  it('needs the phone’s own student, who must be in the class', async () => {
    const s = await ready();
    await s.collect();
    await s.submit(s1);
    const thief = await s.phone();
    expect((await thief.page(1)).data.reason).toBe('unregistered');
    expect((await thief.call('POST', 'student/quiz/register', { ticket: thief.ticket, id: s1 })).data.reason).toBe('taken');
    expect((await thief.call('POST', 'student/quiz/register', { ticket: thief.ticket, id: '999' })).data.reason).toBe('unknown');
    await s.teacher.call('PUT', 'teacher/classes', { classes: [{ id: 'se', students: students.slice(2) }] });
    const second = await s.phone(s3);
    await s.teacher.call('PUT', 'teacher/classes', { classes: [{ id: 'se', students: students.slice(3) }] });
    expect((await second.page(1)).data.reason).toBe('unlisted');
    // The sheet already sent is still there, under the name it came with.
    expect((await s.quiz()).students.find((x: any) => x.no === s1)).toMatchObject({ listed: false, name: 'Sample 1' });
  });

  it('knows a phone registered for attendance', async () => {
    const s = await ready();
    const live = (await s.teacher.call('POST', 'teacher/sessions', { class: 'se', date: '2026-09-07' })).data;
    const p = s.visitor();
    const scan = await p.call('POST', 'student/scan', { token: live.token });
    await p.call('POST', 'student/register', { ticket: scan.data.ticket, id: s4 });
    await s.collect();
    const r = await p.call('POST', 'student/quiz/scan', { token: (await s.quiz()).token });
    expect(r.data.me).toEqual({ name: 'Sample 4', no: s4, listed: true });
  });

  it('takes only photos, and not huge ones', async () => {
    const s = await ready();
    await s.collect();
    const p = await s.phone(s1);
    expect((await p.page(1, Buffer.from('<script>alert(1)</script>').toString('base64'))).status).toBe(400);
    expect((await p.page(1, 'not base64 !!')).status).toBe(400);
    expect((await p.page(1, photo('big', 800_000))).data.reason).toBe('large');
    expect((await p.page(3)).status).toBe(400);
    expect((await p.page(0)).status).toBe(400);
    expect(s.count('pictures')).toBe(0);
  });

  it('points out two students who sent the very same photo', async () => {
    const s = await ready({ pages: 1 });
    await s.collect();
    for (const no of [s1, s2, s3]) {
      const p = await s.phone(no);
      await p.page(1, photo(no === s3 ? 'own' : 'shared'));
      await p.send();
    }
    expect((await s.of(s1)).twin).toBe('Sample 2');
    expect((await s.of(s2)).twin).toBe('Sample 1');
    expect((await s.of(s3)).twin).toBeNull();
  });

  it('lets a student send again after the teacher removes the sheet', async () => {
    const s = await ready();
    await s.collect();
    const p = await s.submit(s1);
    await s.teacher.call('DELETE', `teacher/quizzes/q1/papers/${s1}`);
    expect(s.count('pictures')).toBe(0);
    await p.page(1);
    await p.page(2);
    expect((await p.send()).data.received).toBe(true);
  });
});

describe('marking', () => {
  it('works out marks once a sheet is read, checked and has its written marks', async () => {
    const s = await ready();
    await s.collect();
    await s.submit(s1);
    await s.read(s1, 3, true);
    expect(await s.of(s1)).toMatchObject({ mcq: 6, total: null, needs: ['check', 'written'] });
    await s.mark(s1, { partB: 7.5 });
    expect(await s.of(s1)).toMatchObject({ needs: ['check'], total: null });
    await s.mark(s1, { reviewed: true });
    expect(await s.of(s1)).toMatchObject({ needs: [], total: 13.5, answers: [{ check: false }, {}, {}, {}] });
    expect((await s.mark(s1, { partB: 11 })).status).toBe(400);
    expect((await s.mark(s2, { partB: 1 })).status).toBe(404);
  });

  it('never lets the computer’s reading replace what is there', async () => {
    const s = await ready();
    await s.collect();
    await s.submit(s1);
    const { at } = await s.of(s1);
    await s.mark(s1, { read: true, at: at - 1, answers: [{ letter: 'D', check: false }] });
    expect((await s.of(s1)).answers).toBeNull();
    await s.mark(s1, { answers: [{ letter: 'A', check: false }], reviewed: true });
    await s.mark(s1, { read: true, at, answers: [{ letter: 'D', check: false }] });
    expect((await s.of(s1)).answers).toEqual([{ letter: 'A', check: false }]);
  });

  it('asks for a look at a sheet whose table was not found', async () => {
    expect(needs({ partBMax: 0 }, { answers: [], reviewed: false, gridMissing: true, partB: null })).toEqual(['check']);
    expect(needs({ partBMax: 0 }, { answers: [], reviewed: true, gridMissing: true, partB: null })).toEqual([]);
  });

  it('follows the key if it is corrected later', async () => {
    const s = await ready();
    await s.allMarked();
    expect((await s.of(s5)).total).toBe(2);
    await s.teacher.call('PUT', 'teacher/quizzes/q1', { ...setup, key: ['A', '', 'C', 'D'] });
    expect((await s.of(s1)).total).toBeNull();
    await s.teacher.call('PUT', 'teacher/quizzes/q1', { ...setup, key: ['AB', 'B', 'C', 'D'] });
    expect((await s.of(s1)).total).toBe(18);
  });

  it('saves a sheet the teacher scanned for a student', async () => {
    const s = await ready();
    const put = (page: number) => s.teacher.call('PUT', `teacher/quizzes/q1/papers/${s2}/pages/${page}`, { data: photo(`t${page}`) });
    const scanned = { scanned: true, answers: KEY.map((letter) => ({ letter, check: false })), partB: 9, reviewed: true };
    expect((await s.mark(s2, scanned)).data.error).toMatch(/photos/);
    await put(1);
    await put(2);
    await s.mark(s2, scanned);
    expect(await s.of(s2)).toMatchObject({ how: 'teacher', pages: 2, photos: [1, 2], total: 17 });
    // Scanned again with one page: the old second page goes.
    await put(1);
    await s.mark(s2, { ...scanned, partB: 4 });
    expect(await s.of(s2)).toMatchObject({ pages: 1, photos: [1], total: 12 });
    expect((await s.teacher.call('PUT', 'teacher/quizzes/q1/papers/999/pages/1', { data: photo('x') })).status).toBe(404);
  });
});

describe('a sheet the teacher scans', () => {
  it('may have a page more than students were asked for, but no more than four', async () => {
    const { teacher, of } = await ready({ pages: 1 });
    const put = (n: number) => teacher.call('PUT', `teacher/quizzes/q1/papers/${s1}/pages/${n}`, { data: photo(`scan ${n}`) });
    for (const n of [1, 2, 3, 4]) expect((await put(n)).status).toBe(200);
    expect((await put(5)).status).toBe(400);
    await teacher.call('POST', `teacher/quizzes/q1/papers/${s1}`, { scanned: true, partB: 3 });
    expect(await of(s1)).toMatchObject({ how: 'teacher', pages: 4, photos: [1, 2, 3, 4] });
  });

  it('says plainly when the quiz is gone', async () => {
    const { teacher } = await ready();
    const r = await teacher.call('GET', 'teacher/quizzes/nothing');
    expect([r.status, r.data.reason]).toEqual([404, 'noquiz']);
  });
});

describe('finalizing', () => {
  it('waits for every sheet to be marked', async () => {
    const s = await ready();
    await s.collect();
    expect((await s.finalize()).data.reason).toBe('empty');
    await s.submit(s1);
    expect((await s.finalize()).data.reason).toBe('unfinished');
  });

  it('suggests the best, the one nearest the average and the worst', async () => {
    const s = await ready();
    await s.allMarked();
    const q = await s.quiz();
    expect(q.average).toBe(10);
    expect(q.suggested).toEqual({ best: s1, average: s3, worst: s5 });
    const done = (await s.finalize()).data;
    expect(done.picks).toEqual(q.suggested);
    expect(done.open).toBe(false);
    expect(done.deletes).toBe(s.clock.now + KEEP_DAYS * DAY);
    expect((await s.collect()).data.reason).toBe('finalized');
  });

  it('chooses sensibly among few sheets', () => {
    expect(suggest([], 0)).toEqual({ best: null, average: null, worst: null });
    expect(suggest([{ no: 'a', total: 5 }], 5)).toEqual({ best: 'a', average: 'a', worst: 'a' });
    expect(suggest([{ no: 'a', total: 9 }, { no: 'b', total: 3 }], 6)).toMatchObject({ best: 'a', worst: 'b' });
    const three = suggest([{ no: 'a', total: 9 }, { no: 'b', total: 9 }, { no: 'c', total: 9 }], 9);
    expect(new Set(Object.values(three)).size).toBe(3);
  });

  it('keeps only the three sheets’ photos after a week, and every mark', async () => {
    const s = await ready();
    await s.allMarked();
    await s.finalize({ picks: { best: s1, average: s2, worst: s5 } });
    s.clock.now += (KEEP_DAYS - 1) * DAY;
    await s.teacher.call('POST', 'login', { passcode: PASS });
    await s.quiz();
    expect(s.count('pictures')).toBe(10);
    s.clock.now += DAY + 1;
    await s.teacher.call('POST', 'login', { passcode: PASS });
    const q = await s.quiz();
    expect(s.count('pictures')).toBe(6);
    expect(q.students.map((x: any) => x.paper.photos.length)).toEqual([2, 2, 0, 0, 2]);
    expect(q.students.map((x: any) => x.paper.total)).toEqual([18, 13, 10, 7, 2]);
    expect((await s.teacher.call('GET', `teacher/quizzes/q1/papers/${s3}/pages/1`)).data.reason).toBe('gone');
    expect((await s.finalize({ picks: { best: s3, average: s2, worst: s5 } })).data.reason).toBe('photo');
  });

  it('lets a pick be swapped, giving the replaced sheet another week', async () => {
    const s = await ready();
    await s.allMarked();
    await s.finalize();
    s.clock.now += 5 * DAY;
    await s.teacher.call('POST', 'login', { passcode: PASS });
    await s.finalize({ picks: { best: s2, average: s3, worst: s5 } });
    s.clock.now += 3 * DAY;
    await s.teacher.call('POST', 'login', { passcode: PASS });
    expect((await s.of(s1)).photos).toEqual([1, 2]);
  });

  it('can be undone', async () => {
    const s = await ready();
    await s.allMarked();
    await s.finalize();
    await s.finalize({ undo: true });
    const q = await s.quiz();
    expect([q.finalized, q.picks, q.deletes]).toEqual([null, null, null]);
    s.clock.now += 30 * DAY;
    await s.teacher.call('POST', 'login', { passcode: PASS });
    await s.quiz();
    expect(s.count('pictures')).toBe(10);
  });

  it('lets a late sheet replace a kept one', async () => {
    const s = await ready();
    await s.collect();
    for (const no of [s1, s2, s3]) {
      await s.submit(no);
      await s.read(no, 2);
      await s.mark(no, { partB: 1 });
    }
    await s.finalize();
    s.clock.now += 20 * DAY;
    await s.teacher.call('POST', 'login', { passcode: PASS });
    await s.teacher.call('PUT', `teacher/quizzes/q1/papers/${s4}/pages/1`, { data: photo('late') });
    await s.mark(s4, { scanned: true, answers: KEY.map((letter) => ({ letter, check: false })), partB: 10, reviewed: true });
    const q = await s.quiz();
    expect((await s.of(s4)).total).toBe(18);
    expect((await s.finalize({ picks: { ...q.picks, best: s4 } })).status).toBe(200);
    expect((await s.of(s4)).photos).toEqual([1]);
  });

  it('forgets a removed sheet’s place among the kept ones, and removes everything with its quiz or class', async () => {
    const s = await ready();
    await s.allMarked();
    await s.finalize();
    await s.teacher.call('DELETE', `teacher/quizzes/q1/papers/${s1}`);
    expect((await s.quiz()).picks.best).toBeNull();
    await s.teacher.call('DELETE', 'teacher/quizzes/q1');
    expect([s.count('quizzes'), s.count('papers'), s.count('pictures')]).toEqual([0, 0, 0]);
    await s.teacher.call('PUT', 'teacher/quizzes/q9', setup);
    await s.teacher.call('DELETE', 'teacher/classes/se');
    expect(s.count('quizzes')).toBe(0);
  });
});

describe('a student’s marks', () => {
  it('appear only when the teacher releases them, and only the student’s own', async () => {
    const s = await ready();
    await s.collect();
    const p1 = await s.submit(s1);
    const p2 = await s.phone(s2);
    await s.read(s1, 3);
    expect((await p1.call('POST', 'student/marks', {})).data).toEqual({ name: 'Sample 1', quizzes: [] });
    await s.teacher.call('POST', 'teacher/quizzes/q1/release', { release: true });
    expect((await p1.call('POST', 'student/marks', {})).data.quizzes).toEqual([
      { class: 'Software Engineering', title: 'Quiz 2', date: '2026-09-07', state: 'waiting' },
    ]);
    expect((await p2.call('POST', 'student/marks', {})).data.quizzes).toMatchObject([{ state: 'missing' }]);
    await s.mark(s1, { partB: 8 });
    const mine = await p1.call('POST', 'student/marks', {});
    expect(mine.data.quizzes[0]).toMatchObject({ state: 'marked', mcq: 6, mcqMax: 8, written: 8, writtenMax: 10, total: 14, totalMax: 18 });
    expect(mine.text).not.toMatch(/answers|"key"|Sample 2/);
    await s.teacher.call('POST', 'teacher/quizzes/q1/release', { release: false });
    expect((await p1.call('POST', 'student/marks', {})).data.quizzes).toEqual([]);
  });

  it('are scaled to what the quiz counts for', async () => {
    const s = await ready();
    await s.teacher.call('PUT', 'teacher/quizzes/q1', { ...setup, weight: 9 });
    await s.collect();
    const p1 = await s.submit(s1);
    await s.read(s1, 3);
    await s.mark(s1, { partB: 8 });
    await s.teacher.call('POST', 'teacher/quizzes/q1/release', { release: true });
    const mine = (await p1.call('POST', 'student/marks', {})).data.quizzes[0];
    expect(mine).toMatchObject({ state: 'marked', total: 7, totalMax: 9 });
    expect(mine.mcq).toBeUndefined();
    expect((await s.teacher.call('PUT', 'teacher/quizzes/q1', { ...setup, weight: -1 })).status).toBe(400);
  });

  it('are not shown to a phone nobody registered', async () => {
    const s = await ready();
    expect((await s.visitor().call('POST', 'student/marks', {})).data.reason).toBe('unregistered');
  });
});
