// Every rule of the class page: sign-in, classes, the changing QR code, student
// phones and results (quizzes are in quiz.js). Nothing here is specific to Cloudflare, so the main
// project's tests run it with plain Node.

import { createQuizzes } from './quiz.js';

/** The code on the screen changes this often. */
export const ROTATE = 10_000;
/** Older codes still accepted, so a code works for 20 to 30 seconds. */
const OLD_CODES = 2;
/** Time a student has, after scanning, to register and tap "I'm here". */
const TICKET = 3 * 60_000;
const TEACHER_HOURS = 12;
const OPEN_LIMIT = 6 * 3600_000;
const HISTORY = 200 * 86400_000;
const PHONE_DAYS = 400; // the longest a browser keeps a cookie
/** How long a code for connecting the teacher's phone works, and then waits to be allowed. */
export const PAIR_LIFE = 3 * 60_000;
const TRIES = 6;
const WRONG_PASSCODES = 20;
export const PASSCODE_LENGTH = 8;

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
  `CREATE TABLE IF NOT EXISTS classes (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, detail TEXT NOT NULL, course TEXT NOT NULL,
    slots TEXT NOT NULL, students TEXT NOT NULL, timetable INTEGER NOT NULL, updated INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY, class TEXT NOT NULL, date TEXT NOT NULL, started INTEGER NOT NULL, ended INTEGER)`,
  // The screen in class asks every few seconds; these keep that from reading every old session.
  'CREATE INDEX IF NOT EXISTS sessions_open ON sessions (ended, started)',
  'CREATE INDEX IF NOT EXISTS sessions_started ON sessions (started)',
  `CREATE TABLE IF NOT EXISTS marks (
    session TEXT NOT NULL, no TEXT NOT NULL, at INTEGER NOT NULL, how TEXT NOT NULL, PRIMARY KEY (session, no))`,
  `CREATE TABLE IF NOT EXISTS phones (
    device TEXT PRIMARY KEY, a TEXT NOT NULL, b TEXT NOT NULL, name TEXT NOT NULL, at INTEGER NOT NULL)`,
  // Counts of closed attendance, so the history does not reread every mark.
  'CREATE TABLE IF NOT EXISTS tally (session TEXT PRIMARY KEY, present INTEGER NOT NULL, total INTEGER NOT NULL)',
  // Attendance the teacher has entered in SAP.
  'CREATE TABLE IF NOT EXISTS sap (session TEXT PRIMARY KEY, at INTEGER NOT NULL)',
  // Timetabled classes that were not held.
  `CREATE TABLE IF NOT EXISTS skipped (
    class TEXT NOT NULL, date TEXT NOT NULL, start INTEGER NOT NULL, PRIMARY KEY (class, date, start))`,
  // A teacher's phone being connected by scanning a code. `allowed`: 0 not yet, 1 yes, -1 no, 2 done.
  `CREATE TABLE IF NOT EXISTS pairs (
    id TEXT PRIMARY KEY, code TEXT NOT NULL, claim TEXT NOT NULL, number TEXT NOT NULL, allowed INTEGER NOT NULL,
    until INTEGER NOT NULL)`,
];

class Refusal extends Error {
  constructor(status, message, reason) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}
const refuse = (status, message, reason) => {
  throw new Refusal(status, message, reason);
};

/** "023-23-0123" and "023 23 0123" are the same number. */
export const plain = (id) => String(id ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

const idsOf = (s) => [plain(s.no), plain(s.reg)].filter(Boolean);
const sameStudent = (student, ids) => idsOf(student).some((id) => ids.includes(id));

const text = (value, max) =>
  String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .slice(0, max);

function cleanStudents(list) {
  if (!Array.isArray(list)) refuse(400, 'The student list is not a list.');
  if (list.length > 600) refuse(400, 'A class can have at most 600 students.');
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    // Commas separate the numbers inside the closing code.
    const no = text(raw?.no, 30).replace(/,/g, '');
    const reg = text(raw?.reg, 30).replace(/,/g, '');
    const ids = idsOf({ no, reg });
    if (!plain(no) || ids.some((id) => seen.has(id))) continue;
    ids.forEach((id) => seen.add(id));
    out.push({ no, reg, name: text(raw?.name, 80) || no });
  }
  return out;
}

function cleanSlots(list) {
  if (!Array.isArray(list)) return [];
  const minute = (n) => Number.isInteger(n) && n >= 0 && n <= 1440;
  return list
    .slice(0, 40)
    .filter((s) => Number.isInteger(s?.day) && s.day >= 0 && s.day <= 6 && minute(s.start) && minute(s.end) && s.start < s.end)
    .map((s) => ({ day: s.day, start: s.start, end: s.end, room: text(s.room, 60) }));
}

const base64url = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

const random = (n) => base64url(crypto.getRandomValues(new Uint8Array(n)));

/** Compares two strings without giving away where they differ. */
function same(a, b) {
  let wrong = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) wrong |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0);
  return wrong === 0;
}

/** Past this many characters the code gets hard to scan, so it only says who was present. */
const FULL_CODE = 900;

/**
 * The text of the closing QR code: who was present (`present`) and, when there
 * is room, who was not (`absent`). A smaller code is easier to scan, so the
 * beginning the numbers share is written once and, when what is left is all
 * digits, only the step from each number to the next.
 */
export function closingCode(r) {
  const present = r.present.slice().sort();
  const absent = r.absent?.slice().sort() ?? [];
  const all = present.concat(absent);
  let prefix = all.length > 1 ? all[0] : '';
  while (!all.every((no) => no.startsWith(prefix))) prefix = prefix.slice(0, -1);
  const width = all[0]?.length - prefix.length || 0;
  // Up to 15 digits stay exact as a number.
  const digits =
    width > 0 && width <= 15 && all.every((no) => no.length === prefix.length + width && /^\d+$/.test(no.slice(prefix.length)));
  const pack = (list) => {
    let rest = list.map((no) => no.slice(prefix.length));
    if (digits) rest = rest.map((x, i) => (Number(x) - (i ? Number(rest[i - 1]) : 0)).toString(36));
    return rest.join(digits ? '.' : ',');
  };
  const write = (missing) => {
    const json = JSON.stringify({
      s: r.id,
      d: r.date,
      t: r.started,
      c: r.class,
      n: r.name,
      k: r.course,
      o: r.total,
      p: prefix,
      w: digits ? width : 0,
      a: pack(present),
      x: present.length,
      ...(missing === undefined ? {} : { m: missing }),
    });
    // Plain characters only, so every QR reader gets the same text back.
    return 'QCA1:' + json.replace(/[\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  };
  if (r.absent && present.length + absent.length === r.total) {
    const full = write(pack(absent));
    if (full.length <= FULL_CODE) return full;
  }
  return write();
}

/**
 * @param query runs one SQL statement and returns its rows
 * @param passcode the teacher's passcode, set as a secret in Cloudflare
 * @param transaction runs several writes as one
 */
export function createApp({ query, passcode, now = Date.now, transaction = (run) => run() }) {
  for (const statement of SCHEMA) query(statement);
  const one = (sql, ...values) => query(sql, ...values)[0] ?? null;

  let secret = one("SELECT v FROM meta WHERE k = 'secret'")?.v;
  if (!secret) {
    secret = random(32);
    query("INSERT INTO meta (k, v) VALUES ('secret', ?)", secret);
  }

  let key;
  async function sign(value, length = 22) {
    key ??= await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
      'sign',
    ]);
    const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
    return base64url(new Uint8Array(mac)).slice(0, length);
  }

  // ---------- the teacher ----------

  const current = () => String(passcode() ?? '').trim();
  const ready = () => current().length >= PASSCODE_LENGTH;
  const needPasscode = () => {
    if (!ready())
      refuse(
        503,
        `Add a secret named TEACHER_PASSCODE, at least ${PASSCODE_LENGTH} characters long, in this Worker’s settings in Cloudflare.`,
        'setup',
      );
  };

  /** Changing the passcode signs every browser and phone out. */
  const pass = async (kind, stamp) => `${kind}.${stamp}.${await sign(`${kind}|${stamp}|${await sign('pass|' + current())}`)}`;

  async function isTeacher(request) {
    if (!ready()) return false;
    const header = request.headers.get('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : cookie(request, 'qa_teacher');
    const [kind, stamp] = String(token ?? '').split('.');
    if (kind !== (header ? 'app' : 'web') || !/^\d+$/.test(stamp)) return false;
    if (kind === 'web' && +stamp < now()) return false;
    return same(token, await pass(kind, stamp));
  }

  const wrong = new Map();
  async function checkPasscode(request, given) {
    needPasscode();
    const from = request.headers.get('cf-connecting-ip') ?? '';
    let tally = wrong.get(from);
    if (!tally || now() - tally.since > 600_000) tally = { count: 0, since: now() };
    if (tally.count >= WRONG_PASSCODES) refuse(429, 'Too many wrong passcodes. Wait ten minutes.');
    if (!same(await sign('pass|' + String(given ?? '').trim()), await sign('pass|' + current()))) {
      tally.count++;
      wrong.set(from, tally);
      refuse(401, 'That passcode is not right.', 'passcode');
    }
    wrong.delete(from);
  }

  // ---------- classes ----------

  const classRow = (id) => {
    const row = one('SELECT * FROM classes WHERE id = ?', id);
    return row && { ...row, slots: JSON.parse(row.slots), students: JSON.parse(row.students) };
  };
  const needClass = (id) => classRow(id) ?? refuse(404, 'That class is no longer here.');

  function saveClasses(body) {
    const list = body.classes;
    if (!Array.isArray(list) || list.length > 80) refuse(400, 'Send between 0 and 80 classes.');
    const fromTimetable = body.timetable === true;
    transaction(() => {
      const sent = new Set();
      for (const raw of list) {
        const id = String(raw?.id ?? '');
        if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) refuse(400, 'A class has no usable id.');
        sent.add(id);
        const old = classRow(id);
        const students = raw.students === undefined ? null : cleanStudents(raw.students);
        const next = {
          name: raw.name === undefined ? (old?.name ?? '') : text(raw.name, 120),
          detail: raw.detail === undefined ? (old?.detail ?? '') : text(raw.detail, 160),
          course: raw.course === undefined || raw.course === '' ? (old?.course ?? '') : text(raw.course, 200),
          slots: raw.slots === undefined ? (old?.slots ?? []) : cleanSlots(raw.slots),
          // An empty list never wipes the one that is there; use "clear" for that.
          students: students && (students.length || raw.clear === true) ? students : (old?.students ?? []),
        };
        if (!next.name) refuse(400, 'Every class needs a name.');
        query(
          `INSERT OR REPLACE INTO classes (id, name, detail, course, slots, students, timetable, updated)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          id,
          next.name,
          next.detail,
          next.course,
          JSON.stringify(next.slots),
          JSON.stringify(next.students),
          fromTimetable || old?.timetable ? 1 : 0,
          now(),
        );
        if (students) query('DELETE FROM tally WHERE session IN (SELECT id FROM sessions WHERE class = ?)', id);
      }
      // A new timetable takes classes that are no longer in it off the week.
      if (fromTimetable && sent.size)
        for (const { id } of query('SELECT id FROM classes WHERE timetable = 1'))
          if (!sent.has(id)) query("UPDATE classes SET slots = '[]' WHERE id = ?", id);
      if (query('SELECT id FROM classes').length > 120) refuse(400, 'Delete some old classes first.');
    });
  }

  // ---------- sessions ----------

  function closeOld() {
    query('UPDATE sessions SET ended = started + ? WHERE ended IS NULL AND started < ?', OPEN_LIMIT, now() - OPEN_LIMIT);
  }
  const sessionRow = (id) => (closeOld(), one('SELECT * FROM sessions WHERE id = ?', id));
  const needSession = (id) => sessionRow(id) ?? refuse(404, 'That attendance is no longer here.');

  const counts = (session, klass) => {
    const on = new Set((klass?.students ?? []).map((x) => x.no));
    const marks = query("SELECT no FROM marks WHERE session = ? AND how != 'removed'", session);
    return { present: marks.filter((m) => on.has(m.no)).length, total: on.size };
  };
  const sapAt = (session) => one('SELECT at FROM sap WHERE session = ?', session)?.at ?? null;

  const summary = (s) => {
    const k = classRow(s.class);
    return {
      ...s,
      name: k?.name ?? '',
      detail: k?.detail ?? '',
      course: k?.course ?? '',
      ...counts(s.id, k),
      sap: sapAt(s.id),
    };
  };

  const allClasses = () =>
    query('SELECT id FROM classes ORDER BY name, detail').map(({ id }) => classRow(id));
  const brief = (k) => ({
    id: k.id,
    name: k.name,
    detail: k.detail,
    course: k.course,
    slots: k.slots,
    count: k.students.length,
    updated: k.updated,
  });

  /** Everything the teacher's pages show: the classes and all attendance kept. */
  function overview() {
    closeOld();
    const classes = allClasses();
    const byId = new Map(classes.map((k) => [k.id, k]));
    const sessions = query(
      `SELECT s.id, s.class, s.date, s.started, s.ended, t.present, t.total, p.at AS sap
       FROM sessions s LEFT JOIN tally t ON t.session = s.id LEFT JOIN sap p ON p.session = s.id
       ORDER BY s.started DESC LIMIT 800`,
    ).map((s) => {
      if (s.ended && s.present != null) return s;
      const fresh = counts(s.id, byId.get(s.class));
      if (s.ended) query('INSERT OR REPLACE INTO tally (session, present, total) VALUES (?, ?, ?)', s.id, fresh.present, fresh.total);
      return { ...s, ...fresh };
    });
    return { classes: classes.map(brief), sessions, skipped: query('SELECT class, date, start FROM skipped') };
  }

  /** One class, with how often each student has been present. */
  function classDetail(id) {
    closeOld();
    const k = needClass(id);
    const held = query('SELECT a, b FROM phones').flatMap((p) => [p.a, p.b]).filter(Boolean);
    const attended = new Map(
      query(
        `SELECT m.no AS no, COUNT(*) AS n FROM sessions s JOIN marks m ON m.session = s.id
         WHERE s.class = ? AND s.ended IS NOT NULL AND m.how != 'removed' GROUP BY m.no`,
        id,
      ).map((r) => [r.no, r.n]),
    );
    return {
      ...brief(k),
      taken: one('SELECT COUNT(*) AS n FROM sessions WHERE class = ? AND ended IS NOT NULL', id).n,
      students: k.students.map((s) => ({ ...s, phone: sameStudent(s, held), attended: attended.get(s.no) ?? 0 })),
    };
  }

  async function live(s) {
    const k = needClass(s.class);
    const marks = new Map(query('SELECT no, at, how FROM marks WHERE session = ?', s.id).map((m) => [m.no, m]));
    const students = k.students.map((x) => {
      const m = marks.get(x.no);
      const here = !!m && m.how !== 'removed';
      return { no: x.no, reg: x.reg, name: x.name, present: here, at: here ? m.at : null, how: here ? m.how : null };
    });
    const present = students.filter((x) => x.present);
    const out = {
      id: s.id,
      class: s.class,
      date: s.date,
      started: s.started,
      ended: s.ended,
      name: k.name,
      detail: k.detail,
      course: k.course,
      total: students.length,
      present: present.length,
      students,
      sap: sapAt(s.id),
    };
    const numbers = (here) => students.filter((x) => x.present === here).map((x) => x.no);
    if (s.ended) out.code = closingCode({ ...out, present: numbers(true), absent: numbers(false) });
    else {
      const t = now();
      const window = Math.floor(t / ROTATE);
      out.token = `${s.id}.${window}.${await sign(`code|${s.id}|${window}`, 12)}`;
      out.next = (window + 1) * ROTATE - t;
    }
    return out;
  }

  function start(body) {
    const k = needClass(String(body.class ?? ''));
    const date = String(body.date ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) refuse(400, 'The date is missing.');
    if (!k.students.length) refuse(409, 'Add this class’s student list first.', 'students');
    return transaction(() => {
      closeOld();
      const open = one('SELECT * FROM sessions WHERE ended IS NULL AND class = ? AND date = ?', k.id, date);
      if (open) return open;
      // The teacher is in one room at a time.
      query('UPDATE sessions SET ended = ? WHERE ended IS NULL', now());
      for (const { id } of query('SELECT id FROM sessions WHERE started < ?', now() - HISTORY)) remove(id);
      const id = random(9);
      query('INSERT INTO sessions (id, class, date, started, ended) VALUES (?, ?, ?, ?, NULL)', id, k.id, date, now());
      return one('SELECT * FROM sessions WHERE id = ?', id);
    });
  }

  function remove(id) {
    for (const table of ['marks', 'tally', 'sap']) query(`DELETE FROM ${table} WHERE session = ?`, id);
    query('DELETE FROM sessions WHERE id = ?', id);
  }

  /** The marks changed: counts are stale and SAP no longer matches. */
  function changed(id) {
    query('DELETE FROM tally WHERE session = ?', id);
    query('DELETE FROM sap WHERE session = ?', id);
  }

  // ---------- connecting the teacher's phone ----------

  // The code is on the computer's screen, which a class may be able to see, so
  // scanning it is not enough: the teacher allows the phone on the computer,
  // after seeing that both show the same number. It works for one phone, once.

  async function newPair(origin) {
    const id = random(9);
    const code = random(18);
    const hash = await sign(`pair|${code}`);
    transaction(() => {
      // One code at a time.
      query('DELETE FROM pairs');
      query('INSERT INTO pairs (id, code, claim, number, allowed, until) VALUES (?, ?, ?, ?, 0, ?)', id, hash, '', '', now() + PAIR_LIFE);
    });
    return { id, text: `PUP1:${JSON.stringify({ u: origin, c: code })}` };
  }

  /** What the computer's page shows about a code. */
  function pairState(id) {
    const p = one('SELECT * FROM pairs WHERE id = ?', id);
    if (!p || (p.allowed !== 2 && p.until < now())) return { state: 'expired' };
    if (p.allowed === 2) return { state: 'connected' };
    if (p.allowed === 1) return { state: 'allowed' };
    if (p.allowed === -1) return { state: 'refused' };
    return p.claim ? { state: 'asking', number: p.number } : { state: 'waiting' };
  }

  function allowPair(id, body) {
    const p = one('SELECT * FROM pairs WHERE id = ?', id);
    // The number says which phone the teacher was looking at when they answered.
    if (p && p.claim && p.allowed === 0 && p.until >= now() && body.number === p.number)
      query('UPDATE pairs SET allowed = ?, until = ? WHERE id = ?', body.allow === true ? 1 : -1, now() + PAIR_LIFE, id);
    return pairState(id);
  }

  /** The phone's side: first it takes the code, then it asks until it is allowed. */
  async function pairPhone(body) {
    needPasscode();
    const hash = await sign(`pair|${String(body.code ?? '')}`);
    const claim = body.claim ? String(body.claim) : '';
    const claimed = claim ? await sign(`claim|${claim}`) : '';
    const fresh = random(18);
    const freshHash = await sign(`claim|${fresh}`);
    // No awaiting from here until the row is written, so one code serves one phone.
    const p = one('SELECT * FROM pairs WHERE code = ?', hash);
    if (!p || p.until < now()) refuse(410, 'That code has run out. Show a new one on the computer.', 'expired');
    const used = () => refuse(409, 'That code has already been scanned. Show a new one on the computer.', 'used');
    if (!claim) {
      if (p.claim) used();
      const number = String(10 + (crypto.getRandomValues(new Uint32Array(1))[0] % 90));
      query('UPDATE pairs SET claim = ?, number = ?, until = ? WHERE id = ?', freshHash, number, now() + PAIR_LIFE, p.id);
      return reply({ claim: fresh, number });
    }
    if (!same(claimed, p.claim) || p.allowed === 2) used();
    if (p.allowed === -1) refuse(403, 'The computer did not allow this phone.', 'refused');
    if (p.allowed === 0) return reply({ waiting: true });
    query('UPDATE pairs SET allowed = 2 WHERE id = ?', p.id);
    return reply({ token: await pass('app', now()) });
  }

  // ---------- students ----------

  const tries = new Map();

  async function readCode(token) {
    const [id, window, mac] = String(token ?? '').split('.');
    const fresh = Math.floor(now() / ROTATE) - Number(window);
    if (!mac || !/^\d+$/.test(window) || !same(mac, await sign(`code|${id}|${window}`, 12)))
      refuse(400, 'That is not a class code. Scan the one on the screen.', 'expired');
    if (fresh > OLD_CODES || fresh < -1) refuse(410, 'That code has expired. Scan the one on the screen now.', 'expired');
    return id;
  }

  async function readTicket(ticket) {
    const [id, until, nonce, mac] = String(ticket ?? '').split('.');
    if (!mac || !same(mac, await sign(`ticket|${id}|${until}|${nonce}`))) refuse(400, 'Scan the code on the screen again.', 'expired');
    if (+until < now()) refuse(410, 'You took a while. Scan the code on the screen again.', 'expired');
    return { id, nonce };
  }

  const openSession = (id) => {
    const s = sessionRow(id);
    if (!s || s.ended) refuse(410, 'Attendance for this class has closed.', 'closed');
    return s;
  };

  const phoneId = async (request) => {
    const value = cookie(request, 'qa_phone');
    return value && /^[A-Za-z0-9_-]{20,60}$/.test(value) ? { value, hash: await sign('phone|' + value) } : null;
  };
  const owner = (phone) => (phone ? one('SELECT * FROM phones WHERE device = ?', phone.hash) : null);
  const mine = (klass, row) => klass.students.find((s) => sameStudent(s, [row.a, row.b].filter(Boolean)));
  const markOf = (session, no) => one('SELECT * FROM marks WHERE session = ? AND no = ?', session, no);

  /** What the student's page shows once we know which phone this is. */
  function greeting(s, klass, row) {
    if (!row) return { me: null };
    const student = mine(klass, row);
    if (!student) return { me: { name: row.name, listed: false } };
    const mark = markOf(s.id, student.no);
    return {
      me: { name: student.name, no: student.no, listed: true },
      present: !!mark && mark.how !== 'removed',
      removed: mark?.how === 'removed',
      at: mark?.at ?? null,
    };
  }

  function markPresent(s, student) {
    const mark = markOf(s.id, student.no);
    if (mark?.how === 'removed') refuse(409, 'Your teacher removed your mark for this class. Speak to them.', 'removed');
    if (!mark) query("INSERT INTO marks (session, no, at, how) VALUES (?, ?, ?, 'scan')", s.id, student.no, now());
    return { me: { name: student.name, no: student.no, listed: true }, present: true, at: mark?.at ?? now() };
  }

  function findByNumber(klass, id, nonce) {
    const count = (tries.get(nonce) ?? 0) + 1;
    if (tries.size > 5000) tries.clear();
    tries.set(nonce, count);
    if (count > TRIES) refuse(429, 'Too many tries. Scan the code on the screen again.', 'expired');
    const wanted = plain(id);
    const student = wanted && klass.students.find((s) => sameStudent(s, [wanted]));
    return student || refuse(404, 'That number is not on this class’s list. Check it and try again.', 'unknown');
  }

  function claimable(student, phone) {
    const ids = idsOf(student);
    const held = query('SELECT * FROM phones').find((p) => [p.a, p.b].some((x) => x && ids.includes(x)));
    if (held && held.device !== phone?.hash)
      refuse(409, 'That number is already registered on another phone. Your teacher can reset it.', 'taken');
    const own = owner(phone);
    if (own && !sameStudent(student, [own.a, own.b].filter(Boolean)))
      refuse(409, `This phone is registered to ${own.name}.`, 'owned');
  }

  const keepPhone = (value, secure) => setCookie('qa_phone', value, PHONE_DAYS * 86400, 'Lax', secure);
  const newPhone = async () => {
    const value = random(24);
    return { value, hash: await sign('phone|' + value) };
  };
  const register = (device, student) =>
    query(
      'INSERT OR REPLACE INTO phones (device, a, b, name, at) VALUES (?, ?, ?, ?, ?)',
      device.hash,
      plain(student.no),
      plain(student.reg),
      student.name,
      now(),
    );

  async function student(action, request, body, secure) {
    const phone = await phoneId(request);
    const keep = (value) => keepPhone(value, secure);

    if (action === 'scan') {
      const id = await readCode(body.token);
      const until = now() + TICKET;
      const nonce = random(9);
      const ticket = `${id}.${until}.${nonce}.${await sign(`ticket|${id}|${until}|${nonce}`)}`;
      const s = openSession(id);
      const klass = needClass(s.class);
      const row = owner(phone);
      return reply(
        { ticket, class: { name: klass.name, detail: klass.detail }, ...greeting(s, klass, row) },
        200,
        row ? keep(phone.value) : null,
      );
    }

    const { id, nonce } = await readTicket(body.ticket);
    // A new phone gets its number now; it is only remembered if registering works.
    const device = phone ?? (await newPhone());
    // No awaiting from here on, so two phones cannot claim one number at once.
    const s = openSession(id);
    const klass = needClass(s.class);

    if (action === 'present') {
      const row = owner(phone) ?? refuse(409, 'This phone is not registered yet.', 'unregistered');
      const found = mine(klass, row) ?? refuse(409, 'You are not on this class’s list. Tell your teacher.', 'unlisted');
      return reply(markPresent(s, found), 200, keep(phone.value));
    }

    if (action === 'lookup' || action === 'register') {
      const found = findByNumber(klass, body.id, nonce);
      claimable(found, phone);
      if (action === 'lookup') return reply({ name: found.name, no: found.no });
      return transaction(() => {
        register(device, found);
        // Registering is kept even if this class's mark was removed.
        const mark = markOf(s.id, found.no);
        const result = mark?.how === 'removed' ? greeting(s, klass, owner(device)) : markPresent(s, found);
        return reply(result, 200, keep(device.value));
      });
    }
    return refuse(404, 'Not found.');
  }

  // ---------- quizzes ----------

  const quizzes = createQuizzes({
    query,
    transaction,
    now,
    sign,
    random,
    same,
    refuse,
    reply,
    picture,
    text,
    classRow,
    needClass,
    rotate: ROTATE,
    oldCodes: OLD_CODES,
    people: { phoneId, owner, mine, findByNumber, claimable, register, newPhone, keep: keepPhone },
  });

  // ---------- requests ----------

  async function route(request) {
    const url = new URL(request.url);
    const secure = url.protocol === 'https:';
    const path = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
    const method = request.method;

    let body = {};
    if (method === 'POST' || method === 'PUT') {
      // Other websites cannot send this type without asking first.
      if (!(request.headers.get('content-type') ?? '').startsWith('application/json')) refuse(415, 'Send JSON.');
      const raw = await request.text();
      if (raw.length > 1_500_000) refuse(413, 'That is too much at once.');
      try {
        body = JSON.parse(raw || '{}') ?? {};
      } catch {
        refuse(400, 'That was not valid JSON.');
      }
    }

    const [area, a, b] = path;
    if (area === 'info' && method === 'GET') return reply({ app: 'qr-attendance', version: 1, ready: ready() });
    if (area === 'student' && method === 'POST') {
      if (a === 'quiz') return quizzes.student(b, request, body, secure);
      if (a === 'marks') return quizzes.student('marks', request, body, secure);
      return student(a, request, body, secure);
    }
    if (area === 'login' && method === 'POST') {
      await checkPasscode(request, body.passcode);
      const token = await pass('web', now() + TEACHER_HOURS * 3600_000);
      return reply({ ok: true }, 200, setCookie('qa_teacher', token, TEACHER_HOURS * 3600, 'Strict', secure));
    }
    if (area === 'logout' && method === 'POST') return reply({ ok: true }, 200, setCookie('qa_teacher', '', 0, 'Strict', secure));
    if (area === 'link' && method === 'POST') {
      await checkPasscode(request, body.passcode);
      return reply({ token: await pass('app', now()) });
    }
    if (area === 'pair' && method === 'POST') return pairPhone(body);
    if (area !== 'teacher') refuse(404, 'Not found.');

    needPasscode();
    if (!(await isTeacher(request))) refuse(401, 'Sign in with the teacher passcode.', 'signin');
    // Photos whose week is up go the next time the teacher or a student turns up.
    quizzes.sweep();

    if (a === 'quizzes') return quizzes.teacher(method, path.slice(2), body);

    if (a === 'state' && method === 'GET') {
      closeOld();
      const sessions = query('SELECT * FROM sessions ORDER BY started DESC LIMIT 40').map(summary);
      return reply({ classes: allClasses().map(brief), sessions });
    }
    if (a === 'overview' && method === 'GET') return reply(overview());
    if (a === 'pair') {
      if (!b && method === 'POST') return reply(await newPair(url.origin));
      if (b && method === 'GET') return reply(pairState(b));
      if (b && method === 'POST') return reply(allowPair(b, body));
    }
    if (a === 'skip' && method === 'POST') {
      const k = needClass(String(body.class ?? ''));
      const date = String(body.date ?? '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isInteger(body.start)) refuse(400, 'Which class?');
      if (body.skip === false) query('DELETE FROM skipped WHERE class = ? AND date = ? AND start = ?', k.id, date, body.start);
      else query('INSERT OR REPLACE INTO skipped (class, date, start) VALUES (?, ?, ?)', k.id, date, body.start);
      return reply({ ok: true });
    }
    if (a === 'classes') {
      if (!b && method === 'PUT') {
        saveClasses(body);
        return reply({ ok: true });
      }
      if (b && method === 'GET') return reply(classDetail(b));
      if (b && method === 'DELETE') {
        transaction(() => {
          for (const { id } of query('SELECT id FROM sessions WHERE class = ?', b)) remove(id);
          query('DELETE FROM skipped WHERE class = ?', b);
          quizzes.removeClass(b);
          query('DELETE FROM classes WHERE id = ?', b);
        });
        return reply({ ok: true });
      }
    }
    if (a === 'unlink' && method === 'POST') {
      const ids = idsOf(body);
      if (!ids.length) refuse(400, 'Which student?');
      for (const p of query('SELECT device, a, b FROM phones'))
        if ([p.a, p.b].some((x) => x && ids.includes(x))) query('DELETE FROM phones WHERE device = ?', p.device);
      return reply({ ok: true });
    }
    if (a === 'sessions') {
      const action = path[3];
      if (!b && method === 'POST') return reply(await live(start(body)));
      if (b && !action && method === 'GET') return reply(await live(needSession(b)));
      if (b && !action && method === 'DELETE') {
        transaction(() => remove(b));
        return reply({ ok: true });
      }
      if (b && method === 'POST') {
        const s = needSession(b);
        if (action === 'end') {
          if (!s.ended) query('UPDATE sessions SET ended = ? WHERE id = ?', now(), b);
        } else if (action === 'reopen') {
          transaction(() => {
            query('UPDATE sessions SET ended = ? WHERE ended IS NULL', now());
            // Reopened sessions get their six hours again.
            query('UPDATE sessions SET ended = NULL, started = ? WHERE id = ?', now(), b);
            changed(b);
          });
        } else if (action === 'mark') {
          const k = needClass(s.class);
          const found = k.students.find((x) => x.no === body.no) ?? refuse(404, 'That student is not on the list.');
          const how = body.present === true ? 'teacher' : 'removed';
          const before = one('SELECT how FROM marks WHERE session = ? AND no = ?', b, found.no);
          // Asking for what is already so keeps the time the student scanned.
          if ((!!before && before.how !== 'removed') !== (how === 'teacher')) {
            query('INSERT OR REPLACE INTO marks (session, no, at, how) VALUES (?, ?, ?, ?)', b, found.no, now(), how);
            changed(b);
          }
        } else if (action === 'sap') {
          if (!s.ended) refuse(409, 'Stop the attendance first.');
          if (body.done === false) query('DELETE FROM sap WHERE session = ?', b);
          else query('INSERT OR REPLACE INTO sap (session, at) VALUES (?, ?)', b, now());
        } else refuse(404, 'Not found.');
        return reply(await live(needSession(b)));
      }
    }
    return refuse(404, 'Not found.');
  }

  return async function handle(request) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: OPEN_TO_APP });
    try {
      return await route(request);
    } catch (e) {
      if (e instanceof Refusal) return reply({ error: e.message, reason: e.reason }, e.status);
      console.error(e);
      return reply({ error: 'Something went wrong on the class page.' }, 500);
    }
  };
}

// The app on the phone calls from its own address. It signs in with a token, never a cookie.
const OPEN_TO_APP = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-max-age': '86400',
};

function reply(body, status = 200, setCookieHeader = null) {
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...OPEN_TO_APP };
  if (setCookieHeader) headers['set-cookie'] = setCookieHeader;
  return new Response(JSON.stringify(body), { status, headers });
}

/** A photo of a sheet, which only the teacher is ever sent. */
const picture = (data) =>
  new Response(data, {
    headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...OPEN_TO_APP },
  });

const setCookie = (name, value, seconds, sameSite, secure) =>
  `${name}=${value}; Path=/api; Max-Age=${seconds}; HttpOnly; SameSite=${sameSite}${secure ? '; Secure' : ''}`;

function cookie(request, name) {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return null;
}
