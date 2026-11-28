// The teacher's side: classes, the changing QR code, and the closing code.

const app = document.getElementById('app');
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// ---------- small helpers ----------

/** Builds an element. Text is always added as text, never as HTML. */
function h(tag, props, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'class') node.className = value;
    else if (value !== false && value != null) node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
  return node;
}

const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const pad = (n) => String(n).padStart(2, '0');
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const clock = (minutes) => `${((Math.floor(minutes / 60) + 11) % 12) + 1}:${pad(minutes % 60)}`;
const half = (minutes) => (minutes < 720 ? 'am' : 'pm');
const niceDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

async function api(method, path, body) {
  let response;
  try {
    response = await fetch(`/api/${path}`, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw Object.assign(new Error('No connection to the class page.'), { reason: 'offline' });
  }
  const data = await response.json().catch(() => ({ error: 'The class page did not answer properly.' }));
  if (!response.ok) throw Object.assign(new Error(data.error), { reason: data.reason, status: response.status });
  return data;
}

const remember = {
  get(key) {
    try {
      return localStorage.getItem(key) ?? '';
    } catch {
      return '';
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* private windows may refuse; nothing depends on it */
    }
  },
};

// ---------- screens ----------

/** Bumped on every screen change, so slow answers and timers of old screens are ignored. */
let screen = 0;
let cleanups = [];
function leave() {
  screen++;
  cleanups.forEach((fn) => fn());
  cleanups = [];
}
const go = (hash) => {
  if (location.hash === hash) render();
  else location.hash = hash;
};

function page(...children) {
  app.className = '';
  app.replaceChildren(h('div', { class: 'page' }, ...children));
}

function header(title, subtitle, back = true) {
  return h(
    'header',
    null,
    h('div', null, h('h1', null, title), subtitle && h('p', { class: 'muted' }, subtitle)),
    back && h('button', { class: 'btn small', onclick: () => go('#') }, 'All classes'),
  );
}

/** Runs an action from a button, keeping it disabled and showing what went wrong. */
function action(label, run, className = 'btn') {
  const button = h('button', { class: className, type: 'button' }, label);
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.parentElement.parentElement?.querySelector(':scope > .error.act')?.remove();
    try {
      await run(button);
    } catch (e) {
      if (e.reason === 'signin') return signIn();
      const box = h('p', { class: 'error act', role: 'alert' }, e.message);
      (button.closest('.list') ?? button.parentElement).after(box);
    } finally {
      button.disabled = false;
    }
  });
  return button;
}

/** A button that asks to be pressed twice. */
function careful(label, again, run, className = 'btn danger small') {
  let timer;
  const button = action(
    label,
    async () => {
      if (button.textContent !== again) {
        button.textContent = again;
        clearTimeout(timer);
        timer = setTimeout(() => (button.textContent = label), 4000);
        return;
      }
      await run();
    },
    className,
  );
  return button;
}

function failed(e) {
  if (e.reason === 'signin') return signIn();
  page(
    header('Something went wrong', '', location.hash.length > 1),
    h('p', { class: 'error' }, e.message),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: render }, 'Try again')),
  );
}

// ---------- signing in ----------

async function signIn() {
  leave();
  const mine = screen;
  let info = { ready: true };
  try {
    info = await api('GET', 'info');
  } catch {
    /* the sign-in form reports the problem when used */
  }
  if (mine !== screen) return;
  app.className = '';
  if (!info.ready) {
    app.replaceChildren(
      h(
        'div',
        { class: 'page signin' },
        h('h1', null, 'One step left'),
        h(
          'p',
          null,
          'Choose your teacher passcode. In Cloudflare, open this Worker, then Settings, then Variables and Secrets. Add a secret named TEACHER_PASSCODE with at least 8 characters, and press Deploy.',
        ),
        h('button', { class: 'btn primary', onclick: render }, 'I’ve added it'),
      ),
    );
    return;
  }
  const input = h('input', { type: 'password', id: 'passcode', autocomplete: 'current-password', required: true });
  const problem = h('p', { class: 'error', role: 'alert', hidden: true });
  const button = h('button', { class: 'btn primary', type: 'submit' }, 'Sign in');
  const form = h(
    'form',
    {
      class: 'box',
      onsubmit: async (event) => {
        event.preventDefault();
        button.disabled = true;
        problem.hidden = true;
        try {
          await api('POST', 'login', { passcode: input.value });
          render();
        } catch (e) {
          button.disabled = false;
          problem.hidden = false;
          problem.textContent = e.message;
          input.select();
        }
      },
    },
    h('label', { class: 'field', for: 'passcode' }, 'Teacher passcode', input),
    problem,
    button,
  );
  app.replaceChildren(
    h('div', { class: 'page signin' }, h('h1', null, 'Class attendance'), form, h('p', { class: 'muted' }, 'Students don’t sign in here. They scan the code in class.')),
  );
  input.focus();
}

// ---------- all classes ----------

async function startClass(id) {
  const session = await api('POST', 'teacher/sessions', { class: id, date: isoDate(new Date()) });
  go(`#live/${session.id}`);
}

async function home() {
  const mine = screen;
  const { classes, sessions } = await api('GET', 'teacher/state');
  if (mine !== screen) return;
  const now = new Date();
  const date = isoDate(now);
  const day = (now.getDay() + 6) % 7;
  const minute = now.getHours() * 60 + now.getMinutes();
  const open = sessions.find((s) => !s.ended);

  const startButton = (c, label, className) =>
    c.count
      ? open && open.class !== c.id
        ? careful(label, 'Stop the other and start?', () => startClass(c.id), className)
        : action(label, () => startClass(c.id), className)
      : h('button', { class: 'btn small', onclick: () => go(`#class/${c.id}`) }, 'Add students');

  const todays = classes
    .flatMap((c) => c.slots.filter((s) => s.day === day).map((slot) => ({ c, slot })))
    .sort((a, b) => a.slot.start - b.slot.start);
  // Each attendance taken today belongs to the sitting that started nearest to it.
  const taken = new Map();
  for (const s of sessions.filter((s) => s.date === date)) {
    const began = new Date(s.started);
    const at = began.getHours() * 60 + began.getMinutes();
    const nearest = todays.filter((t) => t.c.id === s.class).sort((a, b) => Math.abs(a.slot.start - at) - Math.abs(b.slot.start - at))[0];
    // Sessions arrive newest first, and the newest one is shown.
    if (nearest && !taken.has(nearest)) taken.set(nearest, s);
  }
  const rows = todays.map((sitting) => {
    const { c, slot } = sitting;
    const s = taken.get(sitting);
    const soon = minute >= slot.start - 10 && minute < slot.end;
    return h(
      'li',
      { class: soon ? 'now' : '' },
      h('div', { class: 'time' }, clock(slot.start) + (half(slot.start) === half(slot.end) ? '' : ` ${half(slot.start)}`), h('small', null, `to ${clock(slot.end)} ${half(slot.end)}`)),
      h(
        'div',
        { class: 'main' },
        h('button', { onclick: () => go(`#class/${c.id}`) }, c.name),
        h('small', null, [c.detail, slot.room].filter(Boolean).join(', ')),
        s && s.ended ? h('small', null, h('span', { class: 'tag' }, `${s.present} of ${s.total} present`)) : null,
      ),
      h(
        'div',
        { class: 'side' },
        s
          ? h('button', { class: s.ended ? 'btn small' : 'btn primary small', onclick: () => go(`#live/${s.id}`) }, s.ended ? 'Show code' : 'Resume')
          : startButton(c, 'Start', soon ? 'btn primary small' : 'btn small'),
      ),
    );
  });

  const everyClass = classes.map((c) =>
    h(
      'li',
      null,
      h(
        'div',
        { class: 'main' },
        h('button', { onclick: () => go(`#class/${c.id}`) }, c.name),
        h('small', null, [c.detail, c.count ? plural(c.count, 'student') : c.detail ? 'no student list yet' : 'No student list yet'].filter(Boolean).join(', ')),
      ),
      h('div', { class: 'side' }, startButton(c, 'Start', 'btn small')),
    ),
  );

  const recent = sessions
    .filter((s) => s.date !== date || !todays.some((t) => t.c.id === s.class))
    .slice(0, 12)
    .map((s) =>
      h(
        'li',
        null,
        h('div', { class: 'main' }, h('button', { onclick: () => go(`#live/${s.id}`) }, s.name), h('small', null, [s.detail, niceDate(s.date)].filter(Boolean).join(', '))),
        h('span', { class: s.ended ? 'tag plain' : 'tag' }, s.ended ? `${s.present} of ${s.total}` : 'Open'),
      ),
    );

  page(
    h(
      'header',
      null,
      h('div', null, h('h1', null, 'Class attendance'), h('p', { class: 'muted' }, niceDate(date))),
      action('Sign out', async () => {
        await api('POST', 'logout', {});
        signIn();
      }, 'btn small'),
    ),
    classes.length
      ? [
          h('h2', null, 'Today'),
          rows.length ? h('ul', { class: 'list' }, rows) : h('p', { class: 'note' }, `Nothing in your timetable on ${DAYS[day]}. You can still start any class below.`),
          h('h2', null, 'All classes'),
          h('ul', { class: 'list' }, everyClass),
          recent.length ? [h('h2', null, 'Earlier attendance'), h('ul', { class: 'list' }, recent)] : null,
        ]
      : h(
          'div',
          { class: 'box' },
          h('h2', null, 'Add your classes'),
          h('p', null, 'Upload your timetable PDF and your classes appear on their days. You can also send them from Quiz Checker on your phone.'),
        ),
    h(
      'div',
      { class: 'actions' },
      h('button', { class: classes.length ? 'btn' : 'btn primary', onclick: () => go('#upload') }, 'Upload timetable'),
      h('button', { class: 'btn', onclick: () => go('#add') }, 'Add a class'),
    ),
  );

  // Move the "now" marker along while the page stays open.
  const timer = setInterval(() => document.visibilityState === 'visible' && !document.querySelector('.error') && render(), 60_000);
  cleanups.push(() => clearInterval(timer));
}

// ---------- one class ----------

async function classPage(id) {
  const mine = screen;
  const k = await api('GET', `teacher/classes/${id}`);
  const { parseRoster } = await import('./lib/classpage.js');
  if (mine !== screen) return;

  const area = h('textarea', {
    id: 'roster',
    placeholder: '12345678, 023-23-0001, Student name\n12345679, 023-23-0002, Student name',
    spellcheck: 'false',
  });
  const found = h('p', { class: 'muted', 'aria-live': 'polite' }, 'One student per line, with a number and a name. Rows copied from a spreadsheet work.');
  const save = action(
    k.students.length ? 'Replace the list' : 'Save the list',
    async () => {
      const { students } = parseRoster(area.value);
      if (!students.length) throw new Error('No student numbers were found in that text.');
      await api('PUT', 'teacher/classes', { classes: [{ id: k.id, students }] });
      render();
    },
    'btn primary',
  );
  save.disabled = true;
  area.addEventListener('input', () => {
    const { students, skipped } = parseRoster(area.value);
    save.disabled = !students.length;
    const first = students[0];
    found.textContent = !area.value.trim()
      ? 'One student per line, with a number and a name.'
      : [
          `${plural(students.length, 'student')} found.`,
          first ? `First: ${first.name}, ${[first.no, first.reg].filter(Boolean).join(' and ')}.` : '',
          skipped.length ? `Left out: ${skipped.slice(0, 3).join(' / ')}${skipped.length > 3 ? ' and more' : ''}.` : '',
        ].join(' ');
  });

  const roster = k.students.map((s) =>
    h(
      'li',
      null,
      h('div', { class: 'main' }, h('span', null, s.name), h('small', null, [s.no, s.reg].filter(Boolean).join(', '))),
      s.phone
        ? h(
            'div',
            { class: 'side' },
            careful('Reset phone', 'Press again to reset', async () => {
              await api('POST', 'teacher/unlink', { no: s.no, reg: s.reg });
              render();
            }, 'btn small'),
          )
        : h('span', { class: 'tag plain' }, 'No phone yet'),
    ),
  );

  const times = k.slots
    .slice()
    .sort((a, b) => a.day - b.day || a.start - b.start)
    .map((s) => `${DAYS[s.day]} ${clock(s.start)} to ${clock(s.end)} ${half(s.end)}${s.room ? ` in ${s.room}` : ''}`);

  page(
    header(k.name, k.detail),
    times.length ? h('p', { class: 'muted' }, times.join('; ')) : null,
    h(
      'div',
      { class: 'actions' },
      k.students.length ? action('Start attendance', () => startClass(k.id), 'btn primary') : null,
    ),
    h('h2', null, k.students.length ? plural(k.students.length, 'student') : 'Student list'),
    k.students.length
      ? [h('ul', { class: 'list' }, roster), h('details', null, h('summary', null, 'Paste a new list'), h('div', { class: 'box' }, h('label', { class: 'field', for: 'roster' }, 'Student list', area), found, h('div', { class: 'actions' }, save)))]
      : h('div', { class: 'box' }, h('p', null, 'Paste the list here, or send it from Quiz Checker on your phone.'), h('label', { class: 'field', for: 'roster' }, 'Student list', area), found, h('div', { class: 'actions' }, save)),
    h(
      'div',
      { class: 'actions' },
      careful('Delete class', 'Press again to delete it and its attendance', async () => {
        await api('DELETE', `teacher/classes/${k.id}`);
        go('#');
      }),
    ),
  );
}

function addPage() {
  const name = h('input', { type: 'text', id: 'name', maxlength: '120', required: true, placeholder: 'CSC206 Software Engineering' });
  const detail = h('input', { type: 'text', id: 'detail', maxlength: '160', placeholder: 'Section C' });
  const button = h('button', { class: 'btn primary', type: 'submit' }, 'Add class');
  const problem = h('p', { class: 'error', hidden: true, role: 'alert' });
  page(
    header('Add a class', ''),
    h(
      'form',
      {
        class: 'box',
        onsubmit: async (event) => {
          event.preventDefault();
          if (!name.value.trim()) return name.focus();
          button.disabled = true;
          const id = `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
          try {
            await api('PUT', 'teacher/classes', { classes: [{ id, name: name.value, detail: detail.value }] });
            go(`#class/${id}`);
          } catch (e) {
            if (e.reason === 'signin') return signIn();
            button.disabled = false;
            problem.hidden = false;
            problem.textContent = e.message;
          }
        },
      },
      h('label', { class: 'field', for: 'name' }, 'Class name', name),
      h('label', { class: 'field', for: 'detail' }, 'Section or note (optional)', detail),
      problem,
      button,
    ),
  );
  name.focus();
}

// ---------- the timetable ----------

async function uploadPage() {
  // Fails early with the sign-in screen if the sign-in has run out.
  const mine = screen;
  await api('GET', 'teacher/state');
  if (mine !== screen) return;
  const status = h('div', { class: 'box', 'aria-live': 'polite' });
  const input = h('input', { type: 'file', accept: 'application/pdf,.pdf' });
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    status.replaceChildren(h('p', null, 'Reading the timetable…'));
    try {
      if (file.size > 30 * 1024 * 1024) throw new Error('That file is larger than 30 MB.');
      const { readTimetable, classesFor } = await import('./lib/classpage.js');
      const { timetable, teachers } = await readTimetable(await file.arrayBuffer(), (done, total) => {
        if (mine === screen) status.replaceChildren(h('p', null, `Reading page ${Math.min(done + 1, total)} of ${total}…`));
      });
      if (mine !== screen) return;
      choose(timetable, teachers, classesFor);
    } catch (e) {
      status.replaceChildren(h('p', { class: 'error' }, e.message || 'That file could not be read.'));
    }
  });

  function choose(timetable, teachers, classesFor) {
    const select = h('select', { id: 'teacher' }, h('option', { value: '' }, 'Choose your name'), teachers.map((t) => h('option', { value: t }, t)));
    const preview = h('div');
    const update = () => {
      if (!select.value) return preview.replaceChildren();
      const classes = classesFor(timetable, { kind: 'teacher', name: select.value });
      preview.replaceChildren(
        h(
          'ul',
          { class: 'list' },
          classes.map((c) =>
            h(
              'li',
              null,
              h(
                'div',
                { class: 'main' },
                h('span', null, c.name),
                h('small', null, c.detail),
                h('small', null, c.slots.map((s) => `${DAYS[s.day].slice(0, 3)} ${clock(s.start)}`).join(', ')),
              ),
            ),
          ),
        ),
        h(
          'div',
          { class: 'actions', style: 'margin-top: 14px' },
          action(
            `Save ${plural(classes.length, 'class', 'classes')}`,
            async () => {
              await api('PUT', 'teacher/classes', { classes, timetable: true });
              remember.set('teacher', select.value);
              go('#');
            },
            'btn primary',
          ),
        ),
      );
    };
    select.addEventListener('change', update);
    status.replaceChildren(h('label', { class: 'field', for: 'teacher' }, `${plural(teachers.length, 'teacher')} found`, select), preview);
    const last = remember.get('teacher');
    if (teachers.includes(last)) {
      select.value = last;
      update();
    }
  }

  page(
    header('Upload timetable', 'The teacher timetable PDF from aSc Timetables'),
    h('div', { class: 'actions' }, h('label', { class: 'btn primary' }, 'Choose PDF', input)),
    h('p', { class: 'muted' }, 'The file is read here in your browser. Only your own classes are saved, and student lists you already added are kept.'),
    status,
  );
}

// ---------- in class ----------

function qr(text, label) {
  const code = qrcode(0, text.length > 700 ? 'L' : 'M');
  code.addData(text, 'Byte');
  code.make();
  const n = code.getModuleCount();
  // The page around it is white, so a thin margin here is enough.
  const edge = 2;
  let path = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (code.isDark(y, x)) path += `M${x + edge} ${y + edge}h1v1h-1z`;
  const box = h('div', { class: 'code', role: 'img', 'aria-label': label });
  // Built from numbers only.
  box.innerHTML = `<svg viewBox="0 0 ${n + edge * 2} ${n + edge * 2}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
  return box;
}

function csv(s) {
  const cell = (v) => {
    // Spreadsheets treat cells that begin like this as formulas.
    const safe = /^[=+\-@]/.test(v) ? `'${v}` : v;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return ['Student number,Registration number,Name,Attendance', ...s.students.map((x) => [x.no, x.reg, x.name, x.present ? 'Present' : 'Absent'].map(cell).join(','))].join('\r\n');
}

function download(s) {
  const link = h('a', { href: URL.createObjectURL(new Blob(['﻿' + csv(s)], { type: 'text/csv' })), download: `Attendance ${s.date} ${s.name}.csv`.replace(/[\\/:*?"<>|]+/g, '-') });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}

async function livePage(id) {
  const mine = screen;
  let session = await api('GET', `teacher/sessions/${id}`);
  if (mine !== screen) return;

  let timer;
  let namesOpen = false;
  let view = null; // 'open' or 'closed'
  let parts = {};
  let seen = null;
  let changes = 0; // answers older than a change made here are dropped

  let lock = null;
  const keepAwake = async () => {
    try {
      if (document.visibilityState === 'visible' && !session.ended) lock = await navigator.wakeLock?.request('screen');
    } catch {
      /* the screen may dim; nothing else depends on this */
    }
  };
  document.addEventListener('visibilitychange', keepAwake);
  cleanups.push(() => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', keepAwake);
    lock?.release().catch(() => {});
  });

  const change = async (method, path, body) => {
    changes++;
    session = await api(method, path, body);
    changes++;
    if (mine === screen) update();
  };

  function names() {
    const panel = parts.names;
    panel.hidden = !namesOpen;
    if (!namesOpen) return;
    const sorted = session.students.slice().sort((a, b) => Number(a.present) - Number(b.present) || a.name.localeCompare(b.name));
    const focused = document.activeElement?.dataset?.no;
    parts.list.replaceChildren(
      ...sorted.map((x) =>
        h(
          'li',
          null,
          h(
            'button',
            {
              type: 'button',
              'aria-pressed': String(x.present),
              'data-no': x.no,
              onclick: async () => {
                try {
                  await change('POST', `teacher/sessions/${id}/mark`, { no: x.no, present: !x.present });
                } catch (e) {
                  if (e.reason === 'signin') return signIn();
                  parts.offline.hidden = false;
                  parts.offline.textContent = e.message;
                }
              },
            },
            h('span', null, x.name, h('small', null, x.no)),
            h('em', { class: x.present ? 'tag' : 'tag bad' }, x.present ? (x.how === 'teacher' ? 'Marked by you' : 'Present') : 'Not here'),
          ),
        ),
      ),
    );
    if (focused) parts.list.querySelector(`[data-no="${CSS.escape(focused)}"]`)?.focus();
  }

  function namesPanel() {
    parts.list = h('ul', { class: 'roll' });
    parts.names = h(
      'aside',
      { class: 'names', hidden: true, 'aria-label': 'Students' },
      h('header', null, h('h2', null, 'Students'), h('button', { class: 'btn small', onclick: () => ((namesOpen = false), names()) }, 'Hide')),
      h('p', { class: 'muted' }, 'Press a name to change it.'),
      parts.list,
    );
    return parts.names;
  }

  const top = (...buttons) =>
    h(
      'header',
      null,
      h('div', null, h('h1', null, session.name), h('p', { class: 'muted' }, [session.detail, niceDate(session.date)].filter(Boolean).join(', '))),
      h('div', { class: 'actions' }, ...buttons),
    );

  function drawOpen() {
    view = 'open';
    seen = null;
    parts = {};
    parts.code = h('div');
    parts.count = h('div', { class: 'count', 'aria-live': 'polite' });
    parts.seats = h('div', { class: session.total > 60 ? 'seats many' : 'seats', 'aria-hidden': 'true' });
    for (let i = 0; i < session.total; i++) parts.seats.append(h('i'));
    parts.offline = h('p', { class: 'offline', hidden: true, role: 'status' });
    app.className = '';
    app.replaceChildren(
      h(
        'div',
        { class: 'stage' },
        top(
          h('button', { class: 'btn', onclick: () => go('#') }, 'All classes'),
          h('button', { class: 'btn', onclick: () => ((namesOpen = !namesOpen), names()) }, 'Names'),
          action('Stop and show code', () => change('POST', `teacher/sessions/${id}/end`, {}), 'btn primary'),
        ),
        h(
          'div',
          { class: 'board' },
          parts.code,
          h('div', { class: 'tally' }, parts.count, parts.seats, h('p', { class: 'how' }, 'Scan with your phone’s camera, then tap “I’m here”.'), parts.offline),
        ),
        namesPanel(),
      ),
    );
    keepAwake();
  }

  function drawClosed() {
    view = 'closed';
    parts = {};
    lock?.release().catch(() => {});
    parts.offline = h('p', { class: 'offline', hidden: true, role: 'status' });
    const missing = session.students.filter((x) => !x.present);
    app.className = '';
    app.replaceChildren(
      h(
        'div',
        { class: 'stage closed' },
        top(
          h('button', { class: 'btn', onclick: () => go('#') }, 'Done'),
          h('button', { class: 'btn', onclick: () => ((namesOpen = !namesOpen), names()) }, 'Names'),
          careful('Reopen attendance', 'Press again to reopen', () => change('POST', `teacher/sessions/${id}/reopen`, {}), 'btn'),
        ),
        h(
          'div',
          { class: 'board' },
          qr(session.code, 'Closing code for your phone'),
          h(
            'div',
            { class: 'tally' },
            h('div', { class: 'count' }, String(session.present), h('small', null, `of ${session.total} present`)),
            h('p', { class: 'how' }, 'On your phone, open Quiz Checker, go to Attendance, then QR attendance, and tap Scan closing code.'),
            h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => download(session) }, 'Download as spreadsheet')),
            missing.length ? h('details', null, h('summary', null, `${plural(missing.length, 'student')} not marked`), h('ul', { class: 'absent' }, missing.map((x) => h('li', null, `${x.name}, ${x.no}`)))) : null,
            parts.offline,
          ),
        ),
        namesPanel(),
      ),
    );
    names();
  }

  let lastCode = '';
  function update() {
    const state = session.ended ? 'closed' : 'open';
    // A closed session is redrawn when a mark changes, so the code stays right.
    if (state !== view || (state === 'closed' && session.code !== lastCode)) {
      lastCode = session.code ?? '';
      state === 'open' ? drawOpen() : drawClosed();
    }
    if (state === 'open') {
      parts.code.replaceWith((parts.code = qr(`${location.origin}/s#${session.token}`, 'Attendance code for students')));
      parts.count.replaceChildren(String(session.present), h('small', null, `of ${session.total} here`));
      [...parts.seats.children].forEach((seat, i) => {
        seat.classList.toggle('on', i < session.present);
        seat.classList.toggle('fresh', seen !== null && i >= seen && i < session.present);
      });
      seen = session.present;
      names();
    }
    schedule();
  }

  function schedule() {
    clearTimeout(timer);
    if (session.ended) return;
    timer = setTimeout(poll, Math.min(2500, (session.next ?? 2500) + 150));
  }

  let lastAnswer = Date.now();
  async function poll() {
    const before = changes;
    try {
      const fresh = await api('GET', `teacher/sessions/${id}`);
      if (mine !== screen) return;
      if (before !== changes) return schedule();
      session = fresh;
      lastAnswer = Date.now();
      parts.offline.hidden = true;
      parts.code?.classList.remove('waiting');
      update();
    } catch (e) {
      if (mine !== screen) return;
      if (e.reason === 'signin') return signIn();
      if (e.status === 404) return failed(e);
      parts.offline.hidden = false;
      parts.offline.textContent = `${e.message} Trying again.`;
      // An old code is useless to students, so it fades.
      if (Date.now() - lastAnswer > 20_000) parts.code?.classList.add('waiting');
      schedule();
    }
  }

  update();
}

// ---------- which screen ----------

function render() {
  leave();
  const mine = screen;
  const [name, id] = location.hash.slice(1).split('/');
  const show =
    name === 'class' && id ? () => classPage(id) : name === 'live' && id ? () => livePage(id) : name === 'upload' ? uploadPage : name === 'add' ? addPage : home;
  Promise.resolve()
    .then(show)
    .catch((e) => mine === screen && failed(e));
}

window.addEventListener('hashchange', render);
render();
