// What the app knows about SAP right now. Everything here is kept in memory only:
// no student name or number is ever saved on the phone or put in a backup.
import { redraw, settings } from '../store';
import driver from './driver.js?raw';
import { view, type Bar } from './native';
import {
  courseKey,
  Portal,
  PortalError,
  wholeMonths,
  type ClassView,
  type DayStatus,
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

const empty = () => ({
  /** The SAP page is open, signed in and showing a calendar. */
  connected: false,
  /** SAP's page may hold marks that were never saved, so it must be started again. */
  stale: false,
  course: null as Course | null,
  /** Dates that have a class, from the months read so far. */
  days: {} as Record<string, DayStatus>,
  months: [] as string[],
  readAt: 0,
  /** What is being fetched from SAP in the background. */
  busy: '',
  problem: '',
  /** Goes up each time SAP is started again, so open screens read their class anew. */
  generation: 0,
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

/** Takes in the course and calendar that SAP is showing. */
function adopt(state: PageState) {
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

const ready = (s: PageState | null) =>
  !!s && s.page === 'attendance' && !s.loading && s.pending === 0 && !s.dialog && s.days.length > 0;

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
 * Starts SAP again and shows its sign-in page. The app takes over by itself when
 * the calendar appears. False when the teacher closes the page first.
 */
export async function connect(): Promise<boolean> {
  abandon();
  change({ connected: false, busy: '', problem: '' });
  const ok = await queue(async () => {
    await view.open(settings().portalUrl);
    let closed = false;
    const shown = view
      .show({
        title: 'University',
        hint: 'Sign in if asked, then choose your class. The app takes over when its calendar appears.',
        secondary: 'Close',
      })
      .finally(() => (closed = true));
    // A failure is passed on below; this only stops it counting as unhandled meanwhile.
    shown.catch(() => {});
    let state: PageState | null = null;
    for (let steady = 0; !closed && steady < 2; ) {
      await pause(1000);
      state = await look();
      steady = ready(state) ? steady + 1 : 0;
    }
    if (!closed) await view.hide();
    await shown;
    // The teacher may close the page just as the calendar arrives.
    if (!ready(state)) state = await look();
    if (!ready(state)) return false;
    adopt(state!);
    change({ connected: true, stale: false, generation: att.generation + 1 });
    return true;
  }).catch(failed);
  if (ok) refresh();
  return ok;
}

/** SAP starts again so that another class can be picked on its own screens. */
export async function chooseClass(): Promise<boolean> {
  abandon();
  change({ busy: '', problem: '' });
  const ok = await queue(async () => {
    await view.open(settings().portalUrl);
    const bar: Bar = {
      title: 'Choose a class',
      hint: 'Open the class on SAP. When its calendar shows, tap Use this class.',
      primary: 'Use this class',
      secondary: 'Close',
    };
    for (;;) {
      const button = await view.show(bar);
      const state = await look();
      if (ready(state)) {
        adopt(state!);
        change({ connected: true, stale: false, generation: att.generation + 1 });
        return true;
      }
      if (button !== 'primary') {
        change({ connected: false });
        return false;
      }
      bar.hint = 'The class calendar is not on screen yet. Open your class, then tap Use this class.';
    }
  }).catch(failed);
  if (ok) refresh();
  return ok;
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
    const state = await sap().settle((s) => !!s.days.length, 'the calendar');
    adopt(state);
    const last = monthBefore(new Date());
    return wholeMonths(state.days).includes(last) ? state : sap().showMonth(last);
  });
}

export const loadMonth = (month: string) => background('Getting that month', () => sap().showMonth(month));

const mustBeFresh = () => {
  if (att.stale) throw new PortalError('page', 'Start SAP again before going on. Its page may hold marks that were not saved.');
};

export function loadClass(date: string, course: string): Promise<ClassView> {
  return queue(async () => {
    mustBeFresh();
    const { state, klass } = await sap().openDate(date);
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
  log = [];
  att = { ...empty(), generation: att.generation + 1 };
  redraw();
  await view.signOut().catch(() => {});
}

/** For sending to whoever looks after the app. Holds no student details. */
export async function report(error?: PortalError): Promise<string> {
  const s = await look();
  return [
    'Quiz Checker attendance report',
    navigator.userAgent,
    // SAP's own messages may name a student, so they are left out.
    error ? `Problem: ${error.trouble}, saved ${error.saved}. ${error.trouble === 'sap' ? '' : error.message}` : '',
    s
      ? `Page ${s.page}, calendar days ${s.days.length}, class rows ${s.klass?.rows.length ?? 'none'}, loading ${s.loading}, ` +
        `requests ${s.pending}, question ${s.dialog}, layout ${s.problem || 'as expected'}, load ${s.failed || 'fine'}`
      : 'The page could not be read.',
    ...(portal?.log ?? log),
  ]
    .filter(Boolean)
    .join('\n');
}
