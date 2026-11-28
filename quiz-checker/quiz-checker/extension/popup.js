// What happens when the teacher clicks the extension: read the table on the
// page, keep what was read until Chrome closes, and show it as codes. Nothing
// is sent anywhere.
import { asText, codeTexts, keyOf, merge, missing } from './codes.js';
import { readPage } from './read.js';

/** The same page opened in a tab of its own, for a bigger code. */
const big = new URLSearchParams(location.search).has('big');
/** How long each code of a long list stays up. */
const EVERY = 800;

const $ = (id) => document.getElementById(id);

/** Every class read so far, by its key. */
let lists = {};
let current = '';
/** What the last reading saw, for a report. */
let seen = { frames: 0, documents: 0, tables: [], error: '' };

const remember = () => chrome.storage.session.set({ lists, current });

/** The student table on the page in front, or null. */
async function readTab() {
  seen = { frames: 0, documents: 0, tables: [], error: '' };
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const run = (target) => chrome.scripting.executeScript({ target, func: readPage });
  let results;
  try {
    results = await run({ tabId: tab.id, allFrames: true });
  } catch {
    // One closed frame should not stop the rest of the page being read.
    results = await run({ tabId: tab.id });
  }
  const read = results.filter((r) => r.result);
  seen.frames = read.length;
  for (const r of read) {
    seen.documents += r.result.documents;
    seen.tables.push(...r.result.tables);
  }
  // The page itself sees its frames; the others matter only when they are from another site.
  const top = read.find((r) => r.frameId === 0 && r.result.found);
  if (top) return top.result.found;
  return (
    read
      .map((r) => r.result.found)
      .filter(Boolean)
      .sort((a, b) => b.students.length - a.students.length)[0] ?? null
  );
}

function view(id) {
  for (const part of ['reading', 'nothing', 'list']) $(part).hidden = part !== id;
}

// ---------- the codes ----------

let texts = [];
let at = 0;
let paused = false;
let timer = 0;

/**
 * The code as a drawing whose squares are each a whole number of screen pixels.
 * Squares of uneven width are much harder for a camera to read.
 * @param room how wide the white box is
 */
function picture(text, room) {
  const code = qrcode(0, 'M');
  code.addData(text, 'Byte');
  code.make();
  const n = code.getModuleCount();
  const edge = 2;
  let path = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (code.isDark(y, x)) path += `M${x + edge} ${y + edge}h1v1h-1z`;
  const side = n + edge * 2;
  const dots = window.devicePixelRatio || 1;
  const width = (Math.max(1, Math.floor((room * dots) / side + 0.01)) * side) / dots;
  // Built from numbers only.
  return `<svg viewBox="0 0 ${side} ${side}" width="${width}" height="${width}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

function show() {
  $('code').innerHTML = picture(texts[at], $('code').clientWidth);
  $('code').setAttribute('aria-label', `Code ${at + 1} of ${texts.length} for PocketUni`);
  $('part').textContent = `Code ${at + 1} of ${texts.length}`;
  [...$('dots').children].forEach((dot, i) => dot.classList.toggle('on', i === at));
}

function run() {
  clearInterval(timer);
  $('pause').textContent = paused ? 'Play' : 'Pause';
  if (!paused && texts.length > 1) timer = setInterval(() => ((at = (at + 1) % texts.length), show()), EVERY);
}

function step(by) {
  paused = true;
  at = (at + by + texts.length) % texts.length;
  show();
  run();
}

/** Makes the codes for the class in front, or asks for its name first. */
function makeCodes() {
  const list = lists[current];
  const named = !!list.title.trim();
  texts = named ? codeTexts({ ...list, title: list.title.trim() }) : [];
  at = 0;
  const several = texts.length > 1;
  $('turn').hidden = !several;
  $('dots').hidden = !several;
  $('dots').replaceChildren(...texts.map(() => document.createElement('i')));
  $('code').classList.toggle('empty', !named);
  if (named) show();
  else {
    $('code').textContent = 'Type the class’s name above to get its codes.';
    $('code').removeAttribute('aria-label');
  }
  run();
}

// ---------- the list ----------

const students = (n) => `${n} ${n === 1 ? 'student' : 'students'}`;

/** Offers the other classes read since Chrome was opened. */
function drawPicker() {
  const others = Object.keys(lists).filter((key) => key !== current);
  $('pick').hidden = !others.length;
  const option = (value, label) => Object.assign(document.createElement('option'), { value, textContent: label });
  $('pick').replaceChildren(
    option('', `Other classes (${others.length})`),
    ...others.map((key) => option(key, `${lists[key].title || 'Class without a name'} (${lists[key].students.length})`)),
  );
  $('pick').value = '';
}

/** @param before what to say about showing a class that was read earlier */
function draw(before = '') {
  const list = lists[current];
  if (!list) return view('nothing');
  view('list');
  drawPicker();
  $('title').value = list.title;
  const read = list.students.length;
  const left = missing(list);
  $('count').textContent = [left ? `${read} of ${students(list.expected)}` : students(read), list.code]
    .filter(Boolean)
    .join(', ');
  $('short').textContent =
    before ||
    (left
      ? `SAP lists ${students(list.expected)} and ${read} ${read === 1 ? 'is' : 'are'} read. Scroll the table further down, then click the PocketUni button again.`
      : '');
  $('short').hidden = !$('short').textContent;
  makeCodes();
}

async function read() {
  view('reading');
  let found = null;
  try {
    found = await readTab();
  } catch (e) {
    seen.error = String(e?.message ?? e);
  }
  if (found) {
    current = keyOf(found);
    lists[current] = merge(lists[current], found);
    await remember();
    return draw();
  }
  $('why').textContent = seen.error
    ? 'Chrome does not let an extension read this page. Open the class in SAP and click the PocketUni button there.'
    : 'Open a class in SAP so that its table of students is on screen, then click the PocketUni button again.';
  if (!lists[current]) current = Object.keys(lists)[0] ?? '';
  draw('This page has no student table, so this is a class read earlier.');
}

$('pick').addEventListener('change', () => {
  current = $('pick').value;
  remember();
  draw();
});
$('title').addEventListener('input', () => {
  Object.assign(lists[current], { title: $('title').value, renamed: true });
  remember();
  makeCodes();
});
$('back').addEventListener('click', () => step(-1));
$('next').addEventListener('click', () => step(1));
$('pause').addEventListener('click', () => ((paused = !paused), run()));
$('copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText(asText(lists[current]));
  say($('copy'), 'Copied');
});
$('again').addEventListener('click', async () => {
  delete lists[current];
  current = '';
  await remember();
  if (!big) return read();
  current = Object.keys(lists)[0] ?? '';
  draw();
});
$('bigger').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('popup.html?big') }));
$('check').addEventListener('click', read);
$('report').addEventListener('click', async () => {
  // Column headings and counts only: no names and no numbers.
  const report = [
    `PocketUni student list ${chrome.runtime.getManifest().version}`,
    navigator.userAgent,
    `Frames read: ${seen.frames}. Pages in them: ${seen.documents}.`,
    seen.error ? `Error: ${seen.error.replace(/https?:\/\/\S+/g, 'address').replace(/\d+/g, '#')}` : '',
    ...(seen.tables.length ? seen.tables.map((t) => `Table: ${t.replace(/\d{3,}/g, '#')}`) : ['No SAP tables seen.']),
  ];
  await navigator.clipboard.writeText(report.filter(Boolean).join('\n'));
  say($('report'), 'Report copied');
});

function say(button, words) {
  const was = button.dataset.label ?? (button.dataset.label = button.textContent);
  button.textContent = words;
  setTimeout(() => (button.textContent = was), 1600);
}

document.body.classList.toggle('big', big);
// The window's size or zoom changed.
addEventListener('resize', () => texts.length && show());
({ lists = {}, current = '' } = await chrome.storage.session.get(['lists', 'current']));
if (big) {
  $('nothing').querySelector('h1').textContent = 'Nothing read yet';
  $('why').textContent = 'Click the PocketUni button on the SAP page first.';
  $('check').hidden = $('report').hidden = true;
  draw();
} else read();
