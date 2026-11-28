// The class page's idea of what is coming up, taken, and not taken.
import { describe, expect, it } from 'vitest';
// @ts-expect-error: plain JavaScript, deployed as it is
import { addDays, dayPlan, focus, isoDate, missed, mondayOf, totals, weekday } from '../cloudflare/public/plan.js';

// 7 September 2026 is a Monday. Times are local, as in the browser.
const at = (date: string, hours: number, minutes = 0) => new Date(`${date}T${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00`);

const klass = (id: string, count: number, ...slots: Array<[day: number, start: number]>) => ({
  id,
  name: id,
  count,
  slots: slots.map(([day, start]) => ({ day, start, end: start + 55, room: '' })),
});

const taken = (id: string, date: string, hours: number, extra: object = {}) => ({
  id: `${id}-${date}-${hours}`,
  class: id,
  date,
  started: at(date, hours, 2).getTime(),
  ended: at(date, hours, 12).getTime(),
  present: 8,
  total: 10,
  sap: null,
  ...extra,
});

const data = (sessions: object[] = [], skipped: object[] = []) => ({
  classes: [klass('se', 10, [0, 540], [2, 540]), klass('db', 10, [0, 660]), klass('new', 0, [0, 780])],
  sessions,
  skipped,
});

const statuses = (d: object, date: string, now: Date) => dayPlan(d, date, now).map((e: any) => `${e.class.id}:${e.status}`);

describe('days', () => {
  it('counts from Monday', () => {
    expect(weekday('2026-09-07')).toBe(0);
    expect(weekday('2026-09-13')).toBe(6);
    expect(mondayOf('2026-09-13')).toBe('2026-09-07');
    expect(addDays('2026-08-31', 1)).toBe('2026-09-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(isoDate(at('2026-09-07', 0, 1))).toBe('2026-09-07');
  });
});

describe('today’s classes', () => {
  it('goes from upcoming to soon to now to not taken', () => {
    const d = data([taken('se', '2026-09-02', 9)]);
    const see = (h: number, m: number) => statuses(d, '2026-09-07', at('2026-09-07', h, m))[0];
    expect(see(8, 44)).toBe('se:upcoming');
    expect(see(8, 45)).toBe('se:soon');
    expect(see(9, 0)).toBe('se:now');
    expect(see(9, 54)).toBe('se:now');
    expect(see(9, 55)).toBe('se:missed');
  });

  it('shows what is open, taken, not held, or has nobody to mark', () => {
    const d = data(
      [taken('se', '2026-09-07', 9), taken('db', '2026-09-07', 11, { ended: null })],
      [],
    );
    expect(statuses(d, '2026-09-07', at('2026-09-07', 15))).toEqual(['se:taken', 'db:open', 'new:nolist']);
    const none = data([], [{ class: 'db', date: '2026-09-07', start: 660 }]);
    expect(statuses(none, '2026-09-07', at('2026-09-07', 15))).toEqual(['se:missed', 'db:skipped', 'new:nolist']);
  });

  it('gives attendance to the nearest time, and lists any outside the timetable', () => {
    const two = { classes: [klass('lab', 5, [0, 540], [0, 840])], sessions: [taken('lab', '2026-09-07', 14)], skipped: [] };
    expect(statuses(two, '2026-09-07', at('2026-09-07', 17))).toEqual(['lab:missed', 'lab:taken']);
    const tuesday = dayPlan(data([taken('se', '2026-09-08', 10)]), '2026-09-08', at('2026-09-08', 17));
    expect(tuesday).toHaveLength(1);
    expect(tuesday[0]).toMatchObject({ slot: null, status: 'taken' });
  });
});

describe('classes not taken', () => {
  it('starts counting from the first attendance, newest first', () => {
    const d = data([taken('se', '2026-09-07', 9)]);
    const list = missed(d, at('2026-09-14', 12)).map((e: any) => `${e.date} ${e.class.id}`);
    // Monday 14th at noon: se and db have passed. Wednesday 9th was not taken.
    expect(list).toEqual(['2026-09-14 db', '2026-09-14 se', '2026-09-09 se', '2026-09-07 db']);
  });

  it('is empty before any attendance has ever been taken', () => {
    expect(missed(data(), at('2026-09-07', 8))).toEqual([]);
    expect(statuses(data(), '2026-08-31', at('2026-09-07', 8))).toEqual(['se:past', 'db:past', 'new:past']);
  });
});

describe('what comes first', () => {
  const pick = (d: object, now: Date) => {
    const f = focus(d, now);
    return [f.kind, f.entry?.class.id ?? f.class?.id, f.entry?.date];
  };

  it('is the open attendance, else the class that is on, else the next one', () => {
    expect(pick(data([taken('db', '2026-09-07', 11, { ended: null })]), at('2026-09-07', 9))[0]).toBe('open');
    expect(pick(data(), at('2026-09-07', 9, 10))).toEqual(['now', 'se', '2026-09-07']);
    expect(pick(data(), at('2026-09-07', 8, 50))).toEqual(['soon', 'se', '2026-09-07']);
    expect(pick(data(), at('2026-09-07', 10))).toEqual(['next', 'db', '2026-09-07']);
    expect(pick(data(), at('2026-09-07', 18))).toEqual(['next', 'se', '2026-09-09']);
    expect(focus({ classes: [], sessions: [], skipped: [] }, at('2026-09-07', 9)).kind).toBe('none');
  });

  it('adds up what was taken', () => {
    const d = data([taken('se', '2026-09-02', 9, { sap: 1 }), taken('se', '2026-09-07', 9, { present: 5 }), taken('db', '2026-09-07', 11, { ended: null })]);
    expect(totals(d, at('2026-09-07', 11, 5))).toEqual({ taken: 2, thisWeek: 1, notInSap: 1, missed: 0, average: 65 });
    expect(totals(data(), at('2026-09-07', 8)).average).toBeNull();
  });
});
