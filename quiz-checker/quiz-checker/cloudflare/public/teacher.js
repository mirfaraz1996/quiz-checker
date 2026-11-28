// The teacher's website: today, classes, quizzes, history, and the setting up.

import { action, api, avatar, careful, clock, DAYS, download, h, half, hue, icon, lasting, niceDate, paint, plural, range, remember, ring, router, screen, shortDate, timeOf, toast } from './ui.js';
import { addDays, dayPlan, focus, isoDate, minuteOf, missed, mondayOf, totals, weekday } from './plan.js';
import { livePage, qr } from './live.js';
import { quizScreens } from './quizzes.js';

const app = document.getElementById('app');

// ---------- light and dark ----------

const THEMES = { '': 'Auto', light: 'Light', dark: 'Dark' };
function applyTheme(theme) {
  if (theme) document.documentElement.setAttribute('data-theme', theme);
  else document.documentElement.removeAttribute('data-theme');
}
applyTheme(remember.get('theme'));

function themeButton() {
  const label = h('span', null, `Theme: ${THEMES[remember.get('theme')] ?? 'Auto'}`);
  return h(
    'button',
    {
      class: 'side-link theme',
      type: 'button',
      title: 'Change between automatic, light and dark',
      onclick: () => {
        const order = Object.keys(THEMES);
        const next = order[(order.indexOf(remember.get('theme')) + 1) % order.length];
        remember.set('theme', next);
        applyTheme(next);
        label.textContent = `Theme: ${THEMES[next]}`;
      },
    },
    icon('theme'),
    label,
  );
}

// ---------- moving around ----------

/** The same picture as the app’s icon. */
const logo = (size = '') => h('img', { class: `logo ${size}`.trim(), src: 'icon.png', alt: '' });

const go = (hash) => {
  if (location.hash === hash || (hash === '#' && !location.hash)) render();
  else location.hash = hash;
};

const link = (hash, props, ...children) => h('a', { href: hash, ...props }, ...children);

/** The frame around every page except the screen in class. */
function shell(active, { title, subtitle, back, actions, open }, ...content) {
  const nav = [
    ['today', '#', 'today', 'Today'],
    ['classes', '#classes', 'classes', 'Classes'],
    ['quizzes', '#quizzes', 'quiz', 'Quizzes'],
    ['history', '#history', 'history', 'History'],
  ];
  const item = ([key, hash, picture, label]) => link(hash, { class: active === key ? 'side-link on' : 'side-link', 'aria-current': active === key ? 'page' : false }, icon(picture), h('span', null, label));
  const signOut = () =>
    action(
      [icon('out'), h('span', null, 'Sign out')],
      async () => {
        await api('POST', 'logout', {});
        signIn();
      },
      'side-link',
    );
  app.className = '';
  app.replaceChildren(
    h(
      'div',
      { class: 'shell' },
      h(
        'aside',
        { class: 'side' },
        link('#', { class: 'brand' }, logo(), h('span', null, 'PocketUni')),
        h('nav', null, nav.map(item)),
        // Today already shows it on its big card.
        open && active !== 'today'
          ? link(`#live/${open.id}`, { class: 'side-live' }, h('span', { class: 'pulse' }), h('span', null, h('strong', null, 'Attendance is open'), h('small', null, `${open.name}, ${open.present} of ${open.total}`)))
          : null,
        h(
          'div',
          { class: 'side-foot' },
          item(['add', '#add', 'plus', 'Add a class']),
          item(['upload', '#upload', 'upload', 'Upload timetable']),
          item(['phone', '#phone', 'phone', 'Connect phone']),
          themeButton(),
          signOut(),
        ),
      ),
      h(
        'div',
        { class: 'topbar' },
        link('#', { class: 'brand' }, logo(), h('span', null, 'PocketUni')),
        item(['phone', '#phone', 'phone', 'Connect phone']),
        themeButton(),
        signOut(),
      ),
      h(
        'main',
        { class: 'content' },
        h(
          'header',
          { class: 'page-head' },
          h('div', null, back ? link(back[0], { class: 'back' }, icon('back', 18), back[1]) : null, h('h1', null, title), subtitle ? h('p', { class: 'muted' }, subtitle) : null),
          actions ? h('div', { class: 'actions' }, actions) : null,
        ),
        content,
      ),
      h('nav', { class: 'tabbar', 'aria-label': 'Pages' }, [...nav, ['add', '#add', 'plus', 'Add']].map(item)),
    ),
  );
}

function failed(e) {
  if (e.reason === 'signin') return signIn();
  app.className = '';
  app.replaceChildren(
    h(
      'div',
      { class: 'door single' },
      h(
        'div',
        { class: 'card' },
        h('h1', null, 'Something went wrong'),
        h('p', { class: 'error' }, e.message),
        h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: render }, 'Try again'), location.hash.length > 1 ? link('#', { class: 'btn' }, 'Go to today') : null),
      ),
    ),
  );
}

// ---------- signing in ----------

async function signIn() {
  screen.leave();
  const mine = screen.id;
  let info = { ready: true };
  try {
    info = await api('GET', 'info');
  } catch {
    /* the sign-in form reports the problem when used */
  }
  if (mine !== screen.id) return;

  let side;
  if (!info.ready) {
    side = h(
      'div',
      { class: 'card' },
      h('h2', null, 'One step left'),
      h('p', null, 'Choose your teacher passcode in Cloudflare:'),
      h(
        'ol',
        { class: 'steps' },
        h('li', null, 'Open this Worker, then Settings, then Variables and Secrets.'),
        h('li', null, 'Add a secret named ', h('code', null, 'TEACHER_PASSCODE'), ' with at least 8 characters.'),
        h('li', null, 'Press Deploy.'),
      ),
      h('button', { class: 'btn primary wide', onclick: render }, 'I’ve added it'),
    );
  } else {
    const input = h('input', { type: 'password', id: 'passcode', autocomplete: 'current-password', required: true });
    const problem = h('p', { class: 'error', role: 'alert', hidden: true });
    const button = h('button', { class: 'btn primary wide big', type: 'submit' }, 'Sign in');
    side = h(
      'form',
      {
        class: 'card',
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
      h('h2', null, 'Teacher sign in'),
      h('label', { class: 'field', for: 'passcode' }, 'Teacher passcode', input),
      problem,
      button,
      h('p', { class: 'muted small' }, 'Students don’t sign in here. They scan the code in class.'),
    );
  }
  app.className = '';
  app.replaceChildren(
    h(
      'div',
      { class: 'door' },
      h(
        'section',
        { class: 'welcome' },
        logo('large'),
        h('h1', null, 'PocketUni'),
        h('p', { class: 'welcome-sub' }, 'Class attendance and quizzes'),
        h(
          'ol',
          null,
          h('li', null, h('strong', null, 'Start your class'), h('span', null, 'A code appears on the screen.')),
          h('li', null, h('strong', null, 'Students scan it'), h('span', null, 'Their names arrive as they check in.')),
          h('li', null, h('strong', null, 'Scan the closing code'), h('span', null, 'Your phone fills in SAP.')),
        ),
      ),
      h('div', { class: 'door-side' }, side),
    ),
  );
  app.querySelector('input')?.focus();
}

// ---------- shared pieces ----------

async function load() {
  const data = await api('GET', 'teacher/overview');
  paint(data.classes.map((c) => c.name));
  return data;
}
const openOf = (data) => {
  const s = data.sessions.find((s) => !s.ended);
  const c = s && data.classes.find((c) => c.id === s.class);
  return s && { ...s, name: c?.name ?? '' };
};

async function startClass(id) {
  const session = await api('POST', 'teacher/sessions', { class: id, date: isoDate(new Date()) });
  go(`#live/${session.id}`);
}

/** Starting a class closes whatever else is open, so that is asked first. */
function startButton(c, open, className = 'btn', content = 'Start') {
  if (!c.count) return link(`#class/${c.id}`, { class: 'btn small' }, 'Add students');
  const run = () => startClass(c.id);
  return open && open.class !== c.id ? careful(content, 'Stop the other one?', run, className) : action(content, run, className);
}

const skip = (entry, value) => api('POST', 'teacher/skip', { class: entry.class.id, date: entry.date, start: entry.slot.start, skip: value });

const sapTag = (s) => (s.sap ? h('span', { class: 'tag good-line' }, icon('check', 13), 'In SAP') : h('span', { class: 'tag warn' }, 'Not in SAP'));

function statusTags(e) {
  const s = e.session;
  switch (e.status) {
    case 'open':
      return [h('span', { class: 'tag live' }, `Open, ${s.present} of ${s.total}`)];
    case 'taken':
      return [h('span', { class: 'tag good' }, `${s.present} of ${s.total} present`), sapTag(s)];
    case 'now':
      return [h('span', { class: 'tag live' }, 'On now')];
    case 'soon':
      return [h('span', { class: 'tag warn' }, 'Starts soon')];
    case 'missed':
      return [h('span', { class: 'tag bad' }, 'Not taken')];
    case 'skipped':
      return [h('span', { class: 'tag' }, 'Not held')];
    case 'nolist':
      return [h('span', { class: 'tag' }, 'No student list')];
    case 'past':
      return [];
    default:
      return [h('span', { class: 'tag' }, 'Upcoming')];
  }
}

const entryLink = (e) => (e.session ? `#${e.session.ended ? 'session' : 'live'}/${e.session.id}` : `#class/${e.class.id}`);

/** A card for one sitting: time, class, what happened and what to do. */
function lesson(e, open, refresh) {
  const { class: c, slot, session: s } = e;
  const start = slot ? slot.start : minuteOf(s.started);
  let button = null;
  if (e.status === 'open') button = link(`#live/${s.id}`, { class: 'btn primary small' }, 'Open screen');
  else if (e.status === 'taken') button = link(`#session/${s.id}`, { class: 'btn small' }, 'View');
  else if (['now', 'soon', 'upcoming'].includes(e.status)) button = startButton(c, open, e.status === 'upcoming' ? 'btn small' : 'btn primary small');
  else if (e.status === 'missed')
    button = h(
      'div',
      { class: 'actions' },
      // A class that has only just ended can still be taken.
      e.date === isoDate(new Date()) ? startButton(c, open, 'btn small', 'Take it now') : null,
      action('Not held', async () => (await skip(e, true), refresh()), 'btn small ghost'),
    );
  else if (e.status === 'skipped') button = action('Undo', async () => (await skip(e, false), refresh()), 'btn small ghost');
  else if (e.status === 'nolist') button = link(`#class/${c.id}`, { class: 'btn small' }, 'Add students');

  return h(
    'li',
    { class: `lesson ${e.status}`, style: { '--hue': hue(c.name) } },
    h('div', { class: 'lesson-time' }, h('b', null, clock(start)), h('small', null, slot ? `${clock(slot.end)} ${half(slot.end)}` : half(start))),
    h(
      'div',
      { class: 'lesson-body' },
      link(entryLink(e), { class: 'lesson-name' }, c.name),
      h('span', null, [c.detail, slot ? slot.room : 'Outside the timetable'].filter(Boolean).join(', ')),
      h('div', { class: 'tags' }, statusTags(e)),
    ),
    h('div', { class: 'lesson-act' }, button),
  );
}

// ---------- today ----------

/** The big card: what is happening, or what comes next. */
function nowCard(data, open) {
  const now = new Date();
  const f = focus(data, now);
  const today = dayPlan(data, isoDate(now), now);
  const entry = f.entry;
  const card = (kind, ...children) => h('section', { class: `nowcard ${kind}` }, ...children, ribbon(today, now));
  const detail = (c, slot, date) =>
    [c.detail, slot?.room, slot && range(slot.start, slot.end), date && date !== isoDate(now) ? niceDate(date) : ''].filter(Boolean).join(', ');

  if (f.kind === 'open') {
    const s = f.session;
    return card(
      'live',
      h(
        'div',
        { class: 'now-main' },
        h('div', null, h('p', { class: 'now-label' }, h('span', { class: 'pulse' }), 'Attendance is open'), h('p', { class: 'now-count' }, `${s.present} of ${s.total}`), h('h2', null, f.class?.name ?? ''), h('p', { class: 'now-detail' }, `${[f.class?.detail, `started at ${timeOf(s.started)}`].filter(Boolean).join(', ')}`)),
        link(`#live/${s.id}`, { class: 'btn white big' }, 'Open the screen'),
      ),
    );
  }
  if (f.kind === 'none')
    return card(
      '',
      h('div', { class: 'now-main' }, h('div', null, h('h2', null, 'Nothing coming up'), h('p', { class: 'now-detail' }, 'No timetabled class in the next two weeks. You can start any class from Classes.')), link('#classes', { class: 'btn white big' }, 'Choose a class')),
    );

  const { class: c, slot, date } = entry;
  const isToday = date === isoDate(now);
  // Counted from the real moment, so seconds move.
  const target = new Date(`${date}T00:00:00`);
  target.setMinutes(f.kind === 'now' ? slot.end : slot.start);
  const count = h('p', { class: 'now-count' });
  const tick = () => {
    const seconds = Math.max(0, Math.floor((target - new Date()) / 1000));
    if (!isToday) count.textContent = date === addDays(isoDate(new Date()), 1) ? 'Tomorrow' : DAYS[weekday(date)];
    else if (seconds < 3600) count.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    else count.textContent = lasting(Math.floor(seconds / 60));
  };
  tick();
  const timer = setInterval(tick, 1000);
  screen.cleanups.push(() => clearInterval(timer));
  const words = f.kind === 'now' ? 'In class now, ends in' : isToday ? 'Next class starts in' : 'Next class';
  return card(
    f.kind === 'now' ? 'live' : f.kind === 'soon' ? 'soon' : '',
    h(
      'div',
      { class: 'now-main' },
      h('div', null, h('p', { class: 'now-label' }, words), count, h('h2', null, link(`#class/${c.id}`, null, c.name)), h('p', { class: 'now-detail' }, detail(c, slot, date))),
      c.count ? action([icon('play', 18), f.kind === 'now' || f.kind === 'soon' ? 'Start attendance' : 'Start early'], () => startClass(c.id), 'btn white big') : link(`#class/${c.id}`, { class: 'btn white big' }, 'Add students'),
    ),
  );
}

/** Today as a strip of time: each class a block, with a line for now. */
function ribbon(today, now) {
  const sittings = today.filter((e) => e.slot);
  if (!sittings.length) return null;
  const first = Math.min(...sittings.map((e) => e.slot.start));
  const last = Math.max(...sittings.map((e) => e.slot.end));
  const at = (minute) => `${(100 * (minute - first)) / (last - first)}%`;
  const minute = minuteOf(now);
  return h(
    'div',
    { class: 'ribbon', 'aria-hidden': 'true' },
    h(
      'div',
      { class: 'ribbon-track' },
      sittings.map((e) => h('i', { class: e.status, title: `${e.class.name}, ${range(e.slot.start, e.slot.end)}`, style: { left: at(e.slot.start), width: `${(100 * (e.slot.end - e.slot.start)) / (last - first)}%` } })),
      minute >= first && minute <= last ? h('span', { class: 'ribbon-now', style: { left: at(minute) } }) : null,
    ),
    h('div', { class: 'ribbon-ends' }, h('span', null, `${clock(first)} ${half(first)}`), h('span', null, `${clock(last)} ${half(last)}`)),
  );
}

function stat(value, label, hash, tone = '') {
  return link(hash, { class: `stat ${tone}` }, h('b', null, value), h('span', null, label));
}

/** The things left undone: classes without attendance, and attendance not in SAP. */
function todo(data, refresh) {
  const byId = new Map(data.classes.map((c) => [c.id, c]));
  const today = isoDate(new Date());
  const gone = missed(data).filter((e) => e.date !== today);
  const unsent = data.sessions.filter((s) => s.ended && !s.sap && byId.has(s.class));
  const rows = [
    ...unsent.slice(0, 5).map((s) =>
      h(
        'li',
        null,
        h('span', { class: 'mini warn' }, icon('phone', 18)),
        link(`#session/${s.id}`, { class: 'todo-text' }, h('strong', null, byId.get(s.class).name), h('small', null, `${shortDate(s.date)}, not in SAP yet`)),
        link(`#live/${s.id}`, { class: 'btn small' }, 'Show code'),
      ),
    ),
    ...gone.slice(0, 5).map((e) =>
      h(
        'li',
        null,
        h('span', { class: 'mini bad' }, icon('alert', 18)),
        link(`#class/${e.class.id}`, { class: 'todo-text' }, h('strong', null, e.class.name), h('small', null, `${shortDate(e.date)} at ${clock(e.slot.start)}, not taken`)),
        action('Not held', async () => (await skip(e, true), refresh()), 'btn small ghost'),
      ),
    ),
  ];
  const more = Math.max(0, unsent.length - 5) + Math.max(0, gone.length - 5);
  return h(
    'section',
    { class: 'panel todo' },
    h('h2', null, 'To finish'),
    rows.length ? h('ul', null, rows) : h('div', { class: 'allset' }, h('span', { class: 'mini good' }, icon('check', 18)), h('p', null, 'Nothing is waiting.')),
    more ? link('#history', { class: 'more' }, `${more} more in History`) : null,
  );
}

let weekShown = 0; // weeks from this one

function week(data, refresh) {
  const now = new Date();
  const today = isoDate(now);
  const monday = addDays(mondayOf(today), weekShown * 7);
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((date) => ({ date, entries: dayPlan(data, date, now) }));
  const shown = days.filter((d, i) => i < 5 || d.entries.length);
  const turn = (n) => () => {
    weekShown = n === 0 ? 0 : weekShown + n;
    refresh();
  };
  return h(
    'section',
    { class: 'week' },
    h(
      'div',
      { class: 'section-head' },
      h('h2', null, weekShown === 0 ? 'This week' : `Week of ${shortDate(monday)}`),
      h(
        'div',
        { class: 'actions' },
        weekShown ? h('button', { class: 'btn small ghost', onclick: turn(0) }, 'This week') : null,
        h('button', { class: 'btn small round', 'aria-label': 'Earlier week', onclick: turn(-1) }, icon('back', 18)),
        h('button', { class: 'btn small round', 'aria-label': 'Later week', onclick: turn(1) }, icon('next', 18)),
      ),
    ),
    h(
      'div',
      { class: 'weekgrid', style: { '--days': shown.length } },
      shown.map((d) =>
        h(
          'div',
          { class: d.date === today ? 'weekday today' : 'weekday' },
          h('h3', null, shortDate(d.date)),
          d.entries.length
            ? d.entries.map((e) => {
                const start = e.slot ? e.slot.start : minuteOf(e.session.started);
                const note = { taken: e.session && `${e.session.present} of ${e.session.total}`, open: 'Open', missed: 'Not taken', skipped: 'Not held', now: 'On now', soon: 'Soon' }[e.status];
                return link(entryLink(e), { class: `chip ${e.status}`, style: { '--hue': hue(e.class.name) } }, h('b', null, `${clock(start)} ${half(start)}`), h('span', null, e.class.name), note ? h('em', null, note) : null);
              })
            : h('p', { class: 'free' }, 'No classes'),
        ),
      ),
    ),
  );
}

const welcome = () =>
  h(
    'section',
    { class: 'nowcard setup' },
    h(
      'div',
      { class: 'now-main' },
      h('div', null, h('h2', null, 'Add your classes'), h('p', { class: 'now-detail' }, 'Upload your timetable PDF and your classes appear on their days. You can also send them from PocketUni on your phone.')),
      h('div', { class: 'actions' }, link('#upload', { class: 'btn white big' }, 'Upload timetable'), link('#add', { class: 'btn clear big' }, 'Add one class')),
    ),
  );

async function todayPage() {
  const mine = screen.id;
  let data = await load();
  if (mine !== screen.id) return;
  let shown = '';

  const draw = () => {
    // Countdown timers belong to the cards being replaced.
    screen.cleanups.splice(1).forEach((fn) => fn());
    const now = new Date();
    shown = JSON.stringify(data) + isoDate(now) + minuteOf(now);
    const open = openOf(data);
    const today = dayPlan(data, isoDate(now), now);
    const t = totals(data, now);
    const refresh = async () => {
      data = await load();
      if (mine === screen.id) draw();
    };
    const scroll = window.scrollY;
    shell(
      'today',
      { title: 'Today', subtitle: niceDate(isoDate(now)), open },
      !data.classes.length
        ? welcome()
        : [
            nowCard(data, open),
            h(
              'div',
              { class: 'stats' },
              stat(String(t.taken), t.thisWeek ? `classes taken, ${t.thisWeek} this week` : 'classes taken', '#history'),
              stat(String(t.missed), 'not taken', '#history/missed', t.missed ? 'bad' : ''),
              stat(String(t.notInSap), 'not in SAP yet', '#history/sap', t.notInSap ? 'warn' : ''),
              stat(t.average == null ? 'None' : `${t.average}%`, t.average == null ? 'attendance so far' : 'average attendance', '#classes', t.average == null ? 'quiet' : ''),
            ),
            h(
              'div',
              { class: 'columns' },
              h(
                'section',
                null,
                h('h2', null, 'Today’s classes'),
                today.length ? h('ul', { class: 'daylist' }, today.map((e) => lesson(e, open, refresh))) : h('div', { class: 'free-day' }, icon('today', 30), h('p', null, `Nothing in your timetable on ${DAYS[weekday(isoDate(now))]}.`), link('#classes', { class: 'btn small' }, 'Start a class anyway')),
              ),
              todo(data, refresh),
            ),
            week(data, refresh),
          ],
    );
    window.scrollTo(0, scroll);
  };

  // The first cleanup stops the refreshing; draw() keeps it.
  let last = Date.now();
  const timer = setInterval(async () => {
    if (document.visibilityState !== 'visible' || document.querySelector('.sure')) return;
    try {
      if (Date.now() - last > 15_000) {
        last = Date.now();
        data = await load();
      }
      const now = new Date();
      if (mine === screen.id && shown !== JSON.stringify(data) + isoDate(now) + minuteOf(now)) draw();
    } catch (e) {
      if (e.reason === 'signin' && mine === screen.id) signIn();
    }
  }, 2000);
  screen.cleanups.push(() => clearInterval(timer));
  draw();
}

// ---------- classes ----------

const weekTimes = (slots) =>
  slots
    .slice()
    .sort((a, b) => a.day - b.day || a.start - b.start)
    .map((s) => ({ ...s, text: `${DAYS[s.day].slice(0, 3)} ${clock(s.start)} ${half(s.start)}` }));

const summaryOf = (data, id) => {
  const ended = data.sessions.filter((s) => s.class === id && s.ended);
  const seats = ended.reduce((n, s) => n + s.total, 0);
  return { taken: ended.length, average: seats ? Math.round((100 * ended.reduce((n, s) => n + s.present, 0)) / seats) : null };
};

async function classesPage() {
  const mine = screen.id;
  const data = await load();
  if (mine !== screen.id) return;
  const open = openOf(data);
  const cards = data.classes.map((c) => {
    const s = summaryOf(data, c.id);
    const running = open?.class === c.id;
    return h(
      'li',
      { class: 'classcard', style: { '--hue': hue(c.name) } },
      link(
        `#class/${c.id}`,
        { class: 'classcard-head' },
        h('span', null, h('strong', null, c.name), h('small', null, c.detail || 'No section'), running ? h('em', null, 'Attendance is open') : null),
        ring(s.average, 62),
      ),
      h(
        'div',
        { class: 'classcard-body' },
        h('div', { class: 'times' }, c.slots.length ? weekTimes(c.slots).map((t) => h('span', null, t.text)) : h('span', { class: 'none' }, 'Not in the timetable')),
        h('p', { class: 'muted' }, c.count ? `${plural(c.count, 'student')}, ${s.taken ? `taken ${plural(s.taken, 'time')}` : 'not taken yet'}` : 'No student list yet'),
        h('div', { class: 'actions' }, running ? link(`#live/${open.id}`, { class: 'btn primary small' }, 'Open screen') : startButton(c, open, 'btn primary small', 'Start attendance'), link(`#class/${c.id}`, { class: 'btn small' }, 'Details')),
      ),
    );
  });
  shell(
    'classes',
    { title: 'Classes', subtitle: data.classes.length ? plural(data.classes.length, 'class', 'classes') : '', open, actions: [link('#upload', { class: 'btn' }, icon('upload'), 'Upload timetable'), link('#add', { class: 'btn primary' }, icon('plus'), 'Add a class')] },
    cards.length ? h('ul', { class: 'classgrid' }, cards) : welcome(),
  );
}

// ---------- one class ----------

function segmented(options, value, pick) {
  const index = options.findIndex((o) => o[0] === value);
  return h(
    'div',
    { class: 'segmented', role: 'tablist', style: { '--parts': options.length } },
    h('span', { class: 'thumb', style: { transform: `translateX(${100 * index}%)` } }),
    options.map(([key, label, n]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(key === value), onclick: () => pick(key) }, label, n === undefined ? null : h('em', null, String(n)))),
  );
}

function searchBox(placeholder, value, change) {
  const input = h('input', { type: 'search', placeholder, 'aria-label': placeholder, autocomplete: 'off' });
  input.value = value;
  input.addEventListener('input', () => change(input.value));
  return h('label', { class: 'search' }, icon('search', 18), input);
}

const matches = (student, words) => `${student.name} ${student.no} ${student.reg}`.toLowerCase().includes(words.trim().toLowerCase());

function rosterForm(k, parseRoster, saved) {
  const area = h('textarea', { id: 'roster', placeholder: '12345678, 023-23-0001, Student name\n12345679, 023-23-0002, Student name', spellcheck: 'false' });
  const found = h('p', { class: 'muted', 'aria-live': 'polite' }, 'One student per line, with a number and a name. Rows copied from a spreadsheet work.');
  const save = action(
    k.students.length ? 'Replace the list' : 'Save the list',
    async () => {
      const { students } = parseRoster(area.value);
      if (!students.length) throw new Error('No student numbers were found in that text.');
      await api('PUT', 'teacher/classes', { classes: [{ id: k.id, students }] });
      toast(`${plural(students.length, 'student')} saved`);
      saved();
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
  return [h('label', { class: 'field', for: 'roster' }, 'Student list', area), found, h('div', { class: 'actions' }, save)];
}

/** Which part of a class page is showing, kept while the page reloads itself. */
let classTab = { id: '', tab: 'students', search: '', order: 'name' };

async function classPage(id) {
  const mine = screen.id;
  const [k, data, { parseRoster }] = await Promise.all([api('GET', `teacher/classes/${id}`), load(), import('./lib/classpage.js')]);
  if (mine !== screen.id) return;
  if (classTab.id !== id) classTab = { id, tab: 'students', search: '', order: 'name' };
  const open = openOf(data);
  const reload = () => mine === screen.id && classPage(id).catch(failed);
  const s = summaryOf(data, id);
  const gone = missed(data).filter((e) => e.class.id === id);
  const sessions = data.sessions.filter((x) => x.class === id);
  const body = h('div', { class: 'stack' });

  const students = () => {
    const list = h('ul', { class: 'rows' });
    const fill = () => {
      const shown = k.students
        .filter((x) => matches(x, classTab.search))
        .sort((a, b) => (classTab.order === 'low' ? a.attended - b.attended : 0) || a.name.localeCompare(b.name));
      list.replaceChildren(
        ...(shown.length
          ? shown.map((x) => {
              const share = k.taken ? Math.round((100 * x.attended) / k.taken) : null;
              return h(
                'li',
                { class: 'person' },
                avatar(x.name),
                h('span', { class: 'who' }, h('strong', null, x.name), h('small', null, [x.no, x.reg].filter(Boolean).join(', '))),
                h(
                  'span',
                  { class: 'record' },
                  share === null
                    ? h('small', null, 'No classes yet')
                    : [h('small', null, `Present ${x.attended} of ${k.taken}`), h('span', { class: share < 75 ? 'bar low' : 'bar' }, h('span', { style: { width: `${share}%` } }))],
                ),
                x.phone
                  ? careful([icon('phone', 16), 'Reset phone'], 'Press again to reset', async () => {
                      await api('POST', 'teacher/unlink', { no: x.no, reg: x.reg });
                      toast(`${x.name} can register a phone again`);
                      reload();
                    }, 'btn small reset')
                  : h('span', { class: 'tag nophone' }, 'No phone yet'),
              );
            })
          : [h('li', { class: 'nothing' }, 'No student matches that.')]),
      );
    };
    fill();
    const order = h('button', { class: 'btn small', type: 'button' });
    const name = () => (order.textContent = classTab.order === 'low' ? 'Lowest attendance first' : 'Sorted by name');
    name();
    order.addEventListener('click', () => {
      classTab.order = classTab.order === 'low' ? 'name' : 'low';
      name();
      fill();
    });
    return [h('div', { class: 'tools' }, searchBox('Search by name or number', classTab.search, (v) => ((classTab.search = v), fill())), order), list];
  };

  const attendance = () =>
    sessions.length || gone.length
      ? history(data, [...sessions.map((session) => ({ date: session.date, session })), ...gone.map((e) => ({ date: e.date, missed: e }))], reload, false)
      : h('div', { class: 'free-day' }, icon('history', 30), h('p', null, 'No attendance taken yet.'));

  const setup = () => [
    h('section', { class: 'panel' }, h('h2', null, k.students.length ? 'Paste a new list' : 'Student list'), h('p', { class: 'muted' }, 'Paste the list here, or send it from PocketUni on your phone.'), rosterForm(k, parseRoster, reload)),
    h(
      'section',
      { class: 'panel' },
      h('h2', null, 'Delete this class'),
      h('p', { class: 'muted' }, 'Removes its student list and all its attendance. Registered phones stay registered.'),
      h('div', { class: 'actions' }, careful('Delete class', 'Press again to delete it and its attendance', async () => {
        await api('DELETE', `teacher/classes/${k.id}`);
        go('#classes');
      })),
    ),
  ];

  const tabs = h('div');
  const draw = () => {
    tabs.replaceChildren(
      segmented(
        [
          ['students', 'Students', k.students.length],
          ['attendance', 'Attendance', k.taken],
          ['setup', 'Setup'],
        ],
        k.students.length ? classTab.tab : 'setup',
        (tab) => {
          classTab.tab = tab;
          draw();
        },
      ),
    );
    const tab = k.students.length ? classTab.tab : 'setup';
    body.replaceChildren(...[(tab === 'students' ? students : tab === 'attendance' ? attendance : setup)()].flat(Infinity));
  };
  draw();

  shell(
    'classes',
    { title: k.name, subtitle: k.detail, back: ['#classes', 'Classes'], open, actions: k.students.length ? [open?.class === id ? link(`#live/${open.id}`, { class: 'btn primary big' }, 'Open screen') : startButton(k, open, 'btn primary big', [icon('play', 18), 'Start attendance'])] : null },
    h(
      'section',
      { class: 'summary', style: { '--hue': hue(k.name) } },
      ring(s.average, 104, s.average == null ? '' : 'attendance'),
      h(
        'dl',
        null,
        h('div', null, h('dt', null, 'Students'), h('dd', null, String(k.students.length))),
        h('div', null, h('dt', null, 'Classes taken'), h('dd', null, String(k.taken))),
        h('div', null, h('dt', null, 'Not taken'), h('dd', null, String(gone.length))),
      ),
      h('div', { class: 'times' }, k.slots.length ? weekTimes(k.slots).map((t) => h('span', null, [t.text, t.room].filter(Boolean).join(', '))) : h('span', null, 'Not in the timetable')),
    ),
    tabs,
    body,
  );
}

// ---------- history ----------

/** Attendance and missed classes, grouped by day, newest first. */
function history(data, items, refresh, named = true) {
  const byId = new Map(data.classes.map((c) => [c.id, c]));
  const days = new Map();
  items
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date) || (b.session?.started ?? 0) - (a.session?.started ?? 0))
    .forEach((item) => days.set(item.date, [...(days.get(item.date) ?? []), item]));
  return [...days].map(([date, list]) =>
    h(
      'section',
      { class: 'dated' },
      h('h3', null, niceDate(date)),
      h(
        'ul',
        { class: 'rows' },
        list.map(({ session: s, missed: e }) => {
          const c = s ? byId.get(s.class) : e.class;
          if (!c) return null;
          const dot = h('span', { class: 'swatch', style: { '--hue': hue(c.name) } });
          if (e)
            return h(
              'li',
              { class: 'taken-row' },
              dot,
              link(`#class/${c.id}`, { class: 'who' }, h('strong', null, named ? c.name : `Class at ${clock(e.slot.start)} ${half(e.slot.start)}`), h('small', null, [named ? c.detail : '', named ? range(e.slot.start, e.slot.end) : e.slot.room].filter(Boolean).join(', '))),
              h('span', { class: 'record' }, h('span', { class: 'tag bad' }, 'Not taken')),
              action('Not held', async () => (await skip(e, true), refresh()), 'btn small ghost'),
            );
          const share = s.total ? Math.round((100 * s.present) / s.total) : 0;
          return h(
            'li',
            { class: 'taken-row' },
            dot,
            link(`#${s.ended ? 'session' : 'live'}/${s.id}`, { class: 'who' }, h('strong', null, named ? c.name : `Started at ${timeOf(s.started)}`), h('small', null, named ? [c.detail, `started at ${timeOf(s.started)}`].filter(Boolean).join(', ') : `${share}% attendance`)),
            h('span', { class: 'record' }, h('small', null, `${s.present} of ${s.total} present`), h('span', { class: share < 75 ? 'bar low' : 'bar' }, h('span', { style: { width: `${share}%` } }))),
            s.ended ? sapTag(s) : h('span', { class: 'tag live' }, 'Open'),
          );
        }),
      ),
    ),
  );
}

let historyClass = '';

async function historyPage(filter = 'all') {
  const mine = screen.id;
  const data = await load();
  if (mine !== screen.id) return;
  const open = openOf(data);
  if (!data.classes.some((c) => c.id === historyClass)) historyClass = '';
  const wanted = (id) => !historyClass || id === historyClass;
  const sessions = data.sessions.filter((s) => wanted(s.class));
  const gone = missed(data).filter((e) => wanted(e.class.id));
  const unsent = sessions.filter((s) => s.ended && !s.sap);
  const items = [
    ...(filter === 'missed' ? [] : (filter === 'sap' ? unsent : sessions).map((session) => ({ date: session.date, session }))),
    ...(filter === 'sap' ? [] : gone.map((e) => ({ date: e.date, missed: e }))),
  ];
  const select = h('select', { 'aria-label': 'Show one class' }, h('option', { value: '' }, 'All classes'), data.classes.map((c) => h('option', { value: c.id }, [c.name, c.detail].filter(Boolean).join(', '))));
  select.value = historyClass;
  select.addEventListener('change', () => {
    historyClass = select.value;
    render();
  });
  const empty = { all: 'Attendance you take appears here.', sap: 'Everything taken is in SAP.', missed: 'No class has been missed.' }[filter];
  shell(
    'history',
    { title: 'History', subtitle: 'Attendance from the last 200 days, and classes not taken in the last 30', open },
    h(
      'div',
      { class: 'tools' },
      segmented(
        [
          ['all', 'All'],
          ['sap', 'Not in SAP', unsent.length],
          ['missed', 'Not taken', gone.length],
        ],
        filter,
        (f) => go(f === 'all' ? '#history' : `#history/${f}`),
      ),
      select,
    ),
    items.length ? history(data, items, render) : h('div', { class: 'free-day' }, icon(filter === 'all' ? 'history' : 'check', 30), h('p', null, empty)),
  );
}

// ---------- one attendance ----------

let sessionTab = { id: '', tab: 'in', search: '' };

async function sessionPage(id) {
  const mine = screen.id;
  const first = await api('GET', `teacher/sessions/${id}`);
  if (mine !== screen.id) return;
  if (!first.ended) return location.replace(`#live/${id}`);
  if (sessionTab.id !== id) sessionTab = { id, tab: 'in', search: '' };
  let s = first;

  const draw = () => {
    const present = s.students.filter((x) => x.present).sort((a, b) => a.at - b.at);
    const absent = s.students.filter((x) => !x.present).sort((a, b) => a.name.localeCompare(b.name));
    const list = h('ul', { class: 'rows' });
    const set = (path, body) => async () => {
      s = await api('POST', `teacher/sessions/${id}/${path}`, body);
      if (mine === screen.id) draw();
    };
    const fill = () => {
      const shown = (sessionTab.tab === 'in' ? present : absent).filter((x) => matches(x, sessionTab.search));
      list.replaceChildren(
        ...(shown.length
          ? shown.map((x) =>
              h(
                'li',
                { class: 'person' },
                avatar(x.name),
                h('span', { class: 'who' }, h('strong', null, x.name), h('small', null, [x.no, x.reg].filter(Boolean).join(', '))),
                h('span', { class: 'record' }, x.present ? [h('strong', null, timeOf(x.at, true)), h('small', null, x.how === 'teacher' ? 'Marked by you' : 'Scanned')] : h('span', { class: 'tag bad' }, 'Absent')),
                action(x.present ? 'Mark absent' : 'Mark present', set('mark', { no: x.no, present: !x.present }), 'btn small ghost'),
              ),
            )
          : [h('li', { class: 'nothing' }, sessionTab.search ? 'No student matches that.' : sessionTab.tab === 'in' ? 'Nobody was marked present.' : 'Everyone was present.')]),
      );
    };
    fill();
    const share = s.total ? Math.round((100 * s.present) / s.total) : 0;
    shell(
      'history',
      {
        title: s.name,
        subtitle: [s.detail, niceDate(s.date), `${timeOf(s.started)} to ${timeOf(s.ended)}`].filter(Boolean).join(', '),
        back: ['#history', 'History'],
        actions: [h('button', { class: 'btn', type: 'button', onclick: () => download(s) }, icon('download'), 'Spreadsheet')],
      },
      h(
        'section',
        { class: s.sap ? 'sapcard done' : 'sapcard' },
        h('span', { class: 'sap-mark' }, icon(s.sap ? 'check' : 'phone', 26)),
        h(
          'div',
          null,
          h('h2', null, s.sap ? 'In SAP' : 'Not in SAP yet'),
          h('p', null, s.sap ? `Marked as entered on ${niceDate(isoDate(new Date(s.sap)))} at ${timeOf(s.sap)}.` : 'Show the closing code and scan it with PocketUni, then press Mark in SAP.'),
        ),
        h(
          'div',
          { class: 'actions' },
          link(`#live/${id}`, { class: s.sap ? 'btn' : 'btn primary' }, icon('code'), 'Show closing code'),
          action(s.sap ? 'Not in SAP' : 'I’ve entered it in SAP', set('sap', { done: !s.sap }), 'btn'),
        ),
      ),
      h(
        'div',
        { class: 'stats three' },
        h('div', { class: 'stat good' }, h('b', null, String(s.present)), h('span', null, 'present')),
        h('div', { class: absent.length ? 'stat bad' : 'stat' }, h('b', null, String(absent.length)), h('span', null, 'absent')),
        h('div', { class: 'stat' }, h('b', null, `${share}%`), h('span', null, 'attendance')),
      ),
      segmented(
        [
          ['in', 'Present', present.length],
          ['out', 'Absent', absent.length],
        ],
        sessionTab.tab,
        (tab) => {
          sessionTab.tab = tab;
          draw();
        },
      ),
      h('div', { class: 'tools' }, searchBox('Search by name or number', sessionTab.search, (v) => ((sessionTab.search = v), fill()))),
      list,
      h(
        'div',
        { class: 'actions foot' },
        careful('Reopen attendance', 'Press again to reopen', async () => {
          await api('POST', `teacher/sessions/${id}/reopen`, {});
          go(`#live/${id}`);
        }, 'btn'),
        careful('Delete this attendance', 'Press again to delete it', async () => {
          await api('DELETE', `teacher/sessions/${id}`);
          go('#history');
        }),
      ),
    );
  };
  draw();
}

// ---------- adding classes ----------

async function addPage() {
  const mine = screen.id;
  const data = await load();
  if (mine !== screen.id) return;
  const name = h('input', { type: 'text', id: 'name', maxlength: '120', required: true, placeholder: 'CSC206 Software Engineering' });
  const detail = h('input', { type: 'text', id: 'detail', maxlength: '160', placeholder: 'Section C' });
  const button = h('button', { class: 'btn primary', type: 'submit' }, 'Add class');
  const problem = h('p', { class: 'error', hidden: true, role: 'alert' });
  shell(
    'add',
    { title: 'Add a class', open: openOf(data) },
    h(
      'form',
      {
        class: 'panel narrow',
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
      h('div', { class: 'actions' }, button),
    ),
    link('#upload', { class: 'choice narrow' }, h('span', { class: 'mini accent' }, icon('upload', 22)), h('span', null, h('strong', null, 'Upload your timetable instead'), h('small', null, 'All your classes and their times at once')), icon('next')),
  );
  name.focus();
}

async function uploadPage() {
  // Fails early with the sign-in screen if the sign-in has run out.
  const mine = screen.id;
  const data = await load();
  if (mine !== screen.id) return;
  const status = h('div', { class: 'upload-result', 'aria-live': 'polite' });
  const input = h('input', { type: 'file', accept: 'application/pdf,.pdf' });
  const drop = h(
    'label',
    { class: 'drop' },
    h('span', { class: 'mini accent' }, icon('upload', 28)),
    h('strong', null, 'Choose your timetable PDF'),
    h('small', null, 'Or drop it here. The teacher timetable from aSc Timetables.'),
    input,
  );
  const read = async (file) => {
    if (!file) return;
    status.replaceChildren(h('p', { class: 'reading' }, h('span', { class: 'busy' }), 'Reading the timetable…'));
    try {
      if (file.size > 30 * 1024 * 1024) throw new Error('That file is larger than 30 MB.');
      const { readTimetable, classesFor } = await import('./lib/classpage.js');
      const { timetable, teachers } = await readTimetable(await file.arrayBuffer(), (done, total) => {
        if (mine === screen.id) status.replaceChildren(h('p', { class: 'reading' }, h('span', { class: 'busy' }), `Reading page ${Math.min(done + 1, total)} of ${total}…`));
      });
      if (mine !== screen.id) return;
      choose(timetable, teachers, classesFor);
    } catch (e) {
      status.replaceChildren(h('p', { class: 'error' }, e.message || 'That file could not be read.'));
    }
  };
  input.addEventListener('change', () => {
    const file = input.files[0];
    input.value = '';
    read(file);
  });
  for (const type of ['dragenter', 'dragover'])
    drop.addEventListener(type, (event) => {
      event.preventDefault();
      drop.classList.add('over');
    });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (event) => {
    event.preventDefault();
    drop.classList.remove('over');
    read(event.dataTransfer.files[0]);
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
          { class: 'rows found' },
          classes.map((c) =>
            h(
              'li',
              { class: 'taken-row' },
              h('span', { class: 'swatch', style: { '--hue': hue(c.name) } }),
              h('span', { class: 'who' }, h('strong', null, c.name), h('small', null, c.detail)),
              h('div', { class: 'times' }, weekTimes(c.slots).map((t) => h('span', null, t.text))),
            ),
          ),
        ),
        h(
          'div',
          { class: 'actions' },
          action(
            `Save ${plural(classes.length, 'class', 'classes')}`,
            async () => {
              await api('PUT', 'teacher/classes', { classes, timetable: true });
              remember.set('teacher', select.value);
              toast('Timetable saved');
              go('#');
            },
            'btn primary big',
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

  shell(
    'upload',
    { title: 'Upload timetable', subtitle: 'The file is read here in your browser. Only your own classes are saved, and student lists you already added are kept.', open: openOf(data) },
    drop,
    status,
  );
}

// ---------- connecting the teacher's phone ----------

/**
 * Shows a code for PocketUni to scan, asks the teacher to allow the phone that
 * scanned it, and then lists what the phone sends.
 */
async function phonePage() {
  const mine = screen.id;
  let data = await load();
  if (mine !== screen.id) return;
  // What was here before the phone came, to tell what it sends.
  const before = new Map(data.classes.map((c) => [c.id, c.updated]));
  let pair = await api('POST', 'teacher/pair', {});
  let status = { state: 'waiting' };
  if (mine !== screen.id) return;

  const stage = h('div', { class: 'pairing', 'aria-live': 'polite' });
  let shown = '';

  const answer = (allow) => async () => {
    status = await api('POST', `teacher/pair/${pair.id}`, { allow, number: status.number });
    draw();
  };
  const again = () =>
    action(
      'Show a new code',
      async () => {
        pair = await api('POST', 'teacher/pair', {});
        status = { state: 'waiting' };
        draw();
      },
      'btn primary big',
    );
  const over = (title, words) => [h('div', { class: 'pair-card' }, h('h2', null, title), h('p', null, words), again())];

  const received = () => {
    const sent = data.classes.filter((c) => c.count && c.updated !== before.get(c.id));
    return h(
      'section',
      { class: 'pair-received' },
      h('h2', null, sent.length ? 'Received from your phone' : 'Waiting for student lists'),
      sent.length
        ? h(
            'ul',
            { class: 'rows' },
            sent.map((c) =>
              h(
                'li',
                null,
                h('span', { class: 'who' }, h('strong', null, c.name), h('small', null, [c.detail, plural(c.count, 'student')].filter(Boolean).join(', '))),
                link(`#class/${c.id}`, { class: 'btn small' }, 'View'),
              ),
            ),
          )
        : h('p', { class: 'muted' }, 'In PocketUni, open Attendance and tap Get every class’s students. The lists arrive here.'),
    );
  };

  const draw = () => {
    const { state, number } = status;
    const key = JSON.stringify([pair.id, state, number, state === 'connected' ? data.classes : null]);
    // Redrawing only on a change keeps the buttons still under the pointer.
    if (key === shown) return;
    shown = key;
    const views = {
      waiting: () => [
        h(
          'div',
          { class: 'pair-card' },
          qr(pair.text, 'Code for connecting your phone'),
          h(
            'ol',
            null,
            h('li', null, 'Open PocketUni on your iPhone.'),
            h('li', null, 'Go to Attendance, then QR attendance.'),
            h('li', null, 'Tap Scan the computer’s code.'),
          ),
        ),
      ],
      asking: () => [
        h(
          'div',
          { class: 'pair-card' },
          h('h2', null, 'A phone scanned the code'),
          h('p', { class: 'pair-number' }, number),
          h('p', null, 'Allow it only if your own phone shows this number.'),
          h('div', { class: 'actions' }, action('Allow', answer(true), 'btn white big'), action('Don’t allow', answer(false), 'btn clear big')),
        ),
      ],
      allowed: () => [h('div', { class: 'pair-card' }, h('h2', null, 'Allowed'), h('p', null, 'Waiting for your phone to finish.'))],
      connected: () => [
        h('div', { class: 'pair-card done' }, icon('check', 40), h('h2', null, 'Your phone is connected'), h('p', null, 'It stays connected until you change the passcode or disconnect it on the phone.')),
        received(),
      ],
      refused: () => over('That phone was not allowed', 'Show a new code to try again.'),
      expired: () => over('The code ran out', 'A code works for three minutes.'),
    };
    stage.replaceChildren(...views[state]());
  };

  let busy = false;
  let looked = 0;
  const timer = setInterval(async () => {
    if (busy || document.visibilityState !== 'visible') return;
    busy = true;
    try {
      const id = pair.id;
      if (['waiting', 'asking', 'allowed'].includes(status.state)) {
        const next = await api('GET', `teacher/pair/${id}`);
        if (id === pair.id) status = next;
      } else if (status.state === 'connected' && Date.now() - looked > 3000) {
        looked = Date.now();
        data = await load();
      }
      if (mine === screen.id) draw();
    } catch (e) {
      if (e.reason === 'signin' && mine === screen.id) signIn();
    } finally {
      busy = false;
    }
  }, 1500);
  screen.cleanups.push(() => clearInterval(timer));
  draw();
  shell('phone', { title: 'Connect your phone', subtitle: 'Scan once, with no address or passcode to type.', open: openOf(data) }, stage);
}

// ---------- which screen ----------

const quizzes = quizScreens({ app, shell, segmented, searchBox, matches, go, link, load, openOf });

function render() {
  screen.leave();
  const mine = screen.id;
  const [name, id, sub] = location.hash.slice(1).split('/');
  const pages = {
    class: id && (() => classPage(id)),
    session: id && (() => sessionPage(id)),
    live: id && (() => livePage(app, id)),
    classes: classesPage,
    quizzes: quizzes.quizzesPage,
    quiz: id && (() => quizzes.quizPage(id)),
    collect: id && (() => quizzes.collectPage(id)),
    paper: id && sub && (() => quizzes.paperPage(id, decodeURIComponent(sub))),
    history: () => historyPage(['sap', 'missed'].includes(id) ? id : 'all'),
    upload: uploadPage,
    add: addPage,
    phone: phonePage,
  };
  Promise.resolve()
    .then(pages[name] || todayPage)
    .catch((e) => mine === screen.id && failed(e));
}

Object.assign(router, { go, render, signIn, failed });

let page = location.hash.split('/')[0];
window.addEventListener('hashchange', () => {
  const next = location.hash.split('/')[0];
  // A new page starts at the top.
  if (next !== page) window.scrollTo(0, 0);
  page = next;
  render();
});
render();
