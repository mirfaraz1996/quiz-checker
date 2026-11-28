// The screen in class: the changing code, who has checked in and when, and the
// closing code for the teacher's phone.

import { action, api, avatar, careful, download, h, icon, niceDate, router, screen, timeOf, lasting, plural } from './ui.js';

/** A QR code drawn as one SVG path. */
export function qr(text, label) {
  const code = qrcode(0, text.length > 700 ? 'L' : 'M');
  code.addData(text, 'Byte');
  code.make();
  const n = code.getModuleCount();
  // The tile around it is white, so a thin margin here is enough.
  const edge = 2;
  let path = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (code.isDark(y, x)) path += `M${x + edge} ${y + edge}h1v1h-1z`;
  const box = h('div', { class: 'code', role: 'img', 'aria-label': label });
  // Built from numbers only.
  box.innerHTML = `<svg viewBox="0 0 ${n + edge * 2} ${n + edge * 2}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
  return box;
}

export async function livePage(app, id) {
  const mine = screen.id;
  let session = await api('GET', `teacher/sessions/${id}`);
  if (mine !== screen.id) return;

  let timer;
  let view = null; // 'open' or 'closed'
  let tab = 'in';
  let parts = {};
  let lastCode = '';
  let changes = 0; // answers older than a change made here are dropped
  /** Rows already drawn, so only new arrivals move. */
  let rows = new Map();
  let drawn = false;

  let lock = null;
  const keepAwake = async () => {
    try {
      if (document.visibilityState === 'visible' && !session.ended) lock = await navigator.wakeLock?.request('screen');
    } catch {
      /* the screen may dim; nothing else depends on this */
    }
  };
  document.addEventListener('visibilitychange', keepAwake);
  const second = setInterval(() => tick(), 1000);
  screen.cleanups.push(() => {
    clearTimeout(timer);
    clearInterval(second);
    document.removeEventListener('visibilitychange', keepAwake);
    lock?.release().catch(() => {});
  });

  const change = async (path, body) => {
    changes++;
    session = await api('POST', `teacher/sessions/${id}/${path}`, body);
    changes++;
    if (mine === screen.id) update();
  };

  // ---------- the list of students ----------

  /** Two students with one name are told apart by the end of their number. */
  function label(student) {
    const twins = session.students.filter((x) => x.name === student.name).length > 1;
    return twins ? `${student.name} (${student.no.slice(-4)})` : student.name;
  }

  function row(x, order) {
    const closed = !!session.ended;
    const remove = x.present ? careful(icon('cross', 18), 'Remove?', () => change('mark', { no: x.no, present: false }), 'arrival-act remove') : null;
    // The button shows only a cross, so it is named for screen readers and hover.
    remove?.setAttribute('aria-label', `Remove ${label(x)}`);
    remove?.setAttribute('title', 'Mark absent');
    return h(
      'li',
      { class: !x.present ? 'arrival away' : x.how === 'teacher' ? 'arrival manual' : 'arrival', 'data-no': x.no },
      avatar(x.name, 44),
      h(
        'span',
        { class: 'arrival-who' },
        h('strong', null, label(x)),
        h('small', null, x.present ? (x.how === 'teacher' ? 'Marked by you' : 'Scanned') : closed ? 'Absent' : 'Not checked in'),
      ),
      x.present ? h('time', null, timeOf(x.at, true)) : null,
      x.present
        ? remove
        : action('Mark present', () => change('mark', { no: x.no, present: true }), 'arrival-act add'),
      x.present ? h('span', { class: 'arrival-order', 'aria-hidden': 'true' }, String(order)) : null,
    );
  }

  function drawList() {
    const here = session.students.filter((x) => x.present).sort((a, b) => a.at - b.at);
    const away = session.students.filter((x) => !x.present).sort((a, b) => a.name.localeCompare(b.name));
    parts.tabIn.replaceChildren(session.ended ? 'Present' : 'Checked in', h('em', null, String(here.length)));
    parts.tabOut.replaceChildren(session.ended ? 'Absent' : 'Not yet', h('em', null, String(away.length)));
    parts.tabIn.setAttribute('aria-selected', String(tab === 'in'));
    parts.tabOut.setAttribute('aria-selected', String(tab === 'out'));
    parts.thumb.style.transform = `translateX(${tab === 'in' ? 0 : 100}%)`;

    // Newest arrival first. The number is the order they came in.
    const shown = tab === 'in' ? here.map((x, i) => [x, i + 1]).reverse() : away.map((x) => [x, 0]);
    const kept = new Map();
    const nodes = shown.map(([x, order]) => {
      const key = `${x.no}|${x.present}|${x.how}|${x.at}|${order}`;
      let node = rows.get(key);
      if (!node) {
        node = row(x, order);
        const known = [...rows.keys()].some((k) => k.startsWith(`${x.no}|true|`));
        if (drawn && x.present && !known) {
          node.classList.add('fresh');
          node.addEventListener('animationend', () => node.classList.remove('fresh'), { once: true });
        }
      }
      kept.set(key, node);
      return node;
    });
    // Rows of the other tab are remembered, so switching back does not replay arrivals.
    here.forEach((x, i) => {
      const key = `${x.no}|${x.present}|${x.how}|${x.at}|${i + 1}`;
      if (!kept.has(key) && rows.has(key)) kept.set(key, rows.get(key));
    });
    rows = kept;
    arrange(parts.list, nodes);
    parts.empty.hidden = nodes.length > 0;
    parts.empty.replaceChildren(
      ...(tab === 'in'
        ? [icon('phone', 34), h('strong', null, session.ended ? 'Nobody was marked present' : 'Waiting for the first scan'), session.ended ? null : h('span', null, 'Names appear here as students check in.')]
        : [icon('check', 34), h('strong', null, 'Everyone is here')]),
    );
    drawn = true;
  }

  /** Moves only what changed, so scrolling, focus and finished animations stay put. */
  function arrange(list, nodes) {
    const wanted = new Set(nodes);
    for (const child of [...list.children]) if (!wanted.has(child)) child.remove();
    nodes.forEach((node, i) => {
      if (list.children[i] !== node) list.insertBefore(node, list.children[i] ?? null);
    });
  }

  function people() {
    const pick = (which) => () => {
      tab = which;
      parts.list.scrollTop = 0;
      drawList();
    };
    parts.tabIn = h('button', { type: 'button', role: 'tab', onclick: pick('in') });
    parts.tabOut = h('button', { type: 'button', role: 'tab', onclick: pick('out') });
    parts.thumb = h('span', { class: 'thumb' });
    parts.list = h('ul', { class: 'arrivals' });
    parts.empty = h('div', { class: 'stage-empty', hidden: true });
    return h('section', { class: 'people', 'aria-label': 'Students' }, h('div', { class: 'segmented', role: 'tablist' }, parts.thumb, parts.tabIn, parts.tabOut), parts.empty, parts.list);
  }

  // ---------- the two states ----------

  const top = (...buttons) =>
    h(
      'header',
      { class: 'stage-top' },
      h('button', { class: 'btn round', type: 'button', 'aria-label': 'Back to today', title: 'Back to today', onclick: () => router.go('#') }, icon('back', 22)),
      h('div', { class: 'stage-title' }, h('h1', null, session.name), h('p', null, [session.detail, niceDate(session.date)].filter(Boolean).join(', '))),
      h('div', { class: 'stage-actions' }, ...buttons),
    );

  const fullScreen = () =>
    document.documentElement.requestFullscreen
      ? h(
          'button',
          {
            class: 'btn round full',
            type: 'button',
            'aria-label': 'Full screen',
            title: 'Full screen',
            onclick: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {})),
          },
          icon('full', 20),
        )
      : null;

  function draw(state) {
    view = state;
    parts = {};
    rows = new Map();
    drawn = false;
    parts.offline = h('p', { class: 'offline', hidden: true, role: 'status' });
    parts.count = h('b', { class: 'count', 'aria-live': 'polite' });
    parts.of = h('span', { class: 'count-of' });
    parts.bar = h('span');
    parts.clock = h('span', { class: 'since' });
    const open = state === 'open';
    parts.code = open ? h('div') : qr(session.code, 'Closing code for your phone');
    app.className = '';
    app.replaceChildren(
      h(
        'div',
        { class: open ? 'stage' : 'stage closed' },
        open
          ? top(fullScreen(), action([icon('stop'), 'Stop and show code'], () => change('end', {}), 'btn primary big'))
          : top(
              careful('Reopen attendance', 'Press again to reopen', () => change('reopen', {}), 'btn'),
              h('button', { class: 'btn', type: 'button', onclick: () => download(session) }, icon('download'), 'Spreadsheet'),
              h('button', { class: 'btn primary', type: 'button', onclick: () => router.go(`#session/${id}`) }, 'Done'),
            ),
        h(
          'div',
          { class: 'board' },
          h(
            'section',
            { class: open ? 'codecard live' : 'codecard' },
            h('div', { class: 'codetile' }, parts.code),
            h('p', { class: 'how' }, open ? 'Scan with your phone’s camera, then tap “I’m\u00a0here”' : 'Teacher: in PocketUni, open Attendance, then QR attendance, and tap Scan closing code'),
          ),
          h(
            'section',
            { class: 'room' },
            h(
              'div',
              { class: 'tally' },
              h('div', { class: 'tally-line' }, parts.count, parts.of, h('span', { class: open ? 'pill live' : 'pill' }, open ? 'Open' : 'Closed')),
              h('div', { class: 'bar' }, parts.bar),
              parts.clock,
              parts.offline,
            ),
            people(),
          ),
        ),
      ),
    );
    if (open) keepAwake();
    else lock?.release().catch(() => {});
  }

  function tick() {
    if (!parts.clock) return;
    if (session.ended) {
      parts.clock.textContent = `Closed at ${timeOf(session.ended)}`;
      return;
    }
    const seconds = Math.max(0, Math.floor((Date.now() - session.started) / 1000));
    const running = seconds < 3600 ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : lasting(Math.floor(seconds / 60));
    parts.clock.textContent = `Started at ${timeOf(session.started)}, running ${running}`;
  }

  function update() {
    const state = session.ended ? 'closed' : 'open';
    // A closed session gets a new code when a mark changes.
    if (state !== view) {
      tab = 'in';
      draw(state);
    } else if (state === 'closed' && session.code !== lastCode) parts.code.replaceWith((parts.code = qr(session.code, 'Closing code for your phone')));
    lastCode = session.code ?? '';
    if (state === 'open') parts.code.replaceWith((parts.code = qr(`${location.origin}/s#${session.token}`, 'Attendance code for students')));
    parts.count.textContent = String(session.present);
    parts.of.textContent = `of ${plural(session.total, 'student')} ${session.ended ? 'present' : 'here'}`;
    parts.bar.style.width = `${session.total ? (100 * session.present) / session.total : 0}%`;
    tick();
    drawList();
    schedule();
  }

  function schedule() {
    clearTimeout(timer);
    if (session.ended) return;
    timer = setTimeout(poll, Math.min(2000, (session.next ?? 2000) + 150));
  }

  let lastAnswer = Date.now();
  async function poll() {
    const before = changes;
    try {
      const fresh = await api('GET', `teacher/sessions/${id}`);
      if (mine !== screen.id) return;
      // A button waiting for its second press is not redrawn from under the finger.
      if (before !== changes) return schedule();
      session = fresh;
      lastAnswer = Date.now();
      parts.offline.hidden = true;
      parts.code?.classList.remove('waiting');
      update();
    } catch (e) {
      if (mine !== screen.id) return;
      if (e.reason === 'signin') return router.signIn();
      if (e.status === 404) return router.failed(e);
      parts.offline.hidden = false;
      parts.offline.textContent = `${e.message} Trying again.`;
      // An old code is useless to students, so it fades.
      if (Date.now() - lastAnswer > 20_000) parts.code?.classList.add('waiting');
      schedule();
    }
  }

  update();
}
