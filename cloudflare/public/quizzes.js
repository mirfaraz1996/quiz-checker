// The teacher's quiz pages: collecting students' sheets in class, checking what
// was read, finalizing, and the three sheets that are kept.

import { action, api, avatar, careful, h, hue, icon, niceDate, plural, router, screen, shortDate, timeOf, toast } from './ui.js';
import { qr } from './live.js';
import { onRead, photoAddress, readNew, readSheetPhoto, trouble } from './scorer.js';
import { photoPdf } from './pdf.js';

const KINDS = [
  ['best', 'Best'],
  ['average', 'Average'],
  ['worst', 'Worst'],
];

const round = (n) => Math.round(n * 100) / 100;
const mcqMax = (setup) => round(setup.questions * setup.marksPerQuestion);
const rawMax = (setup) => round(mcqMax(setup) + setup.partBMax);
const totalMax = (setup) => (setup.weight > 0 ? round(setup.weight) : rawMax(setup));
const weighted = (setup, marks) => (setup.weight > 0 && rawMax(setup) ? round((marks * setup.weight) / rawMax(setup)) : marks);
const keyDone = (setup) => setup.key.every((k) => k !== '');
const clockLeft = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const sent = (quiz) => quiz.students.filter((s) => s.paper);
const unfinished = (quiz) => sent(quiz).filter((s) => s.paper.needs.length);
const byName = (a, b) => a.name.localeCompare(b.name);

/** The marks or what still has to be done, as small labels. */
function paperTags(setup, p) {
  const tags = [];
  if (p.needs.includes('reading')) tags.push(h('span', { class: 'tag' }, p.photos.includes(1) ? 'Being read' : 'No photo'));
  if (p.needs.includes('check')) {
    const unsure = p.answers.filter((a) => a.check).length;
    tags.push(h('span', { class: 'tag warn' }, p.gridMissing ? 'Table not found' : `${unsure} to check`));
  }
  if (p.needs.includes('written')) tags.push(h('span', { class: 'tag warn' }, 'Written marks'));
  if (p.twin) tags.push(h('span', { class: 'tag bad' }, `Same photo as ${p.twin}`));
  return tags;
}

function csv(quiz) {
  const cell = (v) => {
    const text = v === null || v === undefined ? '' : String(v);
    // Spreadsheets treat cells that begin like this as formulas.
    const safe = typeof v === 'string' && /^[=+\-@]/.test(text) ? `'${text}` : text;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const { setup } = quiz;
  const head = ['Student number', 'Registration number', 'Name', `Multiple choice /${mcqMax(setup)}`];
  if (setup.partBMax) head.push(`Written /${setup.partBMax}`);
  head.push(`Total /${totalMax(setup)}`, 'Status');
  for (let i = 1; i <= setup.questions; i++) head.push(`Q${i}`);
  const rows = quiz.students.map((s) => {
    const p = s.paper;
    const row = [s.no, s.reg, s.name, p?.mcq ?? null];
    if (setup.partBMax) row.push(p?.partB ?? null);
    row.push(p?.total ?? null, !p ? 'Not sent' : p.total === null ? 'Not finished' : 'Marked');
    for (let i = 0; i < setup.questions; i++) row.push(p?.answers?.[i]?.letter ?? '');
    return row;
  });
  return [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

function save(name, data, type) {
  const link = h('a', { href: URL.createObjectURL(new Blob([data], { type })), download: name.replace(/[\\/:*?"<>|]+/g, '-') });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 4000);
}

async function samplesPdf(quiz) {
  const pages = [];
  for (const [kind, label] of KINDS) {
    const s = quiz.students.find((x) => x.no === quiz.picks?.[kind]);
    if (!s?.paper) continue;
    for (const n of s.paper.photos) {
      const response = await fetch(photoAddress(quiz.id, s.no, n), { credentials: 'same-origin' });
      if (!response.ok) throw new Error('One of the photos could not be fetched. Try again.');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const image = new Image();
      image.src = url;
      try {
        await image.decode();
      } finally {
        URL.revokeObjectURL(url);
      }
      pages.push({
        title: `${label} sheet: ${s.name}`,
        detail: `${quiz.title}, ${[quiz.className, quiz.detail].filter(Boolean).join(' ')}, ${niceDate(quiz.date)}. ${s.paper.total ?? '?'} of ${totalMax(quiz.setup)}. Page ${n} of ${s.paper.pages}.`,
        jpeg: new Uint8Array(await blob.arrayBuffer()),
        width: image.naturalWidth,
        height: image.naturalHeight,
      });
    }
  }
  if (!pages.length) throw new Error('There are no kept photos to put in a PDF.');
  save(`${quiz.title} ${quiz.className} samples.pdf`, photoPdf(pages), 'application/pdf');
}

/** @param ui the frame and small parts that teacher.js owns */
export function quizScreens({ app, shell, segmented, searchBox, matches, go, link, load, openOf }) {
  // ---------- every quiz ----------

  async function quizzesPage() {
    const mine = screen.id;
    const [data, { quizzes }] = await Promise.all([load(), api('GET', 'teacher/quizzes')]);
    if (mine !== screen.id) return;
    const state = (q) =>
      q.open
        ? h('span', { class: 'tag live' }, 'Collecting')
        : q.finalized
          ? h('span', { class: 'tag good' }, q.released ? 'Marks released' : 'Finalized')
          : q.waiting
            ? h('span', { class: 'tag warn' }, `${q.waiting} to finish`)
            : q.submitted
              ? h('span', { class: 'tag warn' }, 'Ready to finalize')
              : h('span', { class: 'tag' }, 'Not collected');
    shell(
      'quizzes',
      { title: 'Quizzes', subtitle: quizzes.length ? plural(quizzes.length, 'quiz', 'quizzes') : '', open: openOf(data) },
      quizzes.length
        ? h(
            'ul',
            { class: 'rows' },
            quizzes.map((q) =>
              h(
                'li',
                { class: 'taken-row' },
                h('span', { class: 'swatch', style: { '--hue': hue(q.className) } }),
                link(`#quiz/${q.id}`, { class: 'who' }, h('strong', null, q.title), h('small', null, [q.className, q.detail, shortDate(q.date)].filter(Boolean).join(', '))),
                h('span', { class: 'record' }, h('small', null, `${q.submitted} of ${q.students} sheets`), h('span', { class: 'bar' }, h('span', { style: { width: `${q.students ? Math.min(100, (100 * q.submitted) / q.students) : 0}%` } }))),
                state(q),
              ),
            ),
          )
        : h(
            'div',
            { class: 'free-day' },
            icon('quiz', 30),
            h('p', null, 'Quizzes you send from PocketUni appear here.'),
            h('p', { class: 'muted' }, 'In the app, open a quiz and tap Collect from students.'),
          ),
    );
  }

  // ---------- one quiz ----------

  let view = { id: '', tab: 'sent', search: '', picking: false, minutes: '3' };

  async function quizPage(id) {
    const mine = screen.id;
    let [data, quiz] = await Promise.all([load(), api('GET', `teacher/quizzes/${id}`)]);
    if (mine !== screen.id) return;
    if (view.id !== id) view = { id, tab: 'sent', search: '', picking: false, minutes: '3' };
    let shown = '';
    const look = (q) => JSON.stringify({ ...q, token: 0, next: 0, left: 0 }) + trouble;

    const post = async (path, body) => {
      quiz = await api('POST', `teacher/quizzes/${id}/${path}`, body);
      if (mine === screen.id) draw();
    };

    const collect = () =>
      action(
        [icon('code', 18), sent(quiz).length ? 'Collect more' : 'Collect from students'],
        async () => {
          await api('POST', `teacher/quizzes/${id}/collect`, { minutes: Number(view.minutes) });
          go(`#collect/${id}`);
        },
        sent(quiz).length ? 'btn' : 'btn primary',
      );

    function statusCard() {
      const waiting = unfinished(quiz);
      const reading = waiting.filter((s) => s.paper.needs.includes('reading') && s.paper.photos.includes(1)).length;
      const card = (kind, picture, title, words, ...buttons) =>
        h(
          'section',
          { class: `sapcard ${kind}` },
          h('span', { class: 'sap-mark' }, icon(picture, 26)),
          h('div', null, h('h2', null, title), h('p', null, words)),
          h('div', { class: 'actions' }, ...buttons),
        );
      if (quiz.open) return card('', 'code', 'Collecting now', 'Students are sending their sheets.', link(`#collect/${id}`, { class: 'btn primary' }, 'Open the screen'));
      if (quiz.finalized) {
        const gone = Date.now() >= quiz.deletes;
        return card(
          'done',
          'check',
          quiz.released ? 'Finalized, and students can see their marks' : 'Finalized',
          gone ? 'Only the kept sheets still have photos. Every mark is saved.' : `Photos of the other sheets are deleted on ${niceDate(isoDay(quiz.deletes))}. Every mark is saved.`,
          action(quiz.released ? 'Stop showing marks' : 'Release marks to students', () => post('release', { release: !quiz.released }), quiz.released ? 'btn' : 'btn primary'),
          action([icon('download', 18), 'Kept sheets as PDF'], () => samplesPdf(quiz), 'btn'),
        );
      }
      if (!keyDone(quiz.setup))
        return card('', 'alert', 'The answer key is not complete', 'Finish it in PocketUni and send the quiz again. Sheets can be collected meanwhile.', collect());
      if (!sent(quiz).length)
        return card('', 'code', 'Collect the sheets', 'Show a code in class. Students photograph their own sheet and send it.', minutes(), collect());
      if (waiting.length)
        return card(
          '',
          'alert',
          reading === waiting.length ? `Reading ${plural(reading, 'sheet')}` : `${plural(waiting.length, 'sheet')} to finish`,
          trouble || (reading ? 'This browser reads the photos. Keep the page open.' : 'Confirm the unsure answers and enter the written marks.'),
          link(`#paper/${id}/${encodeURIComponent(waiting[0].no)}`, { class: 'btn primary' }, 'Check sheets'),
          collect(),
        );
      return card(
        'done',
        'check',
        'Every sheet is marked',
        'Finalize to keep the best, average and worst sheets. Other photos are deleted a week later.',
        h('button', { class: 'btn primary', type: 'button', onclick: () => ((view.picking = true), draw()) }, 'Finalize'),
        collect(),
      );
    }

    function minutes() {
      const select = h('select', { 'aria-label': 'How long to collect' }, ['2', '3', '5', '10'].map((m) => h('option', { value: m }, `${m} minutes`)));
      select.value = view.minutes;
      select.addEventListener('change', () => (view.minutes = select.value));
      return select;
    }

    function picker() {
      const choices = sent(quiz)
        .filter((s) => s.paper.photos.length && s.paper.total !== null)
        .sort((a, b) => b.paper.total - a.paper.total || byName(a, b));
      const start = quiz.picks ?? quiz.suggested ?? {};
      const selects = KINDS.map(([kind, label]) => {
        const select = h(
          'select',
          { id: `pick-${kind}`, 'aria-label': label },
          h('option', { value: '' }, 'None'),
          choices.map((s) => h('option', { value: s.no }, `${s.name}, ${s.paper.total} of ${totalMax(quiz.setup)}`)),
        );
        select.value = start[kind] ?? '';
        return [kind, select, h('label', { class: 'field', for: `pick-${kind}` }, label, select)];
      });
      return h(
        'section',
        { class: 'panel picker' },
        h('h2', null, 'Which sheets to keep'),
        h('p', { class: 'muted' }, `Suggested from the marks${quiz.average === null ? '' : `, with a class average of ${quiz.average}`}. Change any of them.`),
        h('div', { class: 'picks' }, selects.map((s) => s[2])),
        h(
          'div',
          { class: 'actions' },
          action(
            quiz.finalized ? 'Keep these' : 'Finalize and keep these',
            async () => {
              const picks = Object.fromEntries(selects.map(([kind, select]) => [kind, select.value || null]));
              view.picking = false;
              await post('finalize', { picks });
              toast(quiz.finalized ? 'Saved' : 'Finalized');
            },
            'btn primary',
          ),
          h('button', { class: 'btn', type: 'button', onclick: () => ((view.picking = false), draw()) }, 'Cancel'),
        ),
      );
    }

    function kept() {
      return h(
        'section',
        { class: 'kept' },
        h(
          'div',
          { class: 'kept-head' },
          h('h2', null, 'Kept sheets'),
          h('button', { class: 'btn small', type: 'button', onclick: () => ((view.picking = true), draw()) }, 'Change'),
        ),
        h(
          'ul',
          null,
          KINDS.map(([kind, label]) => {
            const s = quiz.students.find((x) => x.no === quiz.picks?.[kind]);
            if (!s?.paper) return h('li', { class: 'none' }, h('b', null, label), h('span', null, 'None kept'));
            return h(
              'li',
              null,
              link(
                `#paper/${id}/${encodeURIComponent(s.no)}`,
                null,
                s.paper.photos.includes(1) ? h('img', { src: photoAddress(id, s.no, 1), alt: `${label} sheet`, loading: 'lazy' }) : h('span', { class: 'gone' }, 'No photo'),
                h('b', null, label),
                h('span', null, s.name),
                h('strong', null, `${s.paper.total ?? '?'} of ${totalMax(quiz.setup)}`),
              ),
            );
          }),
        ),
      );
    }

    function draw() {
      shown = look(quiz);
      const handed = sent(quiz).sort(byName);
      const missing = quiz.students.filter((s) => !s.paper).sort(byName);
      const totals = handed.map((s) => s.paper.total).filter((t) => t !== null);
      const list = h('ul', { class: 'rows' });
      const fill = () => {
        const rows = (view.tab === 'sent' ? handed : missing).filter((s) => matches(s, view.search));
        list.replaceChildren(
          ...(rows.length
            ? rows.map((s) =>
                h(
                  'li',
                  { class: 'person' },
                  avatar(s.name),
                  s.paper
                    ? link(`#paper/${id}/${encodeURIComponent(s.no)}`, { class: 'who' }, h('strong', null, s.name), h('small', null, [s.no, s.paper.how === 'teacher' ? 'scanned by you' : `sent at ${timeOf(s.paper.at)}`].join(', ')))
                    : h('span', { class: 'who' }, h('strong', null, s.name), h('small', null, [s.no, s.reg].filter(Boolean).join(', '))),
                  s.paper
                    ? [
                        h('span', { class: 'tags' }, paperTags(quiz.setup, s.paper)),
                        h('span', { class: 'record' }, s.paper.total === null ? null : h('strong', null, `${s.paper.total} of ${totalMax(quiz.setup)}`)),
                      ]
                    : h('span', { class: 'tag' }, 'Not sent'),
                ),
              )
            : [h('li', { class: 'nothing' }, view.search ? 'No student matches that.' : view.tab === 'sent' ? 'No sheets yet.' : 'Everyone has sent a sheet.')]),
        );
      };
      fill();
      const top = window.scrollY;
      shell(
        'quizzes',
        {
          title: quiz.title,
          subtitle: [quiz.className, quiz.detail, niceDate(quiz.date)].filter(Boolean).join(', '),
          back: ['#quizzes', 'Quizzes'],
          open: openOf(data),
          actions: handed.length ? [h('button', { class: 'btn', type: 'button', onclick: () => save(`${quiz.title} ${quiz.className}.csv`, `﻿${csv(quiz)}`, 'text/csv') }, icon('download'), 'Spreadsheet')] : null,
        },
        view.picking ? picker() : statusCard(),
        quiz.finalized && !view.picking ? kept() : null,
        quiz.released
          ? h(
              'section',
              { class: 'panel share' },
              qr(`${location.origin}/s#marks`, 'Code for students to see their marks'),
              h('div', null, h('h2', null, 'Students see their own marks'), h('p', { class: 'muted' }, 'Show this code in class. Each phone shows only its own student’s marks, never the answer key.'), h('p', { class: 'address' }, `${location.host}/s#marks`)),
            )
          : null,
        h(
          'div',
          { class: 'stats' },
          h('div', { class: 'stat' }, h('b', null, `${handed.length}`), h('span', null, `of ${plural(quiz.students.length, 'sheet')} in`)),
          h('div', { class: unfinished(quiz).length ? 'stat warn' : 'stat' }, h('b', null, String(unfinished(quiz).length)), h('span', null, 'to finish')),
          h('div', { class: 'stat' }, h('b', null, quiz.average === null ? '–' : String(quiz.average)), h('span', null, `average of ${totalMax(quiz.setup)}`)),
          h('div', { class: 'stat good' }, h('b', null, totals.length ? String(Math.max(...totals)) : '–'), h('span', null, 'highest')),
        ),
        segmented(
          [
            ['sent', 'Sheets', handed.length],
            ['missing', 'Not sent', missing.length],
          ],
          view.tab,
          (tab) => {
            view.tab = tab;
            draw();
          },
        ),
        view.tab === 'missing' && missing.length ? h('p', { class: 'muted' }, 'Someone could not send theirs? In PocketUni, open this quiz and tap their name to scan the sheet.') : null,
        h('div', { class: 'tools' }, searchBox('Search by name or number', view.search, (v) => ((view.search = v), fill()))),
        list,
        h(
          'div',
          { class: 'actions foot' },
          quiz.finalized ? careful('Undo finalize', 'Press again to undo', () => post('finalize', { undo: true }), 'btn') : h('span'),
          careful('Delete this quiz', 'Delete its marks and photos?', async () => {
            await api('DELETE', `teacher/quizzes/${id}`);
            go('#quizzes');
          }),
        ),
      );
      window.scrollTo(0, top);
    }

    draw();
    readNew(quiz);

    // Kept up to date while sheets arrive or are being read.
    let busy = false;
    let again = false;
    const refresh = async () => {
      if (busy) return void (again = true);
      busy = true;
      try {
        const fresh = await api('GET', `teacher/quizzes/${id}`);
        if (mine !== screen.id) return;
        quiz = fresh;
        readNew(quiz);
        // Not redrawn while the teacher is typing or choosing.
        const using = document.activeElement?.matches?.('input, select, .btn.sure');
        if (!view.picking && !using && look(quiz) !== shown) draw();
      } catch (e) {
        if (e.reason === 'signin' && mine === screen.id) router.signIn();
      } finally {
        busy = false;
        if (again && mine === screen.id) {
          again = false;
          refresh();
        }
      }
    };
    const stop = onRead(refresh);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible' && (quiz.open || unfinished(quiz).some((s) => s.paper.needs.includes('reading')))) refresh();
    }, 3000);
    screen.cleanups.push(() => {
      stop();
      clearInterval(timer);
    });
  }

  // ---------- the screen in class ----------

  /** Shown on the projector: the code and who has sent, never photos or marks. */
  async function collectPage(id) {
    const mine = screen.id;
    let [data, quiz] = await Promise.all([load(), api('GET', `teacher/quizzes/${id}`)]);
    if (mine !== screen.id) return;
    let tab = 'in';
    let wasOpen = null;
    let parts = {};
    let ends = Date.now() + quiz.left;
    let listed = '';

    const collect = async (body) => {
      quiz = await api('POST', `teacher/quizzes/${id}/collect`, body);
      ends = Date.now() + quiz.left;
      if (mine === screen.id) update();
    };

    function draw() {
      wasOpen = quiz.open;
      listed = '';
      parts = {
        count: h('b', { class: 'count', 'aria-live': 'polite' }),
        of: h('span', { class: 'count-of' }),
        bar: h('span'),
        clock: h('span', { class: 'since' }),
        offline: h('p', { class: 'offline', hidden: true, role: 'status' }),
        code: quiz.open ? h('div') : h('div', { class: 'stopped' }, icon('check', 64), h('strong', null, 'Collecting has stopped')),
        tabIn: h('button', { type: 'button', role: 'tab', onclick: () => ((tab = 'in'), list()) }),
        tabOut: h('button', { type: 'button', role: 'tab', onclick: () => ((tab = 'out'), list()) }),
        thumb: h('span', { class: 'thumb' }),
        list: h('ul', { class: 'arrivals' }),
      };
      app.className = '';
      app.replaceChildren(
        h(
          'div',
          { class: quiz.open ? 'stage collecting' : 'stage closed collecting' },
          h(
            'header',
            { class: 'stage-top' },
            h('button', { class: 'btn round', type: 'button', 'aria-label': 'Back to the quiz', title: 'Back to the quiz', onclick: () => go(`#quiz/${id}`) }, icon('back', 22)),
            h('div', { class: 'stage-title' }, h('h1', null, quiz.title), h('p', null, [quiz.className, quiz.detail].filter(Boolean).join(', '))),
            h(
              'div',
              { class: 'stage-actions' },
              quiz.open
                ? [action('Add a minute', () => collect({ minutes: 1, more: true }), 'btn'), action([icon('stop'), 'Close now'], () => collect({ minutes: 0 }), 'btn primary big')]
                : [
                    quiz.finalized ? null : action('Collect again', () => collect({ minutes: 2 }), 'btn'),
                    h('button', { class: 'btn primary big', type: 'button', onclick: () => go(`#quiz/${id}`) }, 'Done'),
                  ],
            ),
          ),
          h(
            'div',
            { class: 'board' },
            h(
              'section',
              { class: quiz.open ? 'codecard live' : 'codecard' },
              quiz.open ? h('div', { class: 'codetile' }, parts.code) : parts.code,
              h('p', { class: 'how' }, quiz.open ? 'Scan with your phone’s camera, then photograph your own sheet' : 'Marks are checked on the quiz page.'),
            ),
            h(
              'section',
              { class: 'room' },
              h(
                'div',
                { class: 'tally' },
                h('div', { class: 'tally-line' }, parts.count, parts.of, h('span', { class: quiz.open ? 'pill live' : 'pill' }, quiz.open ? 'Open' : 'Closed')),
                h('div', { class: 'bar' }, parts.bar),
                parts.clock,
                parts.offline,
              ),
              h('section', { class: 'people', 'aria-label': 'Students' }, h('div', { class: 'segmented', role: 'tablist' }, parts.thumb, parts.tabIn, parts.tabOut), parts.list),
            ),
          ),
        ),
      );
    }

    function list() {
      const here = sent(quiz).sort((a, b) => b.paper.at - a.paper.at);
      const away = quiz.students.filter((s) => !s.paper).sort(byName);
      parts.tabIn.replaceChildren('Sent', h('em', null, String(here.length)));
      parts.tabOut.replaceChildren(quiz.open ? 'Not yet' : 'Not sent', h('em', null, String(away.length)));
      parts.tabIn.setAttribute('aria-selected', String(tab === 'in'));
      parts.tabOut.setAttribute('aria-selected', String(tab === 'out'));
      parts.thumb.style.transform = `translateX(${tab === 'in' ? 0 : 100}%)`;
      const rows = tab === 'in' ? here : away;
      const key = tab + rows.map((s) => s.no + (s.paper?.at ?? '')).join();
      if (key === listed) return;
      listed = key;
      parts.list.replaceChildren(
        ...(rows.length
          ? rows.map((s, i) =>
              h(
                'li',
                { class: s.paper ? 'arrival' : 'arrival away' },
                avatar(s.name, 44),
                h('span', { class: 'arrival-who' }, h('strong', null, s.name), h('small', null, s.paper ? 'Sheet received' : 'No sheet yet')),
                s.paper ? h('time', null, timeOf(s.paper.at, true)) : null,
                s.paper ? h('span', { class: 'arrival-order', 'aria-hidden': 'true' }, String(here.length - i)) : null,
              ),
            )
          : [h('li', { class: 'stage-empty' }, h('strong', null, tab === 'in' ? 'Waiting for the first sheet' : 'Everyone has sent one'))]),
      );
    }

    function tick() {
      if (!parts.clock) return;
      const reading = unfinished(quiz).filter((s) => s.paper.needs.includes('reading') && s.paper.photos.includes(1)).length;
      const parts_ = [];
      if (quiz.open) parts_.push(`Closes in ${clockLeft(ends - Date.now())}`);
      if (reading) parts_.push(`Reading ${plural(reading, 'sheet')}`);
      if (trouble) parts_.push(trouble);
      parts.clock.textContent = parts_.join('. ');
    }

    function update() {
      if (quiz.open !== wasOpen) draw();
      if (quiz.open) {
        const code = qr(`${location.origin}/s#${quiz.token}`, 'Quiz code for students');
        parts.code.replaceWith(code);
        parts.code = code;
      }
      const n = sent(quiz).length;
      parts.count.textContent = String(n);
      parts.of.textContent = `of ${plural(quiz.students.length, 'sheet')} in`;
      parts.bar.style.width = `${quiz.students.length ? Math.min(100, (100 * n) / quiz.students.length) : 0}%`;
      list();
      tick();
      readNew(quiz);
    }

    let lock = null;
    const awake = async () => {
      try {
        if (document.visibilityState === 'visible' && quiz.open) lock = await navigator.wakeLock?.request('screen');
      } catch {
        /* the screen may dim; nothing else depends on this */
      }
    };
    document.addEventListener('visibilitychange', awake);

    let timer;
    const poll = async () => {
      try {
        const fresh = await api('GET', `teacher/quizzes/${id}`);
        if (mine !== screen.id) return;
        quiz = fresh;
        ends = Date.now() + quiz.left;
        parts.offline.hidden = true;
        update();
      } catch (e) {
        if (mine !== screen.id) return;
        if (e.reason === 'signin') return router.signIn();
        if (e.status === 404) return router.failed(e);
        parts.offline.hidden = false;
        parts.offline.textContent = `${e.message} Trying again.`;
      }
      // Once closed, only photos still on their way or being read change anything.
      const settled = !quiz.open && !unfinished(quiz).some((s) => s.paper.needs.includes('reading'));
      timer = setTimeout(poll, settled ? 5000 : Math.min(2000, (quiz.next ?? 2000) + 150));
    };
    const second = setInterval(tick, 500);
    screen.cleanups.push(() => {
      clearTimeout(timer);
      clearInterval(second);
      document.removeEventListener('visibilitychange', awake);
      lock?.release().catch(() => {});
    });
    update();
    awake();
    timer = setTimeout(poll, 1500);
  }

  // ---------- one sheet ----------

  /** The pictures of single boxes, and of the name line, cut from the page as read. */
  function cuts(page, answers) {
    const full = document.createElement('canvas');
    full.width = page.width;
    full.height = page.height;
    const grey = new Uint8Array(page.data);
    const pixels = full.getContext('2d').createImageData(page.width, page.height);
    for (let i = 0; i < grey.length; i++) {
      pixels.data[i * 4] = pixels.data[i * 4 + 1] = pixels.data[i * 4 + 2] = grey[i];
      pixels.data[i * 4 + 3] = 255;
    }
    full.getContext('2d').putImageData(pixels, 0, 0);
    const cut = (x, y, w, hh, wide) => {
      const left = Math.max(0, x);
      const top = Math.max(0, y);
      const width = Math.min(page.width - left, w);
      const height = Math.min(page.height - top, hh);
      if (width < 4 || height < 4) return null;
      const scale = Math.min(1, wide / width);
      const c = document.createElement('canvas');
      c.width = Math.round(width * scale);
      c.height = Math.round(height * scale);
      c.getContext('2d').drawImage(full, left, top, width, height, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.85);
    };
    const first = answers[0].box;
    return {
      boxes: answers.map(({ box: b }) => cut(b.x - b.w * 0.04, b.y - b.h * 0.08, b.w * 1.08, b.h * 1.16, 200)),
      name: cut(first.x - first.w * 0.1, first.y - first.h * 3, page.width * 0.84, first.h * 2.05, 900),
    };
  }

  async function paperPage(id, no) {
    const mine = screen.id;
    let [data, quiz] = await Promise.all([load(), api('GET', `teacher/quizzes/${id}`)]);
    if (mine !== screen.id) return;
    const student = quiz.students.find((s) => s.no === no);
    if (!student?.paper) return location.replace(`#quiz/${id}`);
    const { setup } = quiz;
    let paper = student.paper;
    const letters = [...'ABCDE'].slice(0, setup.options);
    const blank = () => Array.from({ length: setup.questions }, () => ({ letter: '', check: false }));
    const answers = Array.from({ length: setup.questions }, (_, i) => ({ ...(paper.answers?.[i] ?? { letter: '', check: false }) }));
    let touched = false;
    let page = paper.photos[0] ?? 0;

    const written = h('input', { type: 'number', id: 'written', min: '0', max: String(setup.partBMax), step: 'any', inputmode: 'decimal' });
    written.value = paper.partB ?? '';
    const score = h('p', { class: 'sheet-score', 'aria-live': 'polite' });
    const nameLine = h('div', { class: 'name-line' });
    const grid = h('ol', { class: 'boxes' });
    let crops = null;

    const tally = () => {
      const right = answers.filter((a, i) => a.letter && (setup.key[i] ?? '').includes(a.letter)).length;
      const mcq = round(right * setup.marksPerQuestion);
      const part = written.value === '' ? null : Number(written.value);
      const total = setup.partBMax && part === null ? null : weighted(setup, round(mcq + (part ?? 0)));
      score.replaceChildren(
        keyDone(setup) ? h('span', null, 'Multiple choice ', h('b', null, `${mcq} of ${mcqMax(setup)}`)) : h('span', null, 'The answer key is not complete'),
        keyDone(setup) && total !== null ? h('span', null, 'Total ', h('b', null, `${total} of ${totalMax(setup)}`)) : null,
      );
    };

    const boxes = () => {
      grid.replaceChildren(
        ...answers.map((a, i) => {
          const key = setup.key[i] ?? '';
          const right = a.letter !== '' && key.includes(a.letter);
          const choose = (letter) => () => {
            touched = true;
            answers[i] = { ...a, letter, check: false };
            boxes();
            tally();
            grid.children[i]?.querySelector('[aria-pressed="true"]')?.focus();
          };
          return h(
            'li',
            { class: a.check ? 'unsure' : '' },
            h('b', null, String(i + 1)),
            crops?.boxes[i] ? h('img', { src: crops.boxes[i], alt: `What was written for question ${i + 1}` }) : h('span', { class: 'nocut' }),
            h(
              'div',
              { class: 'choices', role: 'group', 'aria-label': `Answer to question ${i + 1}` },
              letters.map((x) => h('button', { type: 'button', 'aria-pressed': String(a.letter === x), onclick: choose(x) }, x)),
              h('button', { type: 'button', class: 'none', 'aria-pressed': String(a.letter === ''), 'aria-label': 'Blank', title: 'Blank', onclick: choose('') }, '–'),
            ),
            a.check
              ? h('button', { type: 'button', class: 'tag warn', title: 'Press if the letter shown is right', onclick: choose(a.letter) }, 'Check')
              : key
                ? h('span', { class: right ? 'verdict yes' : 'verdict no', title: right ? 'Right' : `Wrong. The key is ${key}` }, icon(right ? 'check' : 'cross', 18))
                : h('span'),
          );
        }),
      );
    };

    written.addEventListener('input', () => {
      touched = true;
      tally();
    });

    /** The next sheet with something left to do, after this one. */
    const following = (fresh) => {
      const waiting = unfinished(fresh).filter((s) => s.no !== no);
      const order = fresh.students.map((s) => s.no);
      return waiting.find((s) => order.indexOf(s.no) > order.indexOf(no)) ?? waiting[0];
    };
    const store = async (next) => {
      const part = written.value === '' ? null : Number(written.value);
      if (part !== null && !(part >= 0 && part <= setup.partBMax)) {
        written.focus();
        throw new Error(`The written marks go from 0 to ${setup.partBMax}.`);
      }
      const fresh = await api('POST', `teacher/quizzes/${id}/papers/${encodeURIComponent(no)}`, { answers, partB: part, reviewed: true });
      if (mine !== screen.id) return;
      const then = next && following(fresh);
      window.scrollTo(0, 0);
      if (then) go(`#paper/${id}/${encodeURIComponent(then.no)}`);
      else {
        toast(unfinished(fresh).length ? 'Saved' : 'Saved. Every sheet is marked.');
        go(`#quiz/${id}`);
      }
    };

    const viewer = h('div', { class: 'photo' });
    const showPhoto = () => {
      if (!page) return viewer.replaceChildren(h('p', { class: 'muted nothing' }, 'The photo of this sheet has been deleted. Its marks are saved.'));
      const image = h('img', { src: photoAddress(id, no, page), alt: `Page ${page} of ${student.name}’s sheet` });
      const frame = h('button', { type: 'button', class: 'frame', title: 'Press to enlarge', onclick: () => frame.classList.toggle('large') }, image);
      viewer.replaceChildren(
        paper.photos.length > 1
          ? segmented(
              paper.photos.map((n) => [String(n), `Page ${n}`]),
              String(page),
              (n) => ((page = Number(n)), showPhoto()),
            )
          : null,
        frame,
      );
    };

    showPhoto();
    boxes();
    tally();
    const waiting = unfinished(quiz).length;
    shell(
      'quizzes',
      {
        title: student.name,
        subtitle: [student.no, quiz.title, paper.how === 'teacher' ? 'scanned by you' : `sent at ${timeOf(paper.at)}`].join(', '),
        back: [`#quiz/${id}`, quiz.title],
        open: openOf(data),
        actions: waiting ? h('span', { class: 'tag warn' }, `${waiting} to finish`) : null,
      },
      paper.twin ? h('p', { class: 'error' }, `This is the very same photo that ${paper.twin} sent.`) : null,
      h(
        'div',
        { class: 'checking' },
        viewer,
        h(
          'section',
          { class: 'panel answers' },
          nameLine,
          paper.gridMissing && !paper.reviewed ? h('p', { class: 'error' }, 'The answer table was not found on this photo. Choose each answer while looking at it.') : null,
          grid,
          setup.partBMax ? h('label', { class: 'field written', for: 'written' }, `Written marks, out of ${setup.partBMax}`, written) : null,
          score,
          h('div', { class: 'actions' }, action('Save and next', () => store(true), 'btn primary big'), action('Save', () => store(false), 'btn big')),
          careful('Remove this sheet', 'Remove it, so it can be sent again?', async () => {
            await api('DELETE', `teacher/quizzes/${id}/papers/${encodeURIComponent(no)}`);
            go(`#quiz/${id}`);
          }),
        ),
      ),
    );

    // The boxes are cut from the photo as this browser reads it.
    if (!paper.photos.includes(1)) return;
    nameLine.replaceChildren(h('p', { class: 'muted' }, h('span', { class: 'busy small' }), ' Reading the sheet…'));
    try {
      const read = await readSheetPhoto(id, setup, no, true);
      if (mine !== screen.id) return;
      if (!paper.answers || (paper.gridMissing && !paper.reviewed && read.answers)) {
        // Shown here first; the class page keeps it for sheets nobody has touched.
        const found = read.answers ?? blank().map((a) => ({ ...a, check: true }));
        await api('POST', `teacher/quizzes/${id}/papers/${encodeURIComponent(no)}`, { read: true, at: paper.at, answers: found, gridMissing: !read.answers });
        if (!touched) found.forEach((a, i) => (answers[i] = { ...a }));
        paper = { ...paper, answers: found, gridMissing: !read.answers };
      }
      if (read.page) {
        crops = cuts(read.page, read.answers);
        nameLine.replaceChildren(h('small', null, 'Name written on the sheet'), crops.name ? h('img', { src: crops.name, alt: 'The name line of the sheet' }) : null);
      } else nameLine.replaceChildren();
      boxes();
      tally();
    } catch (e) {
      if (mine === screen.id) nameLine.replaceChildren(h('p', { class: 'error' }, `${e.message} You can still choose the answers from the photo.`));
    }
  }

  return { quizzesPage, quizPage, collectPage, paperPage };
}

const isoDay = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
