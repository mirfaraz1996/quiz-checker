// The save steps against an in-memory stand-in for SAP. All students are made up.
import { describe, expect, it } from 'vitest';
import {
  courseKey,
  Portal,
  PortalError,
  wholeMonths,
  type Bridge,
  type Command,
  type PageState,
  type SaveRequest,
} from '../src/att/portal';

interface Marks {
  values: Record<string, string>;
  completed: boolean;
}

const NOS = ['100001', '100002', '100003', '100004'];
const blank = (completed = false): Marks => ({ values: Object.fromEntries(NOS.map((n) => [n, ''])), completed });
const copy = (m: Marks): Marks => ({ values: { ...m.values }, completed: m.completed });

class FakeSap implements Bridge {
  records: Record<string, Marks> = { '2026-11-25': blank(), '2026-10-05': blank(true) };
  open: Marks | null = null;
  date = '';
  month = '2026-11';
  focus = '';
  list = false;
  busy = 0;
  saved: string[] = [];
  errors: string[] = [];
  login = false;
  dialog = false;
  saves = 0;
  actions: string[] = [];
  expected = NOS.length;
  /** Ways of misbehaving. */
  save: 'ok' | 'error' | 'silent' | 'wrong' | 'missing' | 'no-reply' = 'ok';
  wrongRow = false;
  signOutAfter = Infinity;
  dialogAfter = Infinity;

  async run(script: string) {
    const command = JSON.parse(script.slice(script.lastIndexOf(')(') + 2, -1)) as Command;
    if (command.cmd === 'state') return { result: JSON.stringify(this.state()) };
    this.actions.push(command.cmd);
    const done = this.act(command);
    this.busy = 2;
    if (command.cmd === 'save' && this.save === 'missing')
      return { result: JSON.stringify({ ok: false, why: 'No Save button.' }) };
    // The click went through but the answer was lost.
    if (command.cmd === 'save' && this.save === 'no-reply') return { failed: 'lost' };
    const marked = this.actions.filter((a) => a === 'choose').length;
    if (marked >= this.signOutAfter) this.login = true;
    if (marked >= this.dialogAfter) this.dialog = true;
    return { result: JSON.stringify(done) };
  }

  private act(command: Exclude<Command, { cmd: 'state' }>) {
    const m = this.open;
    if (command.cmd === 'month') {
      this.month = command.dir < 0 ? '2026-10' : '2026-11';
    } else if (command.cmd === 'day') {
      this.date = command.date;
      this.open = copy(this.records[command.date]);
      this.saved = [];
    } else if (!m) return { ok: false, why: 'no class' };
    else if (command.cmd === 'open') {
      if (m.completed) return { ok: false, why: 'locked' };
      this.focus = command.no;
      this.list = true;
    } else if (command.cmd === 'choose') {
      if (!this.list) return { ok: false, why: 'closed' };
      const row = this.wrongRow ? NOS[NOS.indexOf(this.focus) + 1] : this.focus;
      // Only the first choice goes astray, so that putting things back can work.
      this.wrongRow = false;
      m.values[row] = command.absent ? 'Absent' : '';
      this.list = false;
      this.saved = [];
    } else if (command.cmd === 'complete') {
      m.completed = !m.completed;
      this.saved = [];
    } else if (command.cmd === 'save') {
      this.saves++;
      if (this.save === 'error') this.errors = ['Booking is locked by another user'];
      if (this.save === 'ok' || this.save === 'wrong' || this.save === 'no-reply') {
        this.records[this.date] = copy(m);
        this.saved = [`message-${this.saves}`];
        if (this.save === 'wrong') m.values[NOS[0]] = 'Absent';
      }
    }
    return { ok: true };
  }

  private state(): PageState {
    const busy = this.busy > 0;
    if (busy) this.busy--;
    const m = this.open;
    return {
      page: this.login ? 'login' : 'attendance',
      pending: busy ? 1 : 0,
      quiet: busy ? 0 : 5000,
      loading: false,
      event: 'Sample event',
      module: 'Sample module',
      code: 'XYZ100',
      days: Array.from({ length: this.month === '2026-11' ? 30 : 31 }, (_, i) => {
        const date = `${this.month}-${String(i + 1).padStart(2, '0')}`;
        const record = this.records[date];
        return { date, status: record ? (record.completed ? ('done' as const) : ('incomplete' as const)) : ('none' as const) };
      }),
      klass: m
        ? {
            date: this.date,
            start: '09:00',
            end: '09:54',
            completed: m.completed,
            expected: this.expected,
            rows: NOS.map((no) => ({ no, reg: '', name: `Sample ${no}`, value: m.values[no], locked: m.completed, total: '0' })),
          }
        : null,
      saved: [...this.saved],
      errors: [...this.errors],
      messages: [],
      events: [],
      term: '',
      more: false,
      dialog: this.dialog,
      list: this.list,
      problem: '',
    };
  }
}

const setup = () => {
  const sap = new FakeSap();
  const portal = new Portal(sap, 'driver', async () => {}, 100, 3000);
  return { sap, portal };
};

const request = (change: Partial<SaveRequest> = {}): SaveRequest => ({
  date: '2026-11-25',
  seen: blank(),
  absent: ['100002', '100004'],
  complete: true,
  ...change,
});

const failure = async (run: Promise<unknown>) => {
  const error = await run.then(
    () => null,
    (e) => e,
  );
  expect(error).toBeInstanceOf(PortalError);
  return error as PortalError;
};

describe('saving attendance to SAP', () => {
  it('marks exactly the chosen students, ticks completed, saves and checks', async () => {
    const { sap, portal } = setup();
    const after = await portal.save(request());
    expect(sap.records['2026-11-25']).toEqual({
      values: { '100001': '', '100002': 'Absent', '100003': '', '100004': 'Absent' },
      completed: true,
    });
    expect(after.completed).toBe(true);
    expect(sap.saves).toBe(1);
  });

  it('can save without ticking completed', async () => {
    const { sap, portal } = setup();
    await portal.save(request({ complete: false }));
    expect(sap.records['2026-11-25'].completed).toBe(false);
    expect(sap.records['2026-11-25'].values['100002']).toBe('Absent');
  });

  it('corrects a finished class by clearing the box first and ticking it again', async () => {
    const { sap, portal } = setup();
    const seen = blank(true);
    await portal.save(request({ date: '2026-10-05', seen, absent: ['100001'] }));
    expect(sap.records['2026-10-05']).toEqual({ values: { ...seen.values, '100001': 'Absent' }, completed: true });
    expect(sap.actions.filter((a) => a === 'complete')).toHaveLength(2);
    expect(sap.actions).toContain('month');
  });

  it('touches nothing when SAP changed since the class was read', async () => {
    const { sap, portal } = setup();
    sap.records['2026-11-25'].values['100003'] = 'Absent';
    const error = await failure(portal.save(request()));
    expect(error.trouble).toBe('changed');
    expect(error.saved).toBe('no');
    expect(sap.actions).toEqual(['day']);
  });

  it('refuses when not every student is on the page', async () => {
    const { sap, portal } = setup();
    sap.expected = 70;
    const error = await failure(portal.save(request()));
    expect(error.message).toContain('70 students');
    expect(sap.saves).toBe(0);
    expect(sap.actions).toEqual(['day']);
  });

  it('never saves when a choice lands on the wrong student, and puts it back', async () => {
    const { sap, portal } = setup();
    sap.wrongRow = true;
    const error = await failure(portal.save(request()));
    expect(error.saved).toBe('no');
    expect(error.leftover).toBe(false);
    expect(sap.saves).toBe(0);
    expect(sap.open).toEqual(blank());
  });

  it('reports an SAP error as not confirmed', async () => {
    const { sap, portal } = setup();
    sap.save = 'error';
    const error = await failure(portal.save(request()));
    expect(error).toMatchObject({ trouble: 'sap', saved: 'unknown' });
    expect(error.message).toContain('locked by another user');
  });

  it('does not call it saved when SAP says nothing', async () => {
    const { sap, portal } = setup();
    sap.save = 'silent';
    expect(await failure(portal.save(request()))).toMatchObject({ trouble: 'timeout', saved: 'unknown' });
    expect(sap.records['2026-11-25']).toEqual(blank());
  });

  it('says nothing was saved when the Save button is not there', async () => {
    const { sap, portal } = setup();
    sap.save = 'missing';
    expect(await failure(portal.save(request()))).toMatchObject({ saved: 'no', leftover: false });
    expect(sap.open).toEqual(blank());
  });

  it('still waits for SAP when the answer to the Save press is lost', async () => {
    const { sap, portal } = setup();
    sap.save = 'no-reply';
    expect((await portal.save(request())).completed).toBe(true);
  });

  it('ignores an old success message that was already on the page', async () => {
    const { sap, portal } = setup();
    await portal.openDate('2026-11-25');
    sap.saved = ['old-message'];
    sap.save = 'silent';
    // Nothing changes, so the old message is still showing when Save is pressed.
    const error = await failure(portal.save(request({ absent: [], complete: false })));
    expect(error.saved).toBe('unknown');
  });

  it('checks the marks again after SAP confirms', async () => {
    const { sap, portal } = setup();
    sap.save = 'wrong';
    const error = await failure(portal.save(request({ complete: false })));
    expect(error).toMatchObject({ saved: 'unknown' });
    expect(error.message).toContain('does not show your marks');
  });

  it('restores the page when the teacher cancels', async () => {
    const { sap, portal } = setup();
    const error = await failure(portal.save(request(), { approve: async () => false }));
    expect(error).toMatchObject({ trouble: 'cancelled', saved: 'no', leftover: false });
    expect(sap.saves).toBe(0);
    expect(sap.open).toEqual(blank());
  });

  it('notices a save made on the SAP page while it was shown', async () => {
    const { sap, portal } = setup();
    const approve = async () => {
      await sap.run('(driver)({"cmd":"save"})');
      return false;
    };
    expect(await failure(portal.save(request(), { approve }))).toMatchObject({ saved: 'unknown' });
  });

  it('stops if the page is edited while it is shown', async () => {
    const { sap, portal } = setup();
    const approve = async () => {
      sap.open!.values['100001'] = 'Absent';
      return true;
    };
    const error = await failure(portal.save(request(), { approve }));
    expect(error).toMatchObject({ trouble: 'changed', saved: 'no' });
    expect(sap.saves).toBe(0);
  });

  it('warns that marks may be left on the page after a sign-out', async () => {
    const { sap, portal } = setup();
    sap.signOutAfter = 1;
    expect(await failure(portal.save(request()))).toMatchObject({ trouble: 'signed-out', saved: 'no', leftover: true });
    expect(sap.saves).toBe(0);
  });

  it('stops when SAP asks a question', async () => {
    const { sap, portal } = setup();
    sap.dialogAfter = 1;
    expect(await failure(portal.save(request()))).toMatchObject({ trouble: 'dialog', saved: 'no' });
    expect(sap.saves).toBe(0);
  });

  it('refuses to save into another class', async () => {
    const { sap, portal } = setup();
    const error = await failure(portal.save(request({ course: 'ABC999|Another event' })));
    expect(error).toMatchObject({ trouble: 'changed', saved: 'no' });
    expect(sap.actions).toEqual(['day']);
    await portal.save(request({ course: courseKey({ code: 'XYZ100', event: 'Sample event' }) }));
    expect(sap.saves).toBe(1);
  });

  it('finds which months SAP’s calendar holds completely', () => {
    const days = [];
    for (let d = Date.UTC(2026, 9, 25); d <= Date.UTC(2027, 1, 6); d += 86400000)
      days.push({ date: new Date(d).toISOString().slice(0, 10), status: 'none' as const });
    expect(wholeMonths(days)).toEqual(['2026-11', '2026-12', '2027-01']);
    expect(wholeMonths(days.filter((d) => d.date >= '2026-11-01'))).toEqual(['2026-11', '2026-12', '2027-01']);
    expect(wholeMonths([])).toEqual([]);
  });

  it('keeps student details out of its log', async () => {
    const { sap, portal } = setup();
    sap.wrongRow = true;
    await failure(portal.save(request()));
    await portal.save(request());
    expect(portal.log.join('\n')).not.toMatch(/10000\d|Sample/);
  });
});

/** SAP's class list in front of one calendar. Classes are made up. */
class FakeList implements Bridge {
  open = '';
  picked = '';
  busy = 0;
  held = false;
  /** Which of the three ways of selecting a row this page takes. */
  takes = 0;
  actions: string[] = [];
  refusals = 0;

  async run(script: string) {
    const command = JSON.parse(script.slice(script.lastIndexOf(')(') + 2, -1)) as Command;
    if (command.cmd === 'state') return { result: JSON.stringify(this.state()) };
    this.actions.push(command.cmd === 'pick' ? `pick${command.way}` : command.cmd);
    this.busy = 2;
    if (command.cmd === 'pick' && command.way === this.takes) this.picked = command.key;
    if (command.cmd === 'continue') {
      if (this.held) this.refusals++;
      else this.open = command.key;
    }
    if (command.cmd === 'restart') this.open = this.picked = '';
    return { result: JSON.stringify({ ok: true }) };
  }

  private state(): PageState {
    const busy = this.busy > 0;
    if (busy) this.busy--;
    const [code, event] = this.open.split('|');
    const refusal = { id: `refusal-${this.refusals}`, type: 'error', text: 'User 1 is maintaining the attendance' };
    return {
      page: this.open ? 'attendance' : 'select',
      pending: busy ? 1 : 0,
      quiet: busy ? 0 : 5000,
      loading: false,
      event: event ?? '',
      module: '',
      code: this.open ? code : '',
      days: this.open ? [{ date: '2026-11-25', status: 'incomplete' }] : [],
      klass: null,
      saved: [],
      errors: [],
      messages: !this.open && this.refusals ? [refusal] : [],
      events: this.open
        ? []
        : ['AAA1|First', 'BBB2|Second'].map((key) => {
            const [c, title] = key.split('|');
            return { key, title, code: c, module: title, selected: this.picked === key };
          }),
      term: 'Fall 2026',
      more: false,
      dialog: false,
      list: false,
      problem: '',
    };
  }
}

const listed = () => {
  const sap = new FakeList();
  const portal = new Portal(sap, 'driver', async () => {}, 100, 3000);
  return { sap, portal };
};

describe('choosing a class on SAP', () => {
  it('selects the class, presses Continue and waits for its calendar', async () => {
    const { sap, portal } = listed();
    expect(courseKey(await portal.openCourse('BBB2|Second'))).toBe('BBB2|Second');
    expect(sap.actions).toEqual(['pick0', 'continue']);
  });

  it('tries the other ways of selecting a row before giving up', async () => {
    const { sap, portal } = listed();
    sap.takes = 2;
    await portal.openCourse('AAA1|First');
    expect(sap.actions).toEqual(['pick0', 'pick1', 'pick2', 'continue']);
  });

  it('never presses Continue when the row will not select', async () => {
    const { sap, portal } = listed();
    sap.takes = 9;
    expect(await failure(portal.openCourse('AAA1|First'))).toMatchObject({ trouble: 'page', saved: 'no' });
    expect(sap.actions).toEqual(['pick0', 'pick1', 'pick2']);
  });

  it('passes on what SAP says when it refuses, each time', async () => {
    const { sap, portal } = listed();
    sap.held = true;
    for (let i = 0; i < 2; i++) {
      const error = await failure(portal.openCourse('AAA1|First'));
      expect(error).toMatchObject({ trouble: 'sap', saved: 'no', message: 'User 1 is maintaining the attendance' });
    }
    sap.held = false;
    await portal.openCourse('AAA1|First');
    expect(sap.open).toBe('AAA1|First');
  });

  it('leaves an open class with Start Over to open another', async () => {
    const { sap, portal } = listed();
    sap.open = 'AAA1|First';
    await portal.openCourse('AAA1|First');
    expect(sap.actions).toEqual([]);
    await portal.openCourse('BBB2|Second');
    expect(sap.actions).toEqual(['restart', 'pick0', 'continue']);
  });

  it('opens the class again when SAP is back at its list', async () => {
    const { sap, portal } = listed();
    expect(courseKey(await portal.calendar('AAA1|First'))).toBe('AAA1|First');
    expect(sap.actions).toEqual(['pick0', 'continue']);
  });

  it('does not open a class that has left the list', async () => {
    const { sap, portal } = listed();
    expect(await failure(portal.openCourse('CCC3|Third'))).toMatchObject({ trouble: 'changed' });
    expect(sap.actions).toEqual([]);
  });
});
