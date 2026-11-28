// What the app knows about SAP right now. Everything here is kept in memory only.
// Student lists are saved on the phone only when the teacher asks for that: by
// importing them (ui/att/Import.tsx) or by using one for QR attendance
// (ui/att/sendList.tsx).
import type { ScannedList } from '../core/listcode';
import type { SapList } from '../core/sapimport';
import { redraw, settings } from '../store';
import driver from './driver.js?raw';
import { view, type Bar } from './native';
import {
  courseKey,
  PartList,
  Portal,
  PortalError,
  wholeMonths,
  type ClassView,
  type DayStatus,
  type EventRow,
  type PageState,
  type SaveHooks,
  type SaveRequest,
} from './portal';

export interface Course {
  key: string;
  title: string;
  detail: string;
  students: number | null;
}

/** Class lists waiting to be saved: read from SAP, or scanned off the computer. */
export interface Imported {
  /** A scanned list also says how many students SAP lists. */
  classes: (SapList & { expected?: number | null })[];
  /** Classes whose students could not be read, and why. */
  failed: { key: string; title: string; why: string }[];
  /** Classes not tried, because the import was stopped. */
  untried: number;
  /** SAP has more classes than the app could read. */
  more: boolean;
  /** The latest list came from the computer's codes. */
  scanned?: boolean;
}

const empty = () => ({
  /** The SAP page is open, signed in and showing the class list or a calendar. */
  connected: false,
  /** SAP's page may hold marks that were never saved, so it must be started again. */
  stale: false,
  /** The class whose calendar was last read. */
  course: null as Course | null,
  /** SAP's list of classes, as last read. */
  events: [] as EventRow[],
  term: '',
  /** SAP has more classes than the app could read. */
  moreEvents: false,
  /** The teacher is looking at the list to change class. */
  choosing: false,
  /** The key of the class being opened in SAP. */
  opening: '',
  /** Dates that have a class, from the months read so far. */
  days: {} as Record<string, DayStatus>,
  months: [] as string[],
  readAt: 0,
  /** What is being fetched from SAP in the background. */
  busy: '',
  problem: '',
  /** Goes up each time SAP is started again, so open screens read their class anew. */
  generation: 0,
  /** How far an import of every class has got, while one is running. */
  importing: null as { done: number; total: number; title: string; stopping: boolean } | null,
  /** The last import, until it is saved. */
  imported: null as Imported | null,
});

export let att = empty();

const change = (next: Partial<typeof att>) => {
  Object.assign(att, next);
  redraw();
};

let portal: Portal | null = null;
let run = 0;
let log: string[] = [];
let chain: Promise<unknown> = Promise.resolve();

/** One thing at a time: two sets of clicks on the same SAP page would collide. */
function queue<T>(job: () => Promise<T>): Promise<T> {
  const mine = run;
  const next = chain.then(() => {
    if (mine !== run) throw new PortalError('cancelled', 'SAP was started again.');
    return job();
  });
  chain = next.catch(() => {});
  return next;
}

/** Whatever was running against the old page stops at its next step. */
function abandon() {
  run++;
  chain = Promise.resolve();
  if (portal) log = portal.log;
  portal = null;
}

function sap(): Portal {
  if (!portal) {
    const mine = run;
    portal = new Portal(
      {
        run: async (script) => {
          if (mine !== run) throw new PortalError('cancelled', 'SAP was started again.');
          return view.run(script);
        },
      },
      driver,
    );
    portal.log = log;
  }
  return portal;
}

/** Takes in the class list, or the course and calendar, that SAP is showing. */
function adopt(state: PageState) {
  if (state.page === 'select') {
    if (state.events.length) change({ events: state.events, term: state.term, moreEvents: state.more, problem: '' });
    return;
  }
  if (state.page !== 'attendance' || !state.days.length) return;
  const key = courseKey(state);
  const same = att.course?.key === key;
  const days = same ? { ...att.days } : {};
  const months = new Set(same ? att.months : []);
  for (const month of wholeMonths(state.days)) {
    for (const date of Object.keys(days)) if (date.startsWith(month)) delete days[date];
    for (const d of state.days) if (d.date.startsWith(month) && d.status !== 'none') days[d.date] = d.status;
    months.add(month);
  }
  // SAP's calendar can lag behind the open class until the next save.
  const open = state.klass;
  if (open && open.completed !== null && days[open.date]) days[open.date] = open.completed ? 'done' : 'incomplete';
  change({
    course: {
      key,
      title: state.module || state.event || 'Your class',
      detail: [state.module ? state.event : '', state.code].filter(Boolean).join(', '),
      students: state.klass?.rows.length || (same ? att.course!.students : null),
    },
    days,
    months: [...months].sort(),
    readAt: Date.now(),
    problem: '',
  });
}

/** Notes what a failure means for the connection, then passes it on. */
function failed(error: unknown): never {
  const e = error instanceof PortalError ? error : new PortalError('page', String((error as Error)?.message ?? error));
  if (e.trouble === 'signed-out') change({ connected: false });
  if (e.saved === 'unknown' || e.leftover) change({ stale: true });
  throw e;
}

/** The page has finished loading and shows a calendar or the class list. */
const ready = (s: PageState | null) =>
  !!s &&
  !s.loading &&
  s.pending === 0 &&
  !s.dialog &&
  ((s.page === 'attendance' && s.days.length > 0) || (s.page === 'select' && s.events.length > 0));

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const look = () =>
  sap()
    .read()
    .catch(() => null);

const monthBefore = (date: Date) => {
  const d = new Date(date.getFullYear(), date.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/**
 * Leaves the open class with SAP's own button before the page is thrown away, so
 * that SAP does not go on treating the class as being marked. Best effort.
 */
async function release() {
  if (!att.connected) return;
  await new Portal(view, driver, undefined, 300, 6000).leaveCourse().catch(() => {});
}

/** The part of the address that names the application, such as "#ATTN-create". */
const application = () => {
  const url = settings().portalUrl;
  return url.includes('#') ? url.slice(url.indexOf('#')) : '';
};

/**
 * Shows SAP's page until it has what is wanted, then puts it away by itself.
 * Null when the teacher closes it first.
 */
async function watch(bar: Bar, wanted: (s: PageState) => boolean): Promise<PageState | null> {
  let closed = false;
  const shown = view.show(bar).finally(() => (closed = true));
  // A failure is passed on below; this only stops it counting as unhandled meanwhile.
  shown.catch(() => {});
  let state: PageState | null = null;
  const there = () => ready(state) && wanted(state!);
  let home = 0;
  let launches = 0;
  for (let steady = 0; !closed && steady < 2;) {
    await pause(1000);
    state = await look();
    steady = there() ? steady + 1 : 0;
    // SAP often lands on its home page after signing in. Open attendance from there.
    home = state?.page === 'home' && !state.loading ? home + 1 : 0;
    if (!closed && launches < 3 && home >= (launches ? 8 : 2)) {
      await sap()
        .launch(application(), launches > 0)
        .catch(() => {});
      launches++;
      home = 0;
    }
  }
  if (!closed) await view.hide();
  await shown;
  // The teacher may close the page just as what is wanted arrives.
  if (!there()) state = await look();
  return there() ? state : null;
}

/**
 * Starts SAP again and shows its sign-in page. The app takes over by itself when
 * the class list or a calendar appears, and goes on to the wanted class, or the
 * one that was open before. False when the teacher closes the page first.
 */
export async function connect(wanted?: string): Promise<boolean> {
  const previous = wanted ?? att.course?.key;
  abandon();
  change({ busy: att.connected ? 'Starting SAP again' : '', problem: '', opening: '' });
  const found = await queue(async () => {
    await release();
    change({ connected: false, busy: '' });
    await view.open(settings().portalUrl);
    const state = await watch(
      { title: 'University', hint: 'Sign in if asked. The app takes over when it reaches your classes.', secondary: 'Close' },
      () => true,
    );
    if (!state) return null;
    // A list read from the earlier page may be for another sign-in.
    if (state.page === 'select') change({ choosing: false });
    adopt(state);
    change({ connected: true, stale: false, generation: att.generation + 1 });
    return state;
  }).catch(failed);
  if (!found) return false;
  if (found.page === 'attendance') {
    change({ choosing: false });
    refresh();
  } else if (previous && found.events.some((e) => e.key === previous)) {
    // Back to the class that was open before.
    change({ choosing: true });
    openCourse(previous).catch((e: PortalError) => {
      if (e.trouble !== 'cancelled') change({ problem: explain(e) });
    });
  } else change({ course: null, days: {}, months: [] });
  return true;
}

/** What to tell the teacher about a failure. */
export function explain(error: PortalError): string {
  // A failed save already says where the words came from.
  if (error.trouble !== 'sap' || error.saved !== 'no') return error.message;
  const held = /is maintaining/i.test(error.message)
    ? ' SAP holds a class for whoever opened it. If it is open on a computer, close it there. A session that was not signed out can also hold it for a while, so wait a few minutes and try again.'
    : '';
  return `SAP says: “${error.message.replace(/\.$/, '')}”.${held}`;
}

/** Opens a class from SAP's list. */
export async function openCourse(key: string): Promise<void> {
  if (att.opening) return;
  change({ opening: key, problem: '' });
  try {
    await queue(async () => {
      mustBeFresh();
      adopt(await sap().openCourse(key));
    }).catch(failed);
  } catch (e) {
    // The list may have changed, or SAP may have left the earlier class.
    const state = await look();
    if (state?.page === 'select') adopt(state);
    change({ opening: '' });
    throw e;
  }
  change({ opening: '', choosing: false });
  refresh();
}

/** Shows the list of classes, fetching it from SAP if the app does not have it. */
export async function chooseClass(): Promise<void> {
  change({ choosing: true, problem: '' });
  if (att.events.length) return;
  await background('Getting your classes', async () => {
    const state = await sap().calendarOrList();
    return state.page === 'select' ? state : sap().leaveCourse();
  });
}

export const keepClass = () => change({ choosing: false, problem: '' });

/** For when the app cannot do a step itself: the teacher does it on SAP's page. */
export function chooseOnSap(): Promise<boolean> {
  return queue(async () => {
    mustBeFresh();
    const before = await look();
    const open = before?.page === 'attendance' ? courseKey(before) : '';
    // Another class counts, and so does the same one opened again from the list.
    let moved = !open;
    const state = await watch(
      {
        title: 'Choose on SAP',
        hint: 'Open your class here and tap Continue. The app takes over when its calendar appears.',
        secondary: 'Close',
      },
      (s) => {
        if (s.page !== 'attendance') moved = true;
        return s.page === 'attendance' && (moved || courseKey(s) !== open);
      },
    );
    if (!state) {
      const now = await look();
      if (now?.page === 'login') change({ connected: false });
      else if (ready(now)) adopt(now!);
      return false;
    }
    adopt(state);
    change({ choosing: false });
    return true;
  })
    .catch(failed)
    .then((ok) => {
      if (ok) refresh();
      return ok;
    });
}

/** Asks a running import to stop after the step it is on. */
export function stopImport() {
  if (att.importing) change({ importing: { ...att.importing, stopping: true } });
}

/**
 * Reads the students of every class in SAP's list, one class after another, and
 * leaves SAP at the list. Nothing on SAP is changed.
 * @param today the date on the phone, as "2026-11-28"
 */
export function importClasses(today: string): Promise<Imported> {
  change({ importing: { done: 0, total: 0, title: '', stopping: false }, imported: null, problem: '' });
  return queue(async () => {
    mustBeFresh();
    const page = sap();
    const stop = () => !!att.importing?.stopping;
    const showing = await page.calendarOrList();
    const list = showing.page === 'select' ? showing : await page.leaveCourse();
    adopt(list);
    const found: Imported = { classes: [], failed: [], untried: 0, more: list.more };
    // What ends the whole import, such as being signed out.
    let ended = '';
    for (const [i, event] of list.events.entries()) {
      const title = event.title;
      if (ended) {
        found.failed.push({ key: event.key, title, why: ended });
        continue;
      }
      if (stop()) {
        found.untried++;
        continue;
      }
      change({ importing: { done: i, total: list.events.length, title, stopping: false } });
      try {
        const klass = await page.studentsOf(event.key, today, stop);
        found.classes.push({
          key: event.key,
          title,
          code: event.code,
          students: klass.rows.map(({ no, reg, name }) => ({ no, reg, name })),
        });
      } catch (error) {
        const e = error instanceof PortalError ? error : new PortalError('page', String((error as Error)?.message ?? error));
        if (e.trouble === 'cancelled') {
          // Starting SAP again, or signing out, ends this altogether.
          if (!stop()) throw e;
          found.untried++;
        } else {
          const why =
            e instanceof PartList ? e.message.replace('Mark this class on SAP.', 'So this list was left out.') : explain(e);
          found.failed.push({ key: event.key, title, why });
          if (e.trouble === 'signed-out' || e.trouble === 'dialog') ended = why;
          if (e.trouble === 'signed-out') change({ connected: false });
        }
      }
      // SAP holds a class for whoever has it open, so each one is closed straight away.
      if (!ended) {
        const now = await look();
        if (now?.page === 'attendance') await page.leaveCourse().catch(() => {});
      }
    }
    const end = await look();
    if (end?.page === 'select') adopt(end);
    change({ imported: found });
    return found;
  })
    .catch(failed)
    .finally(() => change({ importing: null }));
}

export const forgetImport = () => change({ imported: null });

/**
 * Takes in a class scanned off the computer's screen. SAP is not involved.
 * @param keep whether the lists already held still wait to be saved
 */
export function addScanned(list: ScannedList, keep: boolean) {
  const had = keep ? att.imported : null;
  const others = <T extends { key: string }>(all: T[] = []) => all.filter((c) => c.key !== list.key);
  change({
    imported: {
      scanned: true,
      classes: [...others(had?.classes), list],
      failed: others(had?.failed),
      untried: had?.untried ?? 0,
      more: had?.more ?? false,
    },
  });
}

/** The real SAP page, as it stands. */
export function showSap(): Promise<void> {
  return queue(async () => {
    await view.show({ title: 'SAP page', hint: 'Anything you do on this page goes straight to SAP.', secondary: 'Done' });
    const state = await look();
    if (state?.page === 'login') change({ connected: false });
    else if (ready(state) && !att.stale) adopt(state!);
  }).catch(failed);
}

async function background(busy: string, job: () => Promise<PageState>) {
  try {
    await queue(async () => {
      change({ busy });
      adopt(await job());
    }).catch(failed);
    change({ busy: '' });
  } catch (e) {
    const error = e as PortalError;
    // Starting SAP again is not a failure of the thing that was interrupted.
    if (error.trouble !== 'cancelled') change({ busy: '', problem: error.message });
  }
}

/** Reads the calendar again, making sure last month is included for classes still to mark. */
function refresh() {
  return background('Reading your calendar', async () => {
    const state = await sap().calendar();
    adopt(state);
    const last = monthBefore(new Date());
    return wholeMonths(state.days).includes(last) ? state : sap().showMonth(last);
  });
}

export const loadMonth = (month: string) => background('Getting that month', () => sap().showMonth(month, att.course?.key));

const mustBeFresh = () => {
  if (att.stale) throw new PortalError('page', 'Start SAP again before going on. Its page may hold marks that were not saved.');
};

export function loadClass(date: string, course: string): Promise<ClassView> {
  return queue(async () => {
    mustBeFresh();
    const { state, klass } = await sap().openDate(date, course);
    adopt(state);
    if (courseKey(state) !== course)
      throw new PortalError('changed', 'SAP is showing another class. Go back and pick the date again.');
    return klass;
  }).catch(failed);
}

export function saveClass(request: SaveRequest, hooks: SaveHooks): Promise<void> {
  return queue(async () => {
    mustBeFresh();
    await sap().save(request, hooks);
    const state = await look();
    if (state) adopt(state);
  }).catch(failed);
}

/** Puts SAP's page in front during a save. True when the teacher taps Save. */
export async function reviewOnSap(): Promise<boolean> {
  const button = await view.show({
    title: 'Check, then save',
    hint: 'These are your marks on SAP, not saved yet. Tap Save at the top, not SAP’s own button.',
    primary: 'Save',
    secondary: 'Cancel',
  });
  return button === 'primary';
}

/** Forgets the university session and everything read from it. */
export async function signOut() {
  abandon();
  change({ busy: 'Signing out', opening: '' });
  await release();
  log = [];
  // Lists scanned off the computer did not come from this session.
  const scanned = att.imported?.classes.filter((c) => c.expected !== undefined) ?? [];
  const imported = scanned.length ? { classes: scanned, failed: [], untried: 0, more: false, scanned: true } : null;
  att = { ...empty(), imported, generation: att.generation + 1 };
  redraw();
  await view.signOut().catch(() => {});
}

/** For sending to whoever looks after the app. Holds no student details. */
export async function report(error?: PortalError): Promise<string> {
  const s = await look();
  const outline = await sap()
    .outline()
    .catch(() => []);
  // SAP's own messages may name a student, so those about a save are left out.
  // Those from opening a class are kept, without their numbers.
  const said = error?.trouble !== 'sap' ? error?.message : error.saved === 'no' ? error.message.replace(/\d+/g, '#') : '';
  return [
    'PocketUni attendance report',
    navigator.userAgent,
    error ? `Problem: ${error.trouble}, saved ${error.saved}. ${said}` : '',
    // Numbers are left out: SAP's reasons may name a user or count students.
    att.imported?.failed.length
      ? `Import read ${att.imported.classes.length}, not ${att.imported.failed.length}: ` +
        att.imported.failed.map((f) => f.why.replace(/\d+/g, '#')).join(' | ')
      : '',
    s
      ? `Page ${s.page}, classes ${s.events.length}, calendar days ${s.days.length}, class rows ${s.klass?.rows.length ?? 'none'}, loading ${s.loading}, ` +
        `requests ${s.pending}, question ${s.dialog}, layout ${s.problem || 'as expected'}, load ${s.failed || 'fine'}`
      : 'The page could not be read.',
    ...outline,
    ...(portal?.log ?? log),
  ]
    .filter(Boolean)
    .join('\n');
}
