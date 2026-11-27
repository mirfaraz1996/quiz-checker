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

export interface PageState {
  page: 'attendance' | 'login' | 'other' | 'away';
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

/** The web page, wherever it runs. */
export interface Bridge {
  run(script: string): Promise<{ result?: string; away?: boolean; failed?: string }>;
}

export type Command =
  | { cmd: 'state' }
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
      dialog: false,
      list: false,
      problem: '',
      failed,
    };
  }

  private async act(command: Exclude<Command, { cmd: 'state' }>) {
    const label = command.cmd === 'open' || command.cmd === 'choose' ? command.cmd : JSON.stringify(command);
    const { value } = await this.send<{ ok: boolean; why?: string }>(command);
    this.note(`${label}: ${value?.ok ? 'pressed' : (value?.why ?? 'no reply')}`);
    if (!value?.ok) throw new PortalError('page', value?.why ?? NOT_READY);
  }

  /**
   * Waits until the page shows what is wanted and has been still for two reads.
   * Time is counted in reads, so a phone that was asleep does not time out at once.
   */
  async settle(want: (s: PageState) => boolean, what: string, quiet = 500): Promise<PageState> {
    let last = '';
    let state: PageState | null = null;
    for (let spent = 0; spent <= this.timeout; spent += this.tick) {
      state = await this.read();
      if (state.page === 'login') throw new PortalError('signed-out', 'The university signed you out. Sign in again.');
      if (state.dialog) throw new PortalError('dialog', 'SAP is showing a question or message. Open the SAP page to read it.');
      const still = state.page === 'attendance' && !state.loading && state.pending === 0 && state.quiet >= quiet;
      if (still && want(state)) {
        const now = JSON.stringify([state.klass, state.days, state.saved, state.errors, state.list]);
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
      throw new PortalError(
        'page',
        `SAP has ${klass.expected} students but only ${klass.rows.length} are on the page. Mark this class on SAP.`,
      );
    return klass;
  }

  /** Presses a calendar arrow and waits for other months. */
  private async turn(state: PageState, dir: -1 | 1) {
    const first = state.days[0].date;
    await this.act({ cmd: 'month', dir });
    return this.settle((s) => !!s.days.length && s.days[0].date !== first, 'the next month');
  }

  /** Moves SAP's calendar until it holds the whole of a month. */
  async showMonth(month: string): Promise<PageState> {
    let state = await this.settle((s) => !!s.days.length, 'the calendar');
    for (let turns = 0; ; turns++) {
      const shown = wholeMonths(state.days);
      if (shown.includes(month)) return state;
      if (turns >= 12 || !shown.length) throw new PortalError('page', 'That month is not in SAP’s calendar.');
      state = await this.turn(state, month < shown[0] ? -1 : 1);
    }
  }

  /** Brings a date into SAP's calendar, selects it and reads the class. */
  async openDate(date: string): Promise<{ state: PageState; klass: ClassView }> {
    let state = await this.settle((s) => !!s.days.length, 'the attendance screen');
    if (!state.days.some((d) => d.date === date)) state = await this.showMonth(date.slice(0, 7));
    if (state.klass?.date !== date) {
      await this.act({ cmd: 'day', date });
      state = await this.settle((s) => s.klass?.date === date && s.klass.rows.length > 0, 'the class to open', 900);
    }
    return { state, klass: this.whole(state, date) };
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
    const opened = await this.openDate(date);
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
