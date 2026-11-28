// The class page's rules, run against a real SQLite database as Cloudflare would.
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
// @ts-expect-error: plain JavaScript, deployed as it is
import { closingCode, createApp, ROTATE } from '../cloudflare/src/app.js';
import { classesFor, classId, courseName, fillFrom, parseRoster, readClosingCode } from '../src/core/qr';
import { sampleTimetable } from '../src/tt/sample';

const PASS = 'a-long-passcode';

function server() {
  const db = new DatabaseSync(':memory:');
  const clock = { now: Date.UTC(2026, 8, 7, 4, 0, 0) };
  let passcode = PASS;
  const handle = createApp({
    query: (sql: string, ...values: (string | number | null)[]) => db.prepare(sql).all(...values),
    passcode: () => passcode,
    now: () => clock.now,
  });
  /** A browser or the app: keeps its cookies and token. */
  function visitor() {
    const jar: Record<string, string> = {};
    const me = {
      token: '',
      jar,
      async call(method: string, path: string, body?: unknown) {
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
        const data: any = response.status === 204 ? null : await response.json();
        return { status: response.status, data, cookie: set ?? '' };
      },
    };
    return me;
  }
  return { visitor, clock, setPasscode: (p: string) => (passcode = p) };
}

const students = [1, 2, 3, 4].map((n) => ({ no: `5000000${n}`, reg: `023-23-000${n}`, name: `Sample ${n}` }));

async function ready() {
  const s = server();
  const teacher = s.visitor();
  await teacher.call('POST', 'login', { passcode: PASS });
  await teacher.call('PUT', 'teacher/classes', { classes: [{ id: 'se', name: 'Software Engineering', course: 'SE|Class C', students }] });
  const live = (await teacher.call('POST', 'teacher/sessions', { class: 'se', date: '2026-09-07' })).data;
  const read = async () => (await teacher.call('GET', `teacher/sessions/${live.id}`)).data;
  const phone = async (id?: string) => {
    const p = s.visitor();
    const scan = await p.call('POST', 'student/scan', { token: (await read()).token });
    if (id) await p.call('POST', 'student/register', { ticket: scan.data.ticket, id });
    return Object.assign(p, { scan });
  };
  return { ...s, teacher, session: live.id as string, read, phone };
}

describe('teacher sign-in', () => {
  it('asks for a passcode of eight characters before anything works', async () => {
    const s = server();
    s.setPasscode('short');
    const v = s.visitor();
    expect((await v.call('GET', 'info')).data.ready).toBe(false);
    expect((await v.call('POST', 'login', { passcode: 'short' })).status).toBe(503);
    expect((await v.call('GET', 'teacher/state')).status).toBe(503);
  });

  it('refuses strangers and wrong passcodes, and slows down guessing', async () => {
    const v = server().visitor();
    expect((await v.call('GET', 'teacher/state')).status).toBe(401);
    for (let i = 0; i < 20; i++) expect((await v.call('POST', 'login', { passcode: `guess-${i}` })).status).toBe(401);
    expect((await v.call('POST', 'login', { passcode: PASS })).status).toBe(429);
  });

  it('uses a private cookie that runs out, and a token for the app', async () => {
    const s = server();
    const web = s.visitor();
    const login = await web.call('POST', 'login', { passcode: PASS });
    expect(login.cookie).toMatch(/HttpOnly; SameSite=Strict; Secure/);
    const app = s.visitor();
    app.token = (await app.call('POST', 'link', { passcode: PASS })).data.token;
    expect((await web.call('GET', 'teacher/state')).status).toBe(200);
    expect((await app.call('GET', 'teacher/state')).status).toBe(200);
    s.clock.now += 13 * 3600_000;
    expect((await web.call('GET', 'teacher/state')).status).toBe(401);
    expect((await app.call('GET', 'teacher/state')).status).toBe(200);
    s.setPasscode('another-passcode');
    expect((await app.call('GET', 'teacher/state')).status).toBe(401);
  });

  it('does not accept the web cookie as an app token or the other way round', async () => {
    const s = server();
    const web = s.visitor();
    await web.call('POST', 'login', { passcode: PASS });
    const thief = s.visitor();
    thief.token = web.jar.qa_teacher;
    expect((await thief.call('GET', 'teacher/state')).status).toBe(401);
  });

  it('answers the app’s permission check', async () => {
    const v = server().visitor();
    expect((await v.call('OPTIONS', 'teacher/state')).status).toBe(204);
  });
});

describe('classes', () => {
  it('keeps student lists when a timetable is sent again, and clears times of classes that left it', async () => {
    const { teacher } = await ready();
    await teacher.call('PUT', 'teacher/classes', {
      timetable: true,
      classes: [{ id: 'se', name: 'Software Engineering', slots: [{ day: 0, start: 540, end: 650, room: '101' }] }],
    });
    await teacher.call('PUT', 'teacher/classes', {
      timetable: true,
      classes: [{ id: 'db', name: 'Databases', slots: [{ day: 1, start: 540, end: 595, room: '102' }] }],
    });
    const { classes } = (await teacher.call('GET', 'teacher/state')).data;
    const se = classes.find((c: any) => c.id === 'se');
    expect(se).toMatchObject({ count: 4, course: 'SE|Class C', slots: [] });
    await teacher.call('PUT', 'teacher/classes', { classes: [{ id: 'se', students: [] }] });
    expect((await teacher.call('GET', 'teacher/classes/se')).data.students).toHaveLength(4);
  });

  it('will not start attendance for a class with no students', async () => {
    const { teacher } = await ready();
    await teacher.call('PUT', 'teacher/classes', { classes: [{ id: 'empty', name: 'Empty' }] });
    expect((await teacher.call('POST', 'teacher/sessions', { class: 'empty', date: '2026-09-07' })).data.reason).toBe('students');
  });

  it('drops repeated students', async () => {
    const { teacher } = await ready();
    await teacher.call('PUT', 'teacher/classes', {
      classes: [{ id: 'x', name: 'X', students: [students[0], { no: '023-23-0001', name: 'Again' }, { no: '', name: 'Nobody' }] }],
    });
    expect((await teacher.call('GET', 'teacher/classes/x')).data.students).toHaveLength(1);
  });
});

describe('checking in', () => {
  it('registers a phone once, then takes one tap', async () => {
    const t = await ready();
    const p = await t.phone();
    expect(p.scan.data.me).toBeNull();
    const found = await p.call('POST', 'student/lookup', { ticket: p.scan.data.ticket, id: '023 23 0002' });
    expect(found.data).toEqual({ name: 'Sample 2', no: '50000002' });
    const done = await p.call('POST', 'student/register', { ticket: p.scan.data.ticket, id: '50000002' });
    expect(done.data.present).toBe(true);
    expect(done.cookie).toMatch(/qa_phone=.+Max-Age=34560000; HttpOnly; SameSite=Lax; Secure/);
    expect((await t.read()).present).toBe(1);

    await t.teacher.call('POST', `teacher/sessions/${t.session}/end`, {});
    t.clock.now += 86400_000;
    await t.teacher.call('POST', 'login', { passcode: PASS });
    const next = (await t.teacher.call('POST', 'teacher/sessions', { class: 'se', date: '2026-09-08' })).data;
    const again = await p.call('POST', 'student/scan', { token: next.token });
    expect(again.data).toMatchObject({ me: { name: 'Sample 2', listed: true }, present: false });
    expect((await p.call('POST', 'student/present', { ticket: again.data.ticket })).data.present).toBe(true);
  });

  it('gives one number to one phone and one phone one number', async () => {
    const t = await ready();
    const first = await t.phone('50000001');
    const second = await t.phone();
    const ticket = second.scan.data.ticket;
    expect((await second.call('POST', 'student/register', { ticket, id: '023-23-0001' })).data.reason).toBe('taken');
    const own = await first.call('POST', 'student/register', { ticket: first.scan.data.ticket, id: '50000002' });
    expect(own.data.reason).toBe('owned');
    await t.teacher.call('POST', 'teacher/unlink', { no: '50000001', reg: '023-23-0001' });
    expect((await second.call('POST', 'student/register', { ticket, id: '50000001' })).data.present).toBe(true);
    expect((await first.call('POST', 'student/present', { ticket: first.scan.data.ticket })).data.reason).toBe('unregistered');
  });

  it('two phones asking for one number at the same moment cannot both have it', async () => {
    const t = await ready();
    const a = await t.phone();
    const b = await t.phone();
    const both = await Promise.all([a, b].map((p) => p.call('POST', 'student/register', { ticket: p.scan.data.ticket, id: '50000003' })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('changes the code and refuses old or made-up ones', async () => {
    const t = await ready();
    const old = (await t.read()).token;
    t.clock.now += ROTATE;
    expect((await t.read()).token).not.toBe(old);
    t.clock.now += ROTATE;
    const p = t.visitor();
    expect((await p.call('POST', 'student/scan', { token: old })).status).toBe(200);
    t.clock.now += ROTATE;
    expect((await p.call('POST', 'student/scan', { token: old })).status).toBe(410);
    const [id, window] = old.split('.');
    expect((await p.call('POST', 'student/scan', { token: `${id}.${+window + 3}.AAAAAAAAAAAA` })).status).toBe(400);
  });

  it('lets a ticket last three minutes and six guesses', async () => {
    const t = await ready();
    const p = await t.phone();
    const ticket = p.scan.data.ticket;
    for (let i = 0; i < 6; i++) expect((await p.call('POST', 'student/lookup', { ticket, id: `999${i}` })).status).toBe(404);
    expect((await p.call('POST', 'student/lookup', { ticket, id: '50000001' })).status).toBe(429);
    const q = await t.phone();
    t.clock.now += 3 * 60_000 + 1;
    expect((await q.call('POST', 'student/register', { ticket: q.scan.data.ticket, id: '50000001' })).status).toBe(410);
    expect((await q.call('POST', 'student/register', { ticket: `${ticket.slice(0, -2)}xx`, id: '50000001' })).status).toBe(400);
  });

  it('stops at closing time, keeps a removed mark removed, and closes forgotten sessions', async () => {
    const t = await ready();
    const p = await t.phone('50000001');
    await t.teacher.call('POST', `teacher/sessions/${t.session}/mark`, { no: '50000001', present: false });
    const rescan = await p.call('POST', 'student/scan', { token: (await t.read()).token });
    expect(rescan.data.removed).toBe(true);
    expect((await p.call('POST', 'student/present', { ticket: rescan.data.ticket })).data.reason).toBe('removed');
    t.clock.now += 6 * 3600_000 + 1000;
    expect((await t.teacher.call('POST', 'login', { passcode: PASS })).status).toBe(200);
    expect((await t.read()).ended).toBeTruthy();
  });

  it('refuses a phone whose owner is not in the class', async () => {
    const t = await ready();
    const p = await t.phone('50000001');
    await t.teacher.call('PUT', 'teacher/classes', { classes: [{ id: 'db', name: 'Databases', students: [students[3]] }] });
    const other = (await t.teacher.call('POST', 'teacher/sessions', { class: 'db', date: '2026-09-07' })).data;
    const scan = await p.call('POST', 'student/scan', { token: other.token });
    expect(scan.data.me).toEqual({ name: 'Sample 1', listed: false });
    // Starting the second class closed the first.
    expect((await t.read()).ended).toBeTruthy();
  });

  it('accepts only JSON, so another website cannot act for the teacher', async () => {
    const handle = createApp({ query: () => [{ v: 'x' }], passcode: () => PASS });
    const r = await handle(new Request('https://class.example/api/login', { method: 'POST', body: 'passcode=x' }));
    expect(r.status).toBe(415);
  });
});

describe('what the teacher’s pages show', () => {
  const overview = async (t: Awaited<ReturnType<typeof ready>>) => (await t.teacher.call('GET', 'teacher/overview')).data;

  it('counts attendance while open and after it closes', async () => {
    const t = await ready();
    await t.phone('50000002');
    expect((await overview(t)).sessions[0]).toMatchObject({ id: t.session, present: 1, total: 4, ended: null, sap: null });
    await t.teacher.call('POST', `teacher/sessions/${t.session}/end`, {});
    expect((await overview(t)).sessions[0]).toMatchObject({ present: 1, total: 4 });
    await t.teacher.call('POST', `teacher/sessions/${t.session}/mark`, { no: '50000001', present: true });
    expect((await overview(t)).sessions[0]).toMatchObject({ present: 2, total: 4 });
    await t.teacher.call('PUT', 'teacher/classes', { classes: [{ id: 'se', students: students.slice(0, 3) }] });
    expect((await overview(t)).sessions[0]).toMatchObject({ present: 2, total: 3 });
  });

  it('keeps the time a student scanned', async () => {
    const t = await ready();
    t.clock.now += 5000;
    const scanned = t.clock.now;
    await t.phone('50000002');
    t.clock.now += 60_000;
    await t.teacher.call('POST', `teacher/sessions/${t.session}/mark`, { no: '50000002', present: true });
    const who = (await t.read()).students.find((x: any) => x.no === '50000002');
    expect(who).toMatchObject({ present: true, at: scanned, how: 'scan' });
  });

  it('remembers what is in SAP until the marks change', async () => {
    const t = await ready();
    const sap = (done: boolean) => t.teacher.call('POST', `teacher/sessions/${t.session}/sap`, { done });
    const mark = (present: boolean) => t.teacher.call('POST', `teacher/sessions/${t.session}/mark`, { no: '50000001', present });
    expect((await sap(true)).status).toBe(409);
    await t.teacher.call('POST', `teacher/sessions/${t.session}/end`, {});
    expect((await sap(true)).data.sap).toBe(t.clock.now);
    expect((await t.teacher.call('GET', 'teacher/state')).data.sessions[0].sap).toBe(t.clock.now);
    expect((await sap(false)).data.sap).toBeNull();
    await sap(true);
    // Asking for what is already so changes nothing.
    expect((await mark(false)).data.sap).not.toBeNull();
    expect((await mark(true)).data.sap).toBeNull();
    await sap(true);
    expect((await t.teacher.call('POST', `teacher/sessions/${t.session}/reopen`, {})).data.sap).toBeNull();
  });

  it('shows how often each student came, and whose phone is registered', async () => {
    const t = await ready();
    await t.phone('50000001');
    await t.teacher.call('POST', `teacher/sessions/${t.session}/end`, {});
    const detail = (await t.teacher.call('GET', 'teacher/classes/se')).data;
    expect(detail.taken).toBe(1);
    expect(detail.students.map((x: any) => [x.attended, x.phone])).toEqual([[1, true], [0, false], [0, false], [0, false]]);
  });

  it('notes classes that were not held, and forgets them with the class', async () => {
    const t = await ready();
    const skip = { class: 'se', date: '2026-09-04', start: 540 };
    expect((await t.teacher.call('POST', 'teacher/skip', { ...skip, date: 'friday' })).status).toBe(400);
    await t.teacher.call('POST', 'teacher/skip', skip);
    await t.teacher.call('POST', 'teacher/skip', skip);
    expect((await overview(t)).skipped).toEqual([skip]);
    await t.teacher.call('POST', 'teacher/skip', { ...skip, skip: false });
    expect((await overview(t)).skipped).toEqual([]);
    await t.teacher.call('POST', 'teacher/skip', skip);
    await t.teacher.call('DELETE', 'teacher/classes/se');
    expect(await overview(t)).toEqual({ classes: [], sessions: [], skipped: [] });
  });

  it('is for the teacher only', async () => {
    const v = server().visitor();
    for (const [method, path] of [['GET', 'overview'], ['POST', 'skip'], ['POST', 'sessions/abc/sap'], ['GET', 'classes/se']])
      expect((await v.call(method, `teacher/${path}`, method === 'POST' ? {} : undefined)).status).toBe(401);
  });
});

describe('the closing code', () => {
  it('carries exactly who was present from the page to the app', async () => {
    const t = await ready();
    await t.phone('50000003');
    await t.teacher.call('POST', `teacher/sessions/${t.session}/mark`, { no: '50000001', present: true });
    const done = (await t.teacher.call('POST', `teacher/sessions/${t.session}/end`, {})).data;
    expect(readClosingCode(done.code)).toEqual({
      session: t.session,
      date: '2026-09-07',
      started: done.started,
      classId: 'se',
      name: 'Software Engineering',
      course: 'SE|Class C',
      total: 4,
      present: ['50000001', '50000003'],
      absent: ['50000002', '50000004'],
    });
  });

  it('says who was absent when marks are changed after closing', async () => {
    const t = await ready();
    await t.teacher.call('POST', `teacher/sessions/${t.session}/end`, {});
    const after = (await t.teacher.call('POST', `teacher/sessions/${t.session}/mark`, { no: '50000004', present: true })).data;
    expect(readClosingCode(after.code)).toMatchObject({ present: ['50000004'], absent: ['50000001', '50000002', '50000003'] });
  });

  const numbers = (from: number, n: number) => Array.from({ length: n }, (_, i) => String(from + i));
  const split = (all: string[]) => ({ present: all.filter((_, i) => i % 3), absent: all.filter((_, i) => !(i % 3)) });

  it.each([
    [numbers(52000000, 60)],
    [['023-23-0009', '023-23-0010', '023-23-0111', '023-24-0001']],
    [['20CS001', '20CS002', '20EE001', '7']],
    [['5', '50', '500']],
  ])('carries both lists for %j', (all) => {
    const { present, absent } = split(all);
    const back = readClosingCode(closingCode({ ...result(present), absent, total: all.length }))!;
    expect(back.present).toEqual(present.slice().sort());
    expect(back.absent).toEqual(absent.slice().sort());
  });

  it('carries the absent students when nobody came, or everybody did', () => {
    const all = numbers(52000000, 5);
    const nobody = readClosingCode(closingCode({ ...result([]), absent: all, total: 5 }))!;
    expect([nobody.present, nobody.absent]).toEqual([[], all]);
    const everybody = readClosingCode(closingCode({ ...result(all), absent: [], total: 5 }))!;
    expect([everybody.present, everybody.absent]).toEqual([all, []]);
  });

  it('leaves the absent students out of a code that would be too dense', () => {
    const all = Array.from({ length: 600 }, (_, i) => String(52000000 + i * 7919));
    const { present, absent } = split(all);
    const code = closingCode({ ...result(present.slice(0, 80)), absent: all.slice(80), total: 600 });
    const back = readClosingCode(code)!;
    expect(back.present).toHaveLength(80);
    expect(back.absent).toBeUndefined();
    expect(code.length).toBeLessThan(900);
    expect(absent.length).toBeGreaterThan(0);
  });

  it('refuses a code whose absent list does not add up', () => {
    const all = numbers(52000000, 6);
    const code = closingCode({ ...result(all.slice(0, 3)), absent: all.slice(3), total: 6 });
    expect(readClosingCode(code.replace('"o":6', '"o":9'))).toBeNull();
  });

  const result = (present: string[]) => ({ id: 'abc', date: '2026-09-07', started: 1, class: 'se', name: 'Ünïcode “class”', course: '', total: 200, present });

  it.each([
    [[]],
    [['7']],
    [['023-23-0009', '023-23-0010', '023-23-0111']],
    [['00012', '00007', '10000']],
    [['20CS001', '20CS002', '20EE001']],
    [['5', '50', '500']],
    [['123456789012345678', '123456789012345679']],
    [Array.from({ length: 150 }, (_, i) => String(52000000 + i * 13))],
  ])('survives numbers like %j', (present) => {
    const code = closingCode(result(present));
    expect(/^[\x20-\x7e]*$/.test(code)).toBe(true);
    const back = readClosingCode(code)!;
    expect(back.present).toEqual(present.slice().sort());
    expect(back.name).toBe('Ünïcode “class”');
  });

  it('is short for a normal class', () => {
    expect(closingCode(result(Array.from({ length: 60 }, (_, i) => String(52000000 + i)))).length).toBeLessThan(280);
    const all = Array.from({ length: 60 }, (_, i) => String(52000000 + i));
    const full = closingCode({ ...result(all.slice(0, 40)), absent: all.slice(40), total: 60 });
    expect(full.length).toBeLessThan(320);
  });

  it('is not confused by other codes', () => {
    for (const text of ['https://example.com', 'QCA1:', 'QCA1:{}', 'QCA1:[1]', `${closingCode(result(['12345', '12346'])).slice(0, -8)}`])
      expect(readClosingCode(text)).toBeNull();
  });
});

describe('student lists', () => {
  it('reads rows copied from a spreadsheet, with headings and row numbers', () => {
    const { students, skipped } = parseRoster(
      'S.No\tStudent No\tRegistration Number\tName\n1\t50000001\t023-23-0001\tSample One\n2\t50000002\t023-23-0002\tSample Two',
    );
    expect(students).toEqual([
      { no: '50000001', reg: '023-23-0001', name: 'Sample One' },
      { no: '50000002', reg: '023-23-0002', name: 'Sample Two' },
    ]);
    expect(skipped).toEqual([]);
  });

  it('reads typed lines in either order and says what it left out', () => {
    const { students, skipped } = parseRoster('1. 023-23-0001 Sample One\nSample Two, 50000002\n\njust words\n023-23-0001 Repeat');
    expect(students).toEqual([
      { no: '023-23-0001', reg: '', name: 'Sample One' },
      { no: '50000002', reg: '', name: 'Sample Two' },
    ]);
    expect(skipped).toEqual(['just words', '023-23-0001 Repeat']);
  });
});

describe('classes from a timetable', () => {
  it('makes one class for each subject and group, with every time it meets', () => {
    const t = sampleTimetable();
    const teacher = t.teachers[0];
    const classes = classesFor(t, { kind: 'teacher', name: teacher });
    expect(classes.length).toBeGreaterThan(0);
    expect(new Set(classes.map((c) => c.id)).size).toBe(classes.length);
    expect(classes.flatMap((c) => c.slots).length).toBeGreaterThanOrEqual(classes.length);
    expect(classes.every((c) => c.name && c.slots.every((s) => s.end > s.start))).toBe(true);
  });

  it('gives a class the same id whatever the order and spacing', () => {
    expect(classId('Databases', ['B', 'A'])).toBe(classId(' databases ', ['A', 'B']));
    expect(classId('Databases', ['A'])).not.toBe(classId('Databases', ['B']));
    expect(classId('Databases', ['A'])).toMatch(/^[a-z0-9]{2,40}$/);
  });
});

describe('filling SAP from a result', () => {
  const rows = [1, 2, 3, 4].map((n) => ({ no: `5000000${n}`, reg: `023-23-000${n}`, name: `Sample ${n}` }));

  it('marks absent everyone who did not check in', () => {
    const f = fillFrom(['50000001', '50000003'], rows, rows);
    expect(f).toEqual({ absent: ['50000002', '50000004'], present: 2, strangers: [], unlisted: [], same: true });
  });

  it('matches a list that used registration numbers, with or without knowing it', () => {
    const sent = rows.map((r) => ({ no: r.reg.replace(/-/g, ' '), reg: '', name: r.name }));
    expect(fillFrom([sent[1].no], sent, rows).absent).toEqual(['50000001', '50000003', '50000004']);
    expect(fillFrom(['023-23-0002'], undefined, rows)).toMatchObject({ present: 1, unlisted: [] });
  });

  it('matches SAP’s student number through the list the class page had', () => {
    const sapWithoutReg = rows.map((r) => ({ ...r, no: r.reg, reg: '' }));
    expect(fillFrom(['50000004'], rows, sapWithoutReg).absent).toEqual(sapWithoutReg.slice(0, 3).map((r) => r.no));
  });

  it('points out strangers and students who were never on the list', () => {
    const f = fillFrom(['50000001', '99999999'], rows.slice(0, 3), rows);
    expect(f.strangers).toEqual(['99999999']);
    expect(f.unlisted.map((r) => r.no)).toEqual(['50000004']);
    expect(f.same).toBe(true);
  });

  it('refuses a result that belongs to another class', () => {
    expect(fillFrom(['1111', '2222', '50000001'], undefined, rows).same).toBe(false);
    expect(fillFrom([], rows, rows)).toMatchObject({ same: true, present: 0 });
    expect(fillFrom(['50000001'], rows, []).same).toBe(false);
  });

  it('names an SAP class by its event and module', () => {
    expect(courseName('XYZ100|Software Engineering SEC A')).toBe('Software Engineering SEC A, XYZ100');
    expect(courseName('|Lab')).toBe('Lab');
  });
});
