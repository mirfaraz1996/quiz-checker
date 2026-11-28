// Drives the SAP page one step at a time and never reports a save that SAP did
// not confirm. It knows nothing about the screens of this app.

export type DayStatus = 'done' | 'incomplete' | 'upcoming' | 'none';

export interface Row {
  no: string;
  reg: string;
  name: string;
  /** What SAP's drop-down shows: '' is present, 'Absent' is absent. */
  value: string;
  locked: boolean;
  total: string;
}

export interface ClassView {
  date: string;
  start: string;
  end: string;
  completed: boolean | null;
  /** How many students SAP says the table holds. */
  expected: number | null;
  rows: Row[];
}

/** A class in SAP's list, before its calendar is opened. */
export interface EventRow {
  /** The same as the `courseKey` of the calendar it opens. */
  key: string;
  title: string;
  code: string;
  module: string;
  selected: boolean;
}

export interface Message {
  id: string;
  /** 'error', 'warning', 'success' or 'information', as SAP labels it. */
  type: string;
  text: string;
}

export interface PageState {
  /** 'home' is SAP's start page; 'select' is the screen where the class is chosen. */
  page: 'attendance' | 'select' | 'home' | 'login' | 'other' | 'away';
  pending: number;
  quiet: number;
  loading: boolean;
  event: string;
  module: string;
  code: string;
  days: Array<{ date: string; status: DayStatus }>;
  klass: ClassView | null;
  /** Ids of SAP messages saying a save succeeded. */
  saved: string[];
  errors: string[];
  messages: Message[];
  events: EventRow[];
  /** The academic session and year the class list is for. */
  term: string;
  /** SAP has more classes than are on the screen. */
  more: boolean;
  dialog: boolean;
  list: boolean;
  problem: string;
  /** Why the page itself failed to load. */
  failed?: string;
}

/** Which module and section the calendar belongs to. */
export const courseKey = (s: { code: string; event: string }) => `${s.code}|${s.event}`;

/** The months, as "2026-11", every day of which is in SAP's calendar. */
export function wholeMonths(days: PageState['days']): string[] {
  if (!days.length) return [];
  const first = days[0].date;
  const last = days[days.length - 1].date;
  const months: string[] = [];
  for (let year = +first.slice(0, 4), month = +first.slice(5, 7); ; month === 12 ? (year++, (month = 1)) : month++) {
    const name = `${year}-${String(month).padStart(2, '0')}`;
    const end = `${name}-${new Date(year, month, 0).getDate()}`;
    if (end > last) return months;
    if (`${name}-01` >= first) months.push(name);
  }
}

/** "2026-11" moved by a number of months. */
export function monthFrom(month: string, by: number): string {
  const d = new Date(+month.slice(0, 4), +month.slice(5, 7) - 1 + by, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** The web page, wherever it runs. */
export interface Bridge {
  run(script: string): Promise<{ result?: string; away?: boolean; failed?: string }>;
}

export type Command =
  | { cmd: 'state' }
  | { cmd: 'outline' }
  | { cmd: 'launch'; hash: string; tile: boolean }
  | { cmd: 'pick'; key: string; way: 0 | 1 | 2 }
  | { cmd: 'continue'; key: string }
  | { cmd: 'restart' }
  | { cmd: 'day'; date: string }
  | { cmd: 'month'; dir: -1 | 1 }
  | { cmd: 'open'; no: string }
  | { cmd: 'choose'; no: string; absent: boolean }
  | { cmd: 'complete' }
  | { cmd: 'save' };

export type Trouble = 'signed-out' | 'dialog' | 'changed' | 'page' | 'timeout' | 'sap' | 'cancelled';

export class PortalError extends Error {
  constructor(
    public trouble: Trouble,
    message: string,
    /** 'no': nothing reached SAP's records. 'unknown': Save was pressed but not confirmed. */
    public saved: 'no' | 'unknown' = 'no',
    /** SAP's page may still show marks that were never saved. */
    public leftover = false,
  ) {
    super(message);
  }
}

/** SAP drew only some of the students, so the list cannot be used. */
export class PartList extends PortalError {
  constructor(expected: number, shown: number) {
    super('page', `SAP has ${expected} students but only ${shown} are on the page. Mark this class on SAP.`);
  }
}

export interface SaveRequest {
  date: string;
  /** The `courseKey` the marking was made for. */
  course?: string;
  /** Each student's value and the completed box, as read when the marking began. */
  seen: { values: Record<string, string>; completed: boolean | null };
  absent: string[];
  complete: boolean;
}

export interface SaveHooks {
  step?(step: 'open' | 'mark' | 'check' | 'save' | 'verify', done?: number, total?: number): void;
  /** Lets the teacher look at SAP before Save is pressed. */
  approve?(): Promise<boolean>;
}

const NOT_READY = 'SAP did not respond in time.';

export class Portal {
  /** A record of what was asked and what happened, without any student details. */
  log: string[] = [];

  constructor(
    private bridge: Bridge,
    private source: string,
    private wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
    private tick = 300,
    private timeout = 30000,
  ) {}

  private note(line: string) {
    this.log.push(`${new Date().toISOString().slice(11, 19)} ${line}`);
    if (this.log.length > 200) this.log.shift();
  }

  private async send<T>(command: Command): Promise<{ value?: T; away?: boolean; failed?: string }> {
    const reply = await this.bridge.run(`(${this.source})(${JSON.stringify(command)})`);
    return { value: reply.result ? (JSON.parse(reply.result) as T) : undefined, away: reply.away, failed: reply.failed };
  }

  async read(): Promise<PageState> {
    const { value, away, failed } = await this.send<PageState>({ cmd: 'state' });
    if (value) return { ...value, failed };
    return {
      page: away ? 'away' : 'other',
      pending: 0,
      quiet: 0,
      loading: true,
      event: '',
      module: '',
      code: '',
      days: [],
      klass: null,
      saved: [],
      errors: [],
      messages: [],
      events: [],
      term: '',
      more: false,
      dialog: false,
      list: false,
      problem: '',
      failed,
    };
  }

  /** What kinds of control are on the page, for a report. */
  async outline(): Promise<string[]> {
    return (await this.send<string[]>({ cmd: 'outline' })).value ?? [];
  }

  private async act(command: Exclude<Command, { cmd: 'state' | 'outline' }>) {
    // Student numbers and class names stay out of the log.
    const label =
      command.cmd === 'open' || command.cmd === 'choose' || command.cmd === 'continue' || command.cmd === 'launch'
        ? command.cmd
        : command.cmd === 'pick'
          ? `pick, way ${command.way}`
          : JSON.stringify(command);
    const { value } = await this.send<{ ok: boolean; why?: string }>(command);
    this.note(`${label}: ${value?.ok ? 'pressed' : (value?.why ?? 'no reply')}`);
    if (!value?.ok) throw new PortalError('page', value?.why ?? NOT_READY);
  }

  /** Opens the attendance application from SAP's home page. */
  async launch(hash: string, tile: boolean) {
    await this.act({ cmd: 'launch', hash, tile });
  }

  /**
   * Waits until the class list or a calendar shows what is wanted and has been
   * still for two reads. Time is counted in reads, so a phone that was asleep
   * does not time out at once.
   */
  async settle(want: (s: PageState) => boolean, what: string, quiet = 500, timeout = this.timeout): Promise<PageState> {
    let last = '';
    let state: PageState | null = null;
    for (let spent = 0; spent <= timeout; spent += this.tick) {
      state = await this.read();
      if (state.page === 'login') throw new PortalError('signed-out', 'The university signed you out. Sign in again.');
      if (state.dialog) throw new PortalError('dialog', 'SAP is showing a question or message. Open the SAP page to read it.');
      const known = state.page === 'attendance' || state.page === 'select';
      const still = known && !state.loading && state.pending === 0 && state.quiet >= quiet;
      if (still && want(state)) {
        const now = JSON.stringify([
          state.page,
          state.klass,
          state.days,
          state.events,
          state.saved,
          state.errors,
          state.messages,
          state.list,
        ]);
        if (now === last) return state;
        last = now;
      } else last = '';
      await this.wait(this.tick);
    }
    this.note(
      `gave up waiting for ${what}: page ${state?.page}, requests ${state?.pending}, loading ${state?.loading}, ` +
        `rows ${state?.klass?.rows.length ?? 'none'}, date ${state?.klass?.date ?? 'none'}`,
    );
    throw new PortalError('timeout', state?.failed || `${NOT_READY} (waiting for ${what})`);
  }

  private whole(state: PageState, date: string): ClassView {
    const klass = state.klass;
    if (state.problem) throw new PortalError('page', state.problem);
    if (!klass || klass.date !== date) throw new PortalError('page', 'SAP is showing a different class.');
    if (!klass.rows.length) throw new PortalError('page', 'SAP shows no students for this class.');
    if (klass.expected !== null && klass.rows.length !== klass.expected)
      throw new PartList(klass.expected, klass.rows.length);
    return klass;
  }

  /** The class list or the calendar, whichever SAP is showing. */
  calendarOrList() {
    return this.settle((s) => (s.page === 'attendance' ? s.days.length > 0 : s.events.length > 0), 'your classes');
  }

  /** Goes from a calendar back to the class list, with SAP's own button. */
  async leaveCourse(): Promise<PageState> {
    await this.act({ cmd: 'restart' });
    return this.settle((s) => s.page === 'select' && s.events.length > 0, 'the class list', 900);
  }

  /** Selects a class in SAP's list, presses Continue and waits for its calendar. */
  async openCourse(key: string): Promise<PageState> {
    let state = await this.calendarOrList();
    if (state.page === 'attendance') {
      if (courseKey(state) === key) return state;
      state = await this.leaveCourse();
    }
    if (state.events.filter((e) => e.key === key).length !== 1)
      throw new PortalError('changed', 'That class is not in SAP’s list. Check the list again.');
    const picked = (s: PageState) =>
      s.events
        .filter((e) => e.selected)
        .map((e) => e.key)
        .join() === key;
    // SAP may take a row selection in more than one way, so each is tried in turn.
    for (const way of [0, 1, 2] as const) {
      if (picked(state)) break;
      await this.act({ cmd: 'pick', key, way });
      try {
        state = await this.settle(picked, 'the class to be selected', 500, this.timeout / 4);
      } catch (e) {
        if ((e as PortalError).trouble !== 'timeout') throw e;
        state = await this.read();
      }
    }
    if (!picked(state)) throw new PortalError('page', 'The app could not select this class. Choose it on the SAP page.');

    const before = new Set(state.messages.map((m) => m.id));
    const news = (s: PageState) => s.messages.filter((m) => !before.has(m.id));
    await this.act({ cmd: 'continue', key });
    const refused = (messages: Message[]) => new PortalError('sap', messages.map((m) => m.text).join(' '));
    try {
      // SAP can take a long time to build the calendar.
      state = await this.settle(
        (s) => (s.page === 'attendance' ? s.days.length > 0 : news(s).length > 0),
        'the class calendar',
        900,
        this.timeout * 2,
      );
    } catch (e) {
      // The same refusal as before may stay on screen without counting as new.
      const left = (e as PortalError).trouble === 'timeout' ? await this.read() : null;
      if (left?.page === 'select' && left.messages.length) throw refused(left.messages);
      throw e;
    }
    if (state.page === 'select') throw refused(news(state));
    if (courseKey(state) !== key) throw new PortalError('changed', 'SAP opened a different class.');
    return state;
  }

  /** Presses a calendar arrow and waits for other months. */
  private async turn(state: PageState, dir: -1 | 1) {
    const first = state.days[0].date;
    await this.act({ cmd: 'month', dir });
    return this.settle((s) => !!s.days.length && s.days[0].date !== first, 'the next month');
  }

  /** The calendar, opened again first if SAP has gone back to its class list. */
  async calendar(course?: string): Promise<PageState> {
    const state = course === undefined ? null : await this.calendarOrList();
    if (state?.page === 'select') return this.openCourse(course!);
    return this.settle((s) => !!s.days.length, 'the calendar');
  }

  /** Moves SAP's calendar until it holds the whole of a month. */
  async showMonth(month: string, course?: string): Promise<PageState> {
    let state = await this.calendar(course);
    for (let turns = 0; ; turns++) {
      const shown = wholeMonths(state.days);
      if (shown.includes(month)) return state;
      if (turns >= 12 || !shown.length) throw new PortalError('page', 'That month is not in SAP’s calendar.');
      state = await this.turn(state, month < shown[0] ? -1 : 1);
    }
  }

  /** Brings a date into SAP's calendar, selects it and reads the class. */
  async openDate(date: string, course?: string): Promise<{ state: PageState; klass: ClassView }> {
    let state = await this.calendar(course);
    // SAP may show a day of the next or previous month without its class.
    if (!wholeMonths(state.days).includes(date.slice(0, 7))) state = await this.showMonth(date.slice(0, 7));
    if (state.klass?.date !== date) {
      await this.act({ cmd: 'day', date });
      state = await this.settle((s) => s.klass?.date === date && s.klass.rows.length > 0, 'the class to open', 900);
    }
    return { state, klass: this.whole(state, date) };
  }

  /**
   * Every student of one class, read from one of its dates. It opens the class
   * and a date; nothing on SAP is changed or saved.
   * @param today "2026-11-28": a class already held is read before one to come
   */
  async studentsOf(key: string, today: string, stop: () => boolean = () => false): Promise<ClassView> {
    const halt = () => {
      if (stop()) throw new PortalError('cancelled', 'Stopped.');
    };
    let state = await this.openCourse(key);
    halt();
    const dates = () => {
      const whole = wholeMonths(state.days);
      const found = state.days.filter((d) => d.status !== 'none' && whole.includes(d.date.slice(0, 7))).map((d) => d.date);
      const past = found.filter((d) => d <= today).reverse();
      return [...past, ...found.filter((d) => d > today)];
    };
    // A term that has not begun, or has ended, has its dates in other months.
    const first = wholeMonths(state.days);
    for (const [dir, from] of [
      [-1, first[0]],
      [1, first[first.length - 1]],
    ] as const) {
      for (let step = 1; step <= 6 && from && !dates().length; step++) {
        state = await this.showMonth(monthFrom(from, dir * step), key);
        halt();
      }
    }

    let trouble = new PortalError('page', 'SAP’s calendar shows no dates for this class.');
    let silent = 0;
    // One date may be empty or slow where the next is fine.
    for (const date of dates().slice(0, 3)) {
      try {
        return (await this.openDate(date, key)).klass;
      } catch (error) {
        const e = error as PortalError;
        if (e.trouble === 'timeout') silent++;
        else if (e.trouble !== 'page' || e instanceof PartList) throw e;
        trouble = e;
      }
      halt();
      if (silent === 2) break;
    }
    throw trouble;
  }

  private async choose(date: string, no: string, absent: boolean) {
    await this.act({ cmd: 'open', no });
    await this.settle((s) => s.list, 'the list of choices', 100);
    await this.act({ cmd: 'choose', no, absent });
    const value = absent ? 'Absent' : '';
    return this.settle(
      (s) => !s.list && s.klass?.date === date && s.klass.rows.some((r) => r.no === no && r.value === value),
      'the mark to appear',
      900,
    );
  }

  private async setCompleted(date: string, completed: boolean) {
    await this.act({ cmd: 'complete' });
    return this.settle((s) => s.klass?.date === date && s.klass.completed === completed, 'the completed box', 900);
  }

  async save(request: SaveRequest, hooks: SaveHooks = {}): Promise<ClassView> {
    const { date, seen } = request;
    const absent = new Set(request.absent);
    hooks.step?.('open');
    const opened = await this.openDate(date, request.course);
    let { klass } = opened;
    if (request.course !== undefined && courseKey(opened.state) !== request.course)
      throw new PortalError('changed', 'SAP is showing another class. Choose the right one and try again.');

    // The teacher's decisions were made on what was read before. If SAP differs now, stop.
    const numbers = Object.keys(seen.values);
    const same =
      klass.rows.length === numbers.length &&
      klass.rows.every((r) => r.no in seen.values && r.value === seen.values[r.no]) &&
      klass.completed === seen.completed;
    if (!same)
      throw new PortalError('changed', 'This class changed on SAP since you opened it. Check the new marks, then save again.');
    if (request.absent.some((no) => !(no in seen.values))) throw new PortalError('changed', 'The class list has changed.');

    const target: Record<string, string> = {};
    for (const no of numbers) target[no] = absent.has(no) ? 'Absent' : seen.values[no] === 'Absent' ? '' : seen.values[no];
    const matches = (k: ClassView, values: Record<string, string>) =>
      k.date === date && k.rows.length === numbers.length && k.rows.every((r) => r.value === values[r.no]);
    const changes = numbers.filter((no) => target[no] !== seen.values[no]);
    let touched = false;
    let pressed = false;

    try {
      if (changes.length && klass.rows.some((r) => r.locked) && klass.completed) {
        touched = true;
        klass = this.whole(await this.setCompleted(date, false), date);
      }
      if (changes.some((no) => klass.rows.find((r) => r.no === no)?.locked))
        throw new PortalError('page', 'SAP has locked the marks for this class.');

      for (let i = 0; i < changes.length; i++) {
        hooks.step?.('mark', i, changes.length);
        touched = true;
        klass = this.whole(await this.choose(date, changes[i], target[changes[i]] === 'Absent'), date);
      }

      hooks.step?.('check');
      if (klass.completed !== null && klass.completed !== request.complete) {
        touched = true;
        klass = this.whole(await this.setCompleted(date, request.complete), date);
      }
      if (request.complete && klass.completed !== true)
        throw new PortalError('page', 'The “Attendance Completed” box was not found on SAP.');
      if (!matches(klass, target)) throw new PortalError('page', 'The marks on SAP do not match yours.');

      if (hooks.approve) {
        const earlier = new Set((await this.read()).saved);
        if (!(await hooks.approve())) {
          // Save may have been pressed on the SAP page itself while it was on show.
          pressed = (await this.read()).saved.some((id) => !earlier.has(id));
          throw new PortalError('cancelled', pressed ? 'SAP was saved from its own page.' : 'You cancelled before saving.');
        }
      }

      // Read once more: the page may have been touched while it was on show.
      let state = await this.settle((s) => s.klass?.date === date, 'the class');
      if (!matches(this.whole(state, date), target) || state.klass!.completed !== klass.completed)
        throw new PortalError('changed', 'The SAP page changed before saving.');

      hooks.step?.('save');
      const before = new Set(state.saved);
      const errorsBefore = state.errors.join('|');
      // From here on Save may have been pressed, unless the page says it was not.
      pressed = true;
      const { value } = await this.send<{ ok: boolean; why?: string }>({ cmd: 'save' });
      this.note(`save button: ${value ? (value.ok ? 'pressed' : value.why) : 'no reply'}`);
      if (value && !value.ok) {
        pressed = false;
        throw new PortalError('page', value.why ?? NOT_READY);
      }
      state = await this.settle(
        (s) => s.saved.some((id) => !before.has(id)) || (s.errors.length > 0 && s.errors.join('|') !== errorsBefore),
        'SAP to confirm the save',
        900,
      );
      if (!state.saved.some((id) => !before.has(id))) throw new PortalError('sap', `SAP reported: ${state.errors.join(' ')}`);

      hooks.step?.('verify');
      const after = this.whole(state, date);
      if (!matches(after, target) || (request.complete && after.completed !== true))
        throw new PortalError('page', 'SAP confirmed a save, but the page does not show your marks.');
      this.note(`saved: ${changes.length} changed, completed ${request.complete}`);
      return after;
    } catch (error) {
      const e = error instanceof PortalError ? error : new PortalError('page', String((error as Error)?.message ?? error));
      this.note(`save stopped (${e.trouble}) ${pressed ? 'after' : 'before'} pressing Save`);
      if (pressed) throw new PortalError(e.trouble, e.message, 'unknown');
      const clean = !touched || (await this.undo(date, seen));
      throw new PortalError(e.trouble, e.message, 'no', !clean);
    }
  }

  /** Puts SAP's page back as it was, so that nothing unsaved is left on it. */
  private async undo(date: string, seen: SaveRequest['seen']): Promise<boolean> {
    try {
      let state = await this.settle((s) => s.klass?.date === date, 'the class');
      if (state.klass!.completed && seen.completed === false) state = await this.setCompleted(date, false);
      // Rows can only be edited while the box is clear.
      const wrong = state.klass!.rows.filter((r) => r.value !== seen.values[r.no]);
      if (wrong.length && state.klass!.completed) state = await this.setCompleted(date, false);
      for (const r of wrong) {
        const value = seen.values[r.no];
        if (value !== '' && value !== 'Absent') return false;
        state = await this.choose(date, r.no, value === 'Absent');
      }
      if (seen.completed !== null && state.klass!.completed !== seen.completed)
        state = await this.setCompleted(date, seen.completed);
      return state.klass!.completed === seen.completed && state.klass!.rows.every((r) => r.value === seen.values[r.no]);
    } catch {
      return false;
    }
  }
}
