// Small pieces shared by the teacher's pages: elements, icons, words and the server.

/** Builds an element. Text is always added as text, never as HTML. */
export function h(tag, props, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'class') node.className = value;
    else if (key === 'style') for (const [name, v] of Object.entries(value)) node.style.setProperty(name, v);
    else if (value !== false && value != null) node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
  return node;
}

const SHAPES = {
  today: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  classes: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.8a3.5 3.5 0 010 6.4M18 14.8c2 .7 3.2 2.4 3.5 5.2"/>',
  history: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14.5l2.5 2.5 5-5"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 15v2.5A2.5 2.5 0 006.5 20h11a2.5 2.5 0 002.5-2.5V15"/>',
  download: '<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2.5" fill="currentColor"/>',
  check: '<path d="M4.5 12.5l5 5L20 6.5"/>',
  cross: '<path d="M6 6l12 12M18 6L6 18"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  code: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2.5v2.5M20 14v.5M14 20h.5M17 20h3v-3"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  out: '<path d="M14 4h3.5A2.5 2.5 0 0120 6.5v11a2.5 2.5 0 01-2.5 2.5H14M10 8l-4 4 4 4M6 12h10"/>',
  theme: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17a8.5 8.5 0 000-17z" fill="currentColor"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 17.5h2"/>',
  quiz: '<path d="M7 3.5h10A2 2 0 0119 5.5v13a2 2 0 01-2 2H7a2 2 0 01-2-2v-13a2 2 0 012-2zM8.5 8.5h7M8.5 12h7M8.5 16l1.5 1.5 3-3"/>',
  alert: '<path d="M12 4l9 16H3zM12 10v4.5M12 17.4v.1"/>',
  full: '<path d="M4 9V5a1 1 0 011-1h4M15 4h4a1 1 0 011 1v4M20 15v4a1 1 0 01-1 1h-4M9 20H5a1 1 0 01-1-1v-4"/>',
};

export function icon(name, size = 20) {
  const node = document.createElement('span');
  node.className = 'icon';
  // The shapes above are the only thing ever written as HTML.
  node.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SHAPES[name]}</svg>`;
  return node;
}

const hash = (text) => [...String(text)].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) % 360, 7);
/** Colours that are easy to tell apart, handed out to the teacher's classes. */
const PALETTE = [230, 152, 328, 24, 268, 190, 354, 88, 210, 46];
const painted = new Map();
export function paint(names) {
  painted.clear();
  [...new Set(names)].sort().forEach((name, i) => painted.set(name, PALETTE[i % PALETTE.length]));
}
/** A class keeps its colour on every page; other words always get the same one. */
export const hue = (text) => painted.get(text) ?? hash(text);

export function avatar(name, size = 40) {
  const initials = String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
  return h('span', { class: 'avatar', 'aria-hidden': 'true', style: { '--hue': hash(name), width: `${size}px`, height: `${size}px`, 'font-size': `${size * 0.36}px` } }, initials || '?');
}

/** A circle that fills to a percentage. */
export function ring(percent, size = 64, caption = '') {
  const node = h('span', { class: 'ring', style: { width: `${size}px`, height: `${size}px` } });
  const value = percent ?? 0;
  node.innerHTML = `<svg viewBox="0 0 36 36" aria-hidden="true"><circle class="ring-track" cx="18" cy="18" r="15.5"/><circle class="ring-fill" cx="18" cy="18" r="15.5" pathLength="100" stroke-dasharray="${Math.max(0, Math.min(100, value))} 100"${value ? '' : ' visibility="hidden"'}/></svg>`;
  node.append(h('span', { class: 'ring-label' }, h('b', null, percent == null ? 'New' : `${percent}%`), caption && h('small', null, caption)));
  return node;
}

// ---------- words ----------

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const pad = (n) => String(n).padStart(2, '0');
/** Minutes after midnight as 9:05. */
export const clock = (minutes) => `${((Math.floor(minutes / 60) + 11) % 12) + 1}:${pad(minutes % 60)}`;
export const half = (minutes) => (minutes < 720 ? 'am' : 'pm');
export const range = (start, end) => `${clock(start)}${half(start) === half(end) ? '' : ` ${half(start)}`} to ${clock(end)} ${half(end)}`;
/** A moment as 9:05 am, with seconds if asked. */
export const timeOf = (ms, seconds = false) => {
  const d = new Date(ms);
  const m = d.getHours() * 60 + d.getMinutes();
  return `${clock(m)}${seconds ? `:${pad(d.getSeconds())}` : ''} ${half(m)}`;
};
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const noon = (iso) => new Date(`${iso}T12:00:00`);
export const niceDate = (iso) => {
  const d = noon(iso);
  return `${DAYS[(d.getDay() + 6) % 7]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
};
export const shortDate = (iso) => {
  const d = noon(iso);
  return `${DAYS[(d.getDay() + 6) % 7].slice(0, 3)} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`;
};
/** "25 min", "2 h 5 min", "3 days". */
export const lasting = (minutes) => {
  if (minutes >= 2880) return plural(Math.floor(minutes / 1440), 'day');
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ''}` : `${Math.max(1, minutes)} min`;
};

// ---------- the server ----------

export async function api(method, path, body) {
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

export const remember = {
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
export const screen = {
  id: 0,
  cleanups: [],
  leave() {
    this.id++;
    this.cleanups.forEach((fn) => fn());
    this.cleanups = [];
  },
};

/** What other files need from the router, set once by teacher.js. */
export const router = { go: () => {}, render: () => {}, signIn: () => {}, failed: () => {} };

export function toast(message, bad = false) {
  document.querySelector('.toast')?.remove();
  const node = h('div', { class: bad ? 'toast bad' : 'toast', role: bad ? 'alert' : 'status' }, message);
  document.body.append(node);
  setTimeout(() => node.remove(), bad ? 6000 : 3200);
}

/** A button that stays disabled while it works and says what went wrong. */
export function action(content, run, className = 'btn', props = {}) {
  const button = h('button', { class: className, type: 'button', ...props }, content);
  button.addEventListener('click', async (event) => {
    event.stopPropagation();
    button.disabled = true;
    try {
      await run(button);
    } catch (e) {
      if (e.reason === 'signin') return router.signIn();
      toast(e.message, true);
    } finally {
      button.disabled = false;
    }
  });
  return button;
}

/** A button that asks to be pressed twice. */
export function careful(content, again, run, className = 'btn danger') {
  let timer;
  let sure = false;
  let shown;
  let label = null;
  const back = (button) => {
    sure = false;
    button.replaceChildren(...shown);
    button.classList.remove('sure');
    if (label !== null) button.setAttribute('aria-label', label);
  };
  return action(
    content,
    async (button) => {
      if (!sure) {
        sure = true;
        shown = [...button.childNodes];
        button.replaceChildren(again);
        button.classList.add('sure');
        // A name given to an icon button would hide the question from screen readers.
        label = button.getAttribute('aria-label');
        button.removeAttribute('aria-label');
        timer = setTimeout(() => back(button), 4000);
        return;
      }
      clearTimeout(timer);
      back(button);
      await run();
    },
    className,
  );
}

// ---------- spreadsheets ----------

export function download(s) {
  const cell = (v) => {
    // Spreadsheets treat cells that begin like this as formulas.
    const safe = /^[=+\-@]/.test(v) ? `'${v}` : v;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const rows = [
    'Student number,Registration number,Name,Attendance,Time',
    ...s.students.map((x) => [x.no, x.reg, x.name, x.present ? 'Present' : 'Absent', x.present ? timeOf(x.at, true) : ''].map(cell).join(',')),
  ];
  const link = h('a', {
    href: URL.createObjectURL(new Blob(['﻿' + rows.join('\r\n')], { type: 'text/csv' })),
    download: `Attendance ${s.date} ${s.name}.csv`.replace(/[\\/:*?"<>|]+/g, '-'),
  });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
