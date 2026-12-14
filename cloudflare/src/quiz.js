// Quizzes on the class page: students photograph their own sheets, the teacher
// checks and finalizes, and only three sample sheets are kept. The answer key
// is only ever sent to the teacher.

/** Photos of sheets that are not a kept sample are deleted this long after finalizing. */
export const KEEP_DAYS = 7;
const KEEP = KEEP_DAYS * 86400_000;
/** A photo already on its way when collecting closes still arrives. */
export const GRACE = 90_000;
/** How long a student has after scanning to take the photos and send them. */
const TICKET = 20 * 60_000;
const MOST_MINUTES = 60;
export const MOST_PAGES = 4;
/** The largest photo taken. The student's page shrinks photos well below this. */
export const MOST_PHOTO = 700_000;
/** All photos together. Far more than finalized quizzes ever add up to. */
const MOST_STORED = 600_000_000;
const MOST_QUIZZES = 400;
const PICKS = ['best', 'average', 'worst'];

const SCHEMA = [
  // `until`: when collecting closes. `picked`: when the kept samples were last chosen.
  `CREATE TABLE IF NOT EXISTS quizzes (
    id TEXT PRIMARY KEY, class TEXT NOT NULL, title TEXT NOT NULL, date TEXT NOT NULL, setup TEXT NOT NULL,
    created INTEGER NOT NULL, until INTEGER NOT NULL, finalized INTEGER, picked INTEGER, picks TEXT, released INTEGER)`,
  `CREATE TABLE IF NOT EXISTS papers (
    quiz TEXT NOT NULL, no TEXT NOT NULL, name TEXT NOT NULL, reg TEXT NOT NULL, at INTEGER NOT NULL, how TEXT NOT NULL,
    pages INTEGER NOT NULL, answers TEXT, partB REAL, reviewed INTEGER NOT NULL, gridMissing INTEGER NOT NULL,
    PRIMARY KEY (quiz, no))`,
  `CREATE TABLE IF NOT EXISTS pictures (
    quiz TEXT NOT NULL, no TEXT NOT NULL, page INTEGER NOT NULL, at INTEGER NOT NULL, hash TEXT NOT NULL,
    size INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (quiz, no, page))`,
];

const round = (n) => Math.round(n * 100) / 100;

/** Marks as marked, and what the quiz counts for once its weight is applied. */
export const rawMax = (setup) => round(setup.questions * setup.marksPerQuestion + setup.partBMax);
export const totalMax = (setup) => (setup.weight > 0 ? round(setup.weight) : rawMax(setup));
export const weighted = (setup, marks) => (setup.weight > 0 && rawMax(setup) ? round((marks * setup.weight) / rawMax(setup)) : marks);

export const mcqScore = (setup, answers) => {
  let right = 0;
  for (let i = 0; i < setup.questions; i++) {
    const letter = answers[i]?.letter ?? '';
    if (letter !== '' && (setup.key[i] ?? '').includes(letter)) right++;
  }
  return round(right * setup.marksPerQuestion);
};

export const keyComplete = (setup) =>
  setup.key.length >= setup.questions && setup.key.slice(0, setup.questions).every((k) => k !== '');

/** What still stands between a sheet and its final mark. */
export function needs(setup, paper) {
  const out = [];
  if (!paper.answers) out.push('reading');
  else if (!paper.reviewed && (paper.gridMissing || paper.answers.some((a) => a.check))) out.push('check');
  if (setup.partBMax > 0 && paper.partB === null) out.push('written');
  return out;
}

/**
 * The three sheets worth keeping: the highest, the lowest, and the one closest
 * to the class average. `marked` is [{no, total}] for the sheets with photos;
 * `average` is over every sheet.
 */
export function suggest(marked, average) {
  const order = marked.slice().sort((a, b) => b.total - a.total || a.no.localeCompare(b.no));
  if (!order.length) return { best: null, average: null, worst: null };
  const best = order[0].no;
  const worst = order[order.length - 1].no;
  // A different sheet from the other two, if there is one.
  const rest = order.filter((p) => p.no !== best && p.no !== worst);
  const middle = (rest.length ? rest : order).reduce((a, b) =>
    Math.abs(b.total - average) < Math.abs(a.total - average) ? b : a,
  );
  return { best, average: middle.no, worst };
}

const photoBytes = (data) => {
  if (typeof data !== 'string' || !data) return null;
  if (data.length > Math.ceil(MOST_PHOTO / 3) * 4) return 'large';
  let raw;
  try {
    raw = atob(data);
  } catch {
    return null;
  }
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  // A JPEG picture starts with these, and nothing else is ever stored or shown.
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? bytes : null;
};

export function createQuizzes(page) {
  const { query, transaction, now, sign, random, same, refuse, reply, picture, text, classRow, needClass, rotate, oldCodes } = page;
  for (const statement of SCHEMA) query(statement);
  const one = (sql, ...values) => query(sql, ...values)[0] ?? null;

  const quizRow = (id) => {
    const row = one('SELECT * FROM quizzes WHERE id = ?', id);
    return row && { ...row, setup: JSON.parse(row.setup), picks: row.picks ? JSON.parse(row.picks) : null };
  };
  const needQuiz = (id) => quizRow(id) ?? refuse(404, 'That quiz is no longer here.', 'noquiz');

  const paperOf = (row) => row && { ...row, answers: row.answers ? JSON.parse(row.answers) : null };
  const paperRow = (quiz, no) => paperOf(one('SELECT * FROM papers WHERE quiz = ? AND no = ?', quiz, no));
  const papersOf = (quiz) => query('SELECT * FROM papers WHERE quiz = ?', quiz).map(paperOf);

  function drop(quiz) {
    for (const table of ['pictures', 'papers']) query(`DELETE FROM ${table} WHERE quiz = ?`, quiz);
    query('DELETE FROM quizzes WHERE id = ?', quiz);
  }

  /** Deletes the photos whose week is up. */
  function sweep() {
    const old = now() - KEEP;
    for (const q of query('SELECT id, picks FROM quizzes WHERE finalized IS NOT NULL AND picked <= ?', old)) {
      const keep = PICKS.map((k) => JSON.parse(q.picks ?? '{}')[k]).map((no) => no ?? '');
      query('DELETE FROM pictures WHERE quiz = ? AND at <= ? AND no NOT IN (?, ?, ?)', q.id, old, ...keep);
    }
  }

  // ---------- what the teacher sees ----------

  /** A sheet with its marks worked out. */
  function marked(setup, p) {
    const waiting = needs(setup, p);
    const mcq = p.answers && keyComplete(setup) ? mcqScore(setup, p.answers) : null;
    const complete = mcq !== null && !waiting.length;
    return { needs: waiting, mcq, total: complete ? weighted(setup, round(mcq + (setup.partBMax ? p.partB : 0))) : null };
  }

  function list() {
    return query('SELECT id FROM quizzes ORDER BY date DESC, created DESC').map(({ id }) => {
      const q = quizRow(id);
      const k = classRow(q.class);
      const papers = papersOf(id);
      return {
        id,
        class: q.class,
        className: k?.name ?? '',
        detail: k?.detail ?? '',
        title: q.title,
        date: q.date,
        questions: q.setup.questions,
        pages: q.setup.pages,
        created: q.created,
        open: q.until > now(),
        finalized: q.finalized,
        released: q.released,
        students: k?.students.length ?? 0,
        submitted: papers.length,
        waiting: papers.filter((p) => needs(q.setup, p).length).length,
      };
    });
  }

  async function detail(id) {
    const q = needQuiz(id);
    const k = needClass(q.class);
    const papers = new Map(papersOf(id).map((p) => [p.no, p]));
    const shots = query('SELECT no, page, hash FROM pictures WHERE quiz = ?', id);
    const photos = new Map();
    const owners = new Map();
    for (const s of shots) {
      if (!papers.has(s.no)) continue;
      photos.set(s.no, [...(photos.get(s.no) ?? []), s.page].sort((a, b) => a - b));
      owners.set(s.hash, [...(owners.get(s.hash) ?? []), s.no]);
    }
    const names = new Map([...papers.values()].map((p) => [p.no, p.name]));
    for (const s of k.students) names.set(s.no, s.name);
    /** Another student whose photo is the very same file. */
    const twin = new Map();
    for (const nos of owners.values())
      for (const no of nos) {
        const other = nos.find((n) => n !== no);
        if (other) twin.set(no, names.get(other));
      }
    const show = (p) => {
      if (!p) return null;
      return {
        at: p.at,
        how: p.how,
        pages: p.pages,
        answers: p.answers,
        partB: p.partB,
        reviewed: !!p.reviewed,
        gridMissing: !!p.gridMissing,
        photos: photos.get(p.no) ?? [],
        twin: twin.get(p.no) ?? null,
        ...marked(q.setup, p),
      };
    };
    const students = k.students.map((s) => ({ no: s.no, reg: s.reg, name: s.name, listed: true, paper: show(papers.get(s.no)) }));
    // A sheet is kept even if its student has since left the list.
    const on = new Set(k.students.map((s) => s.no));
    for (const p of papers.values())
      if (!on.has(p.no)) students.push({ no: p.no, reg: p.reg, name: p.name, listed: false, paper: show(p) });

    const done = students.filter((s) => s.paper && s.paper.total !== null);
    const average = done.length ? round(done.reduce((n, s) => n + s.paper.total, 0) / done.length) : null;
    const complete = done.length > 0 && done.length === papers.size;
    const out = {
      id,
      class: q.class,
      className: k.name,
      detail: k.detail,
      title: q.title,
      date: q.date,
      setup: q.setup,
      open: q.until > now(),
      left: Math.max(0, q.until - now()),
      finalized: q.finalized,
      released: q.released,
      picks: q.picks,
      suggested: complete
        ? suggest(done.filter((s) => s.paper.photos.length).map((s) => ({ no: s.no, total: s.paper.total })), average)
        : null,
      deletes: q.finalized ? q.picked + KEEP : null,
      average,
      students,
    };
    if (out.open) {
      const t = now();
      const window = Math.floor(t / rotate);
      out.token = `Q.${id}.${window}.${await sign(`quiz|${id}|${window}`, 12)}`;
      out.next = (window + 1) * rotate - t;
    }
    return out;
  }

  // ---------- what the teacher does ----------

  function cleanSetup(body) {
    const whole = (n, from, to) => Number.isInteger(n) && n >= from && n <= to;
    const number = (n, from, to) => typeof n === 'number' && n >= from && n <= to;
    if (!whole(body.questions, 1, 100)) refuse(400, 'A quiz has 1 to 100 questions.');
    if (!whole(body.options, 2, 5)) refuse(400, 'A question has 2 to 5 choices.');
    if (!number(body.marksPerQuestion, 0.01, 1000)) refuse(400, 'The marks per question are missing.');
    if (!number(body.partBMax, 0, 1000)) refuse(400, 'The written marks are not usable.');
    if (!whole(body.pages, 1, MOST_PAGES)) refuse(400, `A quiz sheet has 1 to ${MOST_PAGES} pages.`);
    if (!Array.isArray(body.key)) refuse(400, 'The answer key is missing.');
    const letters = 'ABCDE'.slice(0, body.options);
    const key = Array.from({ length: body.questions }, (_, i) =>
      [...letters].filter((x) => String(body.key[i] ?? '').includes(x)).join(''),
    );
    if (body.weight !== undefined && !number(body.weight, 0, 1000)) refuse(400, 'What the quiz counts for is not usable.');
    const { questions, options, marksPerQuestion, partBMax, pages } = body;
    return { questions, options, marksPerQuestion, partBMax, ...(body.weight > 0 ? { weight: body.weight } : {}), pages, key };
  }

  function save(id, body) {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) refuse(400, 'That quiz has no usable id.');
    const old = quizRow(id);
    const k = needClass(String(body.class ?? old?.class ?? ''));
    const title = text(body.title, 120) || refuse(400, 'The quiz needs a title.');
    const date = String(body.date ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) refuse(400, 'The date is missing.');
    const setup = cleanSetup(body);
    if (old && old.class !== k.id && one('SELECT 1 AS x FROM papers WHERE quiz = ?', id))
      refuse(409, 'This quiz already has sheets from another class.');
    if (!old && one('SELECT COUNT(*) AS n FROM quizzes').n >= MOST_QUIZZES) refuse(400, 'Delete some old quizzes first.');
    query(
      `INSERT INTO quizzes (id, class, title, date, setup, created, until) VALUES (?, ?, ?, ?, ?, ?, 0)
       ON CONFLICT (id) DO UPDATE SET class = excluded.class, title = excluded.title, date = excluded.date, setup = excluded.setup`,
      id,
      k.id,
      title,
      date,
      JSON.stringify(setup),
      now(),
    );
  }

  function collect(id, body) {
    const q = needQuiz(id);
    const minutes = body.minutes;
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > MOST_MINUTES) refuse(400, 'For how many minutes?');
    if (!minutes) return void query('UPDATE quizzes SET until = ? WHERE id = ? AND until > ?', now(), id, now());
    if (q.finalized) refuse(409, 'This quiz is finalized. Undo that to collect more sheets.', 'finalized');
    if (!needClass(q.class).students.length) refuse(409, 'Add this class’s student list first.', 'students');
    // `more` adds the time to what is left.
    const from = body.more === true ? Math.max(q.until, now()) : now();
    transaction(() => {
      // One quiz is collected at a time.
      query('UPDATE quizzes SET until = ? WHERE until > ? AND id != ?', now(), now(), id);
      query('UPDATE quizzes SET until = ? WHERE id = ?', Math.min(from + minutes * 60_000, now() + MOST_MINUTES * 60_000), id);
    });
  }

  function cleanAnswers(list) {
    if (!Array.isArray(list) || list.length > 100) refuse(400, 'The answers are not usable.');
    const whole = (n) => Number.isInteger(n) && n >= 0 && n <= 20000;
    return list.map((a) => {
      const letter = /^[A-E]$/.test(a?.letter) ? a.letter : '';
      const b = a?.box;
      const box = b && [b.x, b.y, b.w, b.h].every(whole) ? { x: b.x, y: b.y, w: b.w, h: b.h } : undefined;
      return { letter, check: a?.check === true, ...(box ? { box } : {}) };
    });
  }

  async function putPicture(quiz, no, number, body) {
    const bytes = photoBytes(body.data);
    if (bytes === 'large') refuse(413, 'That photo is too large.', 'large');
    if (!bytes) refuse(400, 'That is not a photo.');
    const hash = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))));
    return () => {
      const used = one('SELECT SUM(size) AS n FROM pictures').n ?? 0;
      if (used + bytes.length > MOST_STORED)
        refuse(507, 'The class page has no room for more photos. Finalize older quizzes to free some.', 'full');
      query(
        'INSERT OR REPLACE INTO pictures (quiz, no, page, at, hash, size, data) VALUES (?, ?, ?, ?, ?, ?, ?)',
        quiz,
        no,
        number,
        now(),
        hash,
        bytes.length,
        bytes,
      );
    };
  }

  const pageNumber = (value, setup) => {
    const n = Number(value);
    return Number.isInteger(n) && n >= 1 && n <= setup.pages ? n : refuse(400, 'There is no such page.');
  };

  /** Pages 1, 2, ... that have arrived, up to the first one missing. */
  const arrived = (quiz, no) => {
    const have = new Set(query('SELECT page FROM pictures WHERE quiz = ? AND no = ?', quiz, no).map((r) => r.page));
    let n = 0;
    while (have.has(n + 1)) n++;
    return n;
  };

  /**
   * Keeps what is known about one sheet: what the computer read, what the
   * teacher decided, or a whole sheet the teacher scanned.
   */
  function mark(id, no, body) {
    const q = needQuiz(id);
    let paper = paperRow(id, no);
    transaction(() => {
      if (body.scanned === true) {
        const found =
          needClass(q.class).students.find((s) => s.no === no) ?? refuse(404, 'That student is not on the list.');
        const pages = arrived(id, no);
        if (!pages) refuse(409, 'Send the photos of the sheet first.');
        query(
          `INSERT OR REPLACE INTO papers (quiz, no, name, reg, at, how, pages, answers, partB, reviewed, gridMissing)
           VALUES (?, ?, ?, ?, ?, 'teacher', ?, NULL, NULL, 0, 0)`,
          id,
          no,
          found.name,
          found.reg,
          now(),
          pages,
        );
        paper = paperRow(id, no);
      }
      if (!paper) refuse(404, 'There is no sheet from that student.');
      // The computer's reading only fills a sheet nobody has read, and only the sheet it looked at.
      if (body.read === true) {
        // A sheet whose table was not found may be read again, when the reader has since learned its layout.
        const again = paper.answers && paper.gridMissing && !paper.reviewed && body.gridMissing === false;
        if ((paper.answers && !again) || paper.reviewed || body.at !== paper.at) return;
      }
      const next = { ...paper };
      if (body.answers !== undefined) next.answers = cleanAnswers(body.answers);
      if (body.gridMissing !== undefined) next.gridMissing = body.gridMissing === true;
      if (body.partB !== undefined) {
        const fits = body.partB === null || (typeof body.partB === 'number' && body.partB >= 0 && body.partB <= q.setup.partBMax);
        if (!fits) refuse(400, `The written marks go from 0 to ${q.setup.partBMax}.`);
        next.partB = body.partB;
      }
      if (body.reviewed !== undefined) {
        next.reviewed = body.reviewed === true;
        // Looked at and agreed: nothing is left to confirm.
        if (next.reviewed && next.answers) next.answers = next.answers.map((a) => ({ ...a, check: false }));
      }
      query(
        'UPDATE papers SET answers = ?, partB = ?, reviewed = ?, gridMissing = ? WHERE quiz = ? AND no = ?',
        next.answers ? JSON.stringify(next.answers) : null,
        next.partB,
        next.reviewed ? 1 : 0,
        next.gridMissing ? 1 : 0,
        id,
        no,
      );
    });
  }

  /** Takes a sheet away, so that the student can send it again. */
  function removePaper(id, no) {
    const q = needQuiz(id);
    transaction(() => {
      for (const table of ['pictures', 'papers']) query(`DELETE FROM ${table} WHERE quiz = ? AND no = ?`, id, no);
      if (q.picks)
        query(
          'UPDATE quizzes SET picks = ? WHERE id = ?',
          JSON.stringify(Object.fromEntries(PICKS.map((k) => [k, q.picks[k] === no ? null : q.picks[k]]))),
          id,
        );
    });
  }

  async function finalize(id, body) {
    if (body.undo === true) {
      needQuiz(id);
      query('UPDATE quizzes SET finalized = NULL, picked = NULL, picks = NULL WHERE id = ?', id);
      return;
    }
    const d = await detail(id);
    if (!keyComplete(d.setup)) refuse(409, 'Finish the answer key in the app and send the quiz again.', 'key');
    const sheets = d.students.filter((s) => s.paper);
    if (!sheets.length) refuse(409, 'There are no sheets yet.', 'empty');
    const left = sheets.filter((s) => s.paper.needs.length).length;
    if (left) refuse(409, `${left === 1 ? '1 sheet still needs' : `${left} sheets still need`} checking or marks.`, 'unfinished');
    const asked = body.picks ?? d.picks ?? d.suggested;
    const picks = {};
    for (const kind of PICKS) {
      const no = asked?.[kind] ?? null;
      if (no !== null && !sheets.some((s) => s.no === no && s.paper.photos.length))
        refuse(409, 'There is no photo of that sheet to keep.', 'photo');
      picks[kind] = no;
    }
    query(
      'UPDATE quizzes SET finalized = COALESCE(finalized, ?), picked = ?, picks = ?, until = MIN(until, ?) WHERE id = ?',
      now(),
      now(),
      JSON.stringify(picks),
      now(),
      id,
    );
  }

  /** Requests under /api/teacher/quizzes, already known to come from the teacher. */
  async function teacher(method, path, body) {
    const [id, a, b, c, d] = path;
    if (!id) return method === 'GET' ? reply({ quizzes: list() }) : refuse(404, 'Not found.');
    if (!a) {
      if (method === 'GET') return reply(await detail(id));
      if (method === 'PUT') {
        save(id, body);
        return reply(await detail(id));
      }
      if (method === 'DELETE') {
        transaction(() => drop(id));
        return reply({ ok: true });
      }
    }
    if (a === 'collect' && method === 'POST') {
      collect(id, body);
      return reply(await detail(id));
    }
    if (a === 'finalize' && method === 'POST') {
      await finalize(id, body);
      sweep();
      return reply(await detail(id));
    }
    if (a === 'release' && method === 'POST') {
      needQuiz(id);
      query('UPDATE quizzes SET released = ? WHERE id = ?', body.release === false ? null : now(), id);
      return reply(await detail(id));
    }
    if (a === 'papers' && b) {
      const no = decodeURIComponent(b);
      if (!c && method === 'POST') {
        mark(id, no, body);
        return reply(await detail(id));
      }
      if (!c && method === 'DELETE') {
        removePaper(id, no);
        return reply(await detail(id));
      }
      if (c === 'pages' && method === 'GET') {
        const row = one('SELECT data FROM pictures WHERE quiz = ? AND no = ? AND page = ?', id, no, Number(d));
        return row ? picture(row.data) : refuse(404, 'That photo has been deleted.', 'gone');
      }
      if (c === 'pages' && method === 'PUT') {
        const q = needQuiz(id);
        if (!needClass(q.class).students.some((s) => s.no === no)) refuse(404, 'That student is not on the list.');
        // A scan may have a page more than the students were asked for.
        const number = pageNumber(d, { pages: MOST_PAGES });
        const write = await putPicture(id, no, number, body);
        transaction(() => {
          needQuiz(id);
          // A new first page starts the sheet again, so no page of an older photo stays behind.
          if (number === 1) query('DELETE FROM pictures WHERE quiz = ? AND no = ?', id, no);
          write();
        });
        return reply({ ok: true });
      }
    }
    return refuse(404, 'Not found.');
  }

  // ---------- students ----------

  async function readCode(token) {
    const [kind, id, window, mac] = String(token ?? '').split('.');
    const fresh = Math.floor(now() / rotate) - Number(window);
    if (kind !== 'Q' || !mac || !/^\d+$/.test(window) || !same(mac, await sign(`quiz|${id}|${window}`, 12)))
      refuse(400, 'That is not a quiz code. Scan the one on the screen.', 'expired');
    if (fresh > oldCodes || fresh < -1) refuse(410, 'That code has expired. Scan the one on the screen now.', 'expired');
    return id;
  }

  async function readTicket(ticket) {
    const [kind, id, until, nonce, mac] = String(ticket ?? '').split('.');
    if (kind !== 'Q' || !mac || !same(mac, await sign(`quizticket|${id}|${until}|${nonce}`)))
      refuse(400, 'Scan the code on the screen again.', 'expired');
    if (+until < now()) refuse(410, 'You took a while. Scan the code on the screen again.', 'expired');
    return { id, nonce };
  }

  const closed = () => refuse(410, 'Your teacher has stopped collecting this quiz.', 'closed');
  /** Whether a quiz still takes what a student sends. */
  const taking = (id, grace) => {
    const q = quizRow(id);
    if (!q || q.finalized || q.until + grace <= now()) closed();
    return q;
  };

  async function student(action, request, body, secure) {
    const { people } = page;
    sweep();
    const phone = await people.phoneId(request);
    if (action === 'marks') return marks(phone, secure);

    if (action === 'scan') {
      const id = await readCode(body.token);
      const until = now() + TICKET;
      const nonce = random(9);
      const ticket = `Q.${id}.${until}.${nonce}.${await sign(`quizticket|${id}|${until}|${nonce}`)}`;
      const q = taking(id, 0);
      const k = needClass(q.class);
      const row = people.owner(phone);
      const found = row && people.mine(k, row);
      return reply(
        {
          ticket,
          quiz: { title: q.title, pages: q.setup.pages, questions: q.setup.questions, left: q.until - now() },
          class: { name: k.name, detail: k.detail },
          me: row ? (found ? { name: found.name, no: found.no, listed: true } : { name: row.name, listed: false }) : null,
          received: !!found && !!paperRow(id, found.no),
        },
        200,
        row ? people.keep(phone.value, secure) : null,
      );
    }

    const { id, nonce } = await readTicket(body.ticket);

    if (action === 'lookup' || action === 'register') {
      const device = phone ?? (await people.newPhone());
      // No awaiting from here on, so two phones cannot claim one number at once.
      const k = needClass(taking(id, 0).class);
      const found = people.findByNumber(k, body.id, nonce);
      people.claimable(found, phone);
      if (action === 'lookup') return reply({ name: found.name, no: found.no });
      people.register(device, found);
      return reply(
        { me: { name: found.name, no: found.no, listed: true }, received: !!paperRow(id, found.no) },
        200,
        people.keep(device.value, secure),
      );
    }

    /** The student this phone belongs to, if the quiz is still taking their sheet. */
    const sender = () => {
      const q = taking(id, GRACE);
      const row = people.owner(phone) ?? refuse(409, 'This phone is not registered yet.', 'unregistered');
      const found =
        people.mine(needClass(q.class), row) ?? refuse(409, 'You are not on this class’s list. Tell your teacher.', 'unlisted');
      if (paperRow(id, found.no)) refuse(409, 'Your sheet is already in.', 'received');
      return { q, found };
    };

    if (action === 'page') {
      const { q, found } = sender();
      const number = pageNumber(body.page, q.setup);
      const write = await putPicture(id, found.no, number, body);
      // Looked at again, because other requests ran while the photo was checked.
      transaction(() => {
        sender();
        write();
      });
      return reply({ ok: true }, 200, people.keep(phone.value, secure));
    }

    if (action === 'send') {
      return transaction(() => {
        const { q, found } = sender();
        if (arrived(id, found.no) < q.setup.pages) refuse(409, 'Not every page has arrived. Send them again.', 'pages');
        query(
          `INSERT INTO papers (quiz, no, name, reg, at, how, pages, answers, partB, reviewed, gridMissing)
           VALUES (?, ?, ?, ?, ?, 'student', ?, NULL, NULL, 0, 0)`,
          id,
          found.no,
          found.name,
          found.reg,
          now(),
          q.setup.pages,
        );
        return reply({ received: true }, 200, people.keep(phone.value, secure));
      });
    }
    return refuse(404, 'Not found.');
  }

  /** A student's own released marks, for the student this phone belongs to. Never the key. */
  function marks(phone, secure) {
    const { people } = page;
    const row = people.owner(phone) ?? refuse(409, 'This phone is not registered yet. Scan a class code first.', 'unregistered');
    const out = [];
    for (const { id } of query('SELECT id FROM quizzes WHERE released IS NOT NULL ORDER BY date DESC, created DESC')) {
      const q = quizRow(id);
      const k = classRow(q.class);
      const found = k && people.mine(k, row);
      if (!found) continue;
      const p = paperRow(id, found.no);
      const m = p && marked(q.setup, p);
      const max = round(q.setup.questions * q.setup.marksPerQuestion);
      const counted = q.setup.weight > 0;
      out.push({
        class: k.name,
        title: q.title,
        date: q.date,
        state: !p ? 'missing' : m.total === null ? 'waiting' : 'marked',
        ...(m && m.total !== null
          ? {
              // The parts are out of the marks as marked, so they are left out of a scaled quiz.
              ...(counted ? {} : { mcq: m.mcq, mcqMax: max, written: q.setup.partBMax ? p.partB : null, writtenMax: q.setup.partBMax }),
              total: m.total,
              totalMax: totalMax(q.setup),
            }
          : {}),
      });
    }
    return reply({ name: row.name, quizzes: out }, 200, people.keep(phone.value, secure));
  }

  return {
    teacher,
    student,
    sweep,
    /** A deleted class takes its quizzes with it. */
    removeClass(id) {
      for (const q of query('SELECT id FROM quizzes WHERE class = ?', id)) drop(q.id);
    },
  };
}
