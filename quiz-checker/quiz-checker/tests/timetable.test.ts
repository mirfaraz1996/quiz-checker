import { describe, expect, it } from 'vitest';
import { readPage, readTimes, splitGroups, type Line, type TextBit } from '../src/core/timetableParse';
import * as T from '../src/core/timetable';
import { pageLines } from '../src/tt/pdf';

// A made-up teacher page laid out like an aSc Timetables export.
const HEADS = [
  ['Lecture 1', '9:00 - 9:55 AM'],
  ['Lecture 2', '9:55 - 10:50 AM'],
  ['Break', '10:50 - 11:10 AM'],
  ['Lecture 3', '11:10 AM - 12:05 PM'],
  ['Lecture 4', '12:05 - 1:00 PM'],
];
const LEFT = 44;
const WIDTH = 58;
const x = (column: number) => LEFT + column * WIDTH;

function bit(str: string, x0: number, y0: number, size: number, width = str.length * size * 0.45): TextBit {
  return { str, x0, y0, x1: x0 + width, y1: y0 + size, size };
}
const centred = (str: string, cx: number, y: number, size: number) => bit(str, cx - (str.length * size * 0.45) / 2, y, size);

function page(printed = 5) {
  const bits: TextBit[] = [
    centred('Timetable: Ms.Sample Teacher', 300, 580, 16),
    centred('Example Institute of Science', 300, 560, 11),
    ...HEADS.flatMap(([label, time], i) => [centred(label, x(i) + WIDTH / 2, 507, 13), centred(time, x(i) + WIDTH / 2, 490, 6)]),
    { str: 'Monday', x0: 26, x1: 36, y0: 430, y1: 466, size: 10 },
    { str: 'Tuesday', x0: 26, x1: 36, y0: 354, y1: 392, size: 10 },
    // Monday, lectures 1 and 2 in one box, with large type.
    bit('B1 - Room 7', x(2) - 42, 476, 7, 38),
    centred('ABC101 Intro to Examples', x(1), 449, 7),
    centred('(3+0)', x(1), 441, 7),
    bit('F-25 BS Testing - Section A (3rd Semester)/', x(0) + 5, 424, 3.4, 90),
    bit('F-25 BS Testing - Section B (3rd Semester)', x(0) + 5, 419, 3.4, 90),
    // Tuesday, lecture 3: room and class wrap onto two lines.
    bit('D4 - Computer', x(4) - 40, 400, 6.8, 37),
    bit('Lab II', x(4) - 22, 392, 6.8, 19),
    centred('Examples (Lab)', x(3) + WIDTH / 2, 370, 4.7),
    bit('F-24 BS Testing (5th', x(3) + 3, 341, 2.3, 30),
    bit('Semester)', x(3) + 3, 338, 2.3, 10),
    // Tuesday, lecture 4.
    centred('ABC101 Intro to', x(4) + WIDTH / 2, 372, 4.7),
    centred('Examples (3+0)', x(4) + WIDTH / 2, 366, 4.7),
    // The totals table.
    bit('Subjects', 380, 507, 10),
    bit('Count', 520, 507, 10),
    bit('ABC101 Intro to Examples (3+0)', 380, 477, 9, 120),
    bit('3', 522, 477, 9),
    bit('Lessons/week', 380, 300, 9),
    bit(String(printed), 522, 300, 9),
  ];
  const lines: Line[] = [];
  const v = (px: number, a: number, b: number) => lines.push({ x1: px, y1: a, x2: px, y2: b });
  const h = (py: number, a: number, b: number) => lines.push({ x1: a, y1: py, x2: b, y2: py });
  for (const y of [525, 486, 410, 334]) h(y, 17, x(5));
  v(17, 334, 525);
  for (let i = 0; i <= 5; i++) v(x(i), 486, 525);
  // Monday: no wall between lectures 1 and 2.
  for (const i of [0, 2, 3, 4, 5]) v(x(i), 410, 486);
  for (let i = 0; i <= 5; i++) v(x(i), 334, 410);
  return { bits, lines };
}

describe('timetable page reader', () => {
  it('reads the teacher, periods, boxes and checks the totals', () => {
    const { bits, lines } = page();
    const r = readPage(bits, lines);
    if ('error' in r) throw new Error(r.error);
    expect(r.teacher).toBe('Ms. Sample Teacher');
    expect(r.institution).toBe('Example Institute of Science');
    expect(r.periods.map((p) => [p.start, p.end, !!p.break])).toEqual([
      [540, 595, false],
      [595, 650, false],
      [650, 670, true],
      [670, 725, false],
      [725, 780, false],
    ]);
    expect(r.lessons).toHaveLength(3);
    expect(r.lessons[0]).toMatchObject({
      day: 0,
      start: 540,
      end: 650,
      lectures: 2,
      subject: 'ABC101 Intro to Examples (3+0)',
      room: 'B1 - Room 7',
      groups: ['F-25 BS Testing - Section A (3rd Semester)', 'F-25 BS Testing - Section B (3rd Semester)'],
    });
    expect(r.lessons[1]).toMatchObject({
      day: 1,
      start: 670,
      subject: 'Examples (Lab)',
      room: 'D4 - Computer Lab II',
      groups: ['F-24 BS Testing (5th Semester)'],
    });
    expect(r.lessons[2]).toMatchObject({ day: 1, start: 725, room: '', groups: [] });
    expect(r.printed).toBe(5);
    // 2 + 1 + 1 lectures were read, the page claims 5.
    expect(r.problems).toEqual(['The page says 5 lectures a week, 4 read.']);
  });

  it('reports nothing when the totals agree', () => {
    const { bits, lines } = page(4);
    const r = readPage(bits, lines);
    expect('error' in r ? r.error : r.problems).toEqual([]);
  });

  it('explains pages it cannot use', () => {
    expect(readPage([], [])).toHaveProperty('error');
    expect(readPage([bit('Staff meeting minutes', 40, 500, 12)], [])).toHaveProperty('error');
  });

  it('reads clock ranges in the styles timetables use', () => {
    expect(readTimes('9:55 - 10:50 AM')).toEqual({ start: 595, end: 650 });
    expect(readTimes('12:05 - 1:00 PM')).toEqual({ start: 725, end: 780 });
    expect(readTimes('11:10 AM - 12:05 PM')).toEqual({ start: 670, end: 725 });
    expect(readTimes('11:10 - 12:05 PM')).toEqual({ start: 670, end: 725 });
    expect(readTimes('2:00 - 2:55')).toEqual({ start: 840, end: 895 });
    expect(readTimes('14:00-14:55')).toEqual({ start: 840, end: 895 });
    expect(readTimes('Lecture 1')).toBeNull();
  });

  it('splits joined classes', () => {
    expect(splitGroups('BS One (1st Semester)/BS Two (1st Semester)')).toHaveLength(2);
    expect(splitGroups('F-26 BS One (1st Semester)/ F-26 BS Two - Section B (1st Semester)')).toHaveLength(2);
    expect(splitGroups('F-25 BS UI/UX Design (3rd Semester)')).toHaveLength(1);
  });

  it('keeps the pen position when a path is split across operators', () => {
    const OPS = { moveTo: 13, lineTo: 14, constructPath: 91, stroke: 20, endPath: 28 } as Record<string, number>;
    const lines = pageLines(
      [91, 91, 20, 91, 28],
      [
        [[13], [10, 10]],
        [[14], [90, 10]],
        null,
        [
          [13, 14],
          [0, 0, 0, 50],
        ],
        null,
      ],
      OPS,
      [1, 0, 0, 1, 0, 0],
    );
    // The last path is only a clipping outline, so it is not a ruled line.
    expect(lines).toEqual([{ x1: 10, y1: 10, x2: 90, y2: 10 }]);
  });
});

const lesson = (
  id: string,
  teacher: string,
  day: number,
  start: number,
  end: number,
  more: Partial<T.Lesson> = {},
): T.Lesson => ({
  id,
  teacher,
  day,
  start,
  end,
  subject: 'ABC101 Intro to Examples (3+0)',
  room: 'R1',
  groups: ['F-25 BS Testing - Section A (3rd Semester)'],
  ...more,
});

const table = (): T.Timetable => ({
  ...T.emptyTimetable(),
  periods: T.DEFAULT_PERIODS,
  teachers: ['Dr. Ada', 'Mr. Ben'],
  lessons: [
    lesson('a', 'Dr. Ada', 0, 540, 595),
    lesson('b', 'Dr. Ada', 0, 595, 650),
    lesson('c', 'Dr. Ada', 2, 840, 895, { room: 'R2' }),
    lesson('d', 'Mr. Ben', 0, 670, 780, { room: 'R2', groups: ['F-26 BS Other (1st Semester)'], subject: 'Other (Lab)' }),
  ],
});
const ada: T.Who = { kind: 'teacher', name: 'Dr. Ada' };

describe('timetable questions', () => {
  it('joins back-to-back lectures and counts them per day', () => {
    const week = T.weekLoad(table(), ada);
    expect(week.map((d) => [d.day, d.sessions.length, d.lectures])).toEqual([
      [0, 1, 2],
      [1, 0, 0],
      [2, 1, 1],
      [3, 0, 0],
      [4, 0, 0],
    ]);
  });

  it('knows what is on now and what comes next, across the weekend', () => {
    const now = T.status(table(), ada, { day: 0, minutes: 560 });
    expect(now.current[0].ids).toEqual(['a', 'b']);
    expect(now.next?.session.ids).toEqual(['c']);
    const friday = T.status(table(), ada, { day: 4, minutes: 600 });
    expect(friday.next).toMatchObject({ daysAhead: 3, inMinutes: 3 * 1440 - 60 });
    const justStarted = T.status(table(), ada, { day: 2, minutes: 840 });
    expect(justStarted.current).toHaveLength(1);
    expect(justStarted.next?.daysAhead).toBe(5);
  });

  it('finds free teachers, rooms and shared gaps', () => {
    const t = table();
    const free = T.availability(t, 'teacher', 0, 540, 595);
    expect(free.find((a) => a.name === 'Mr. Ben')).toMatchObject({ free: true, until: 670 });
    expect(free.find((a) => a.name === 'Dr. Ada')).toMatchObject({ free: false, until: 650 });
    expect(T.freeRooms(t, { day: 0, start: 670, end: 725 })).toEqual(['R1']);
    const both = T.commonFree(t, [ada, { kind: 'teacher', name: 'Mr. Ben' }]).filter((s) => s.day === 0);
    expect(both.map((s) => s.start)).toEqual([840, 895, 950]);
  });

  it('spots double bookings', () => {
    const t = table();
    expect(T.clashes(t)).toEqual([]);
    t.lessons.push(lesson('e', 'Mr. Ben', 0, 540, 595, { subject: 'Something else' }));
    expect(
      T.clashes(t)
        .map((c) => c.kind)
        .sort(),
    ).toEqual(['class', 'room']);
  });

  it('treats teachers sharing a lesson as one sitting, not a double booking', () => {
    const t = table();
    t.lessons.push(lesson('e', 'Mr. Ben', 0, 540, 595), lesson('f', 'Mr. Ben', 0, 595, 650));
    expect(T.clashes(t)).toEqual([]);
    const room = T.sessionsFor(t, { kind: 'room', name: 'R1' });
    expect(room).toHaveLength(1);
    expect(room[0]).toMatchObject({ teachers: ['Dr. Ada', 'Mr. Ben'], lectures: 2 });
    expect(room[0].ids.sort()).toEqual(['a', 'b', 'e', 'f']);
    expect(T.sessionsFor(t, ada)[0].teachers).toEqual(['Dr. Ada']);
  });

  it('plans one weekly reminder per session', () => {
    const r = T.reminders(table(), ada, 15);
    expect(r.map((x) => [x.day, x.minutes])).toEqual([
      [0, 525],
      [2, 825],
    ]);
    expect(r[0].title).toBe('Intro to Examples in 15 min');
    expect(r[0].body).toContain('9:00 AM in R1');
  });

  it('writes a calendar file with weekly events and short lines', () => {
    const ics = T.calendar(table(), ada, new Date(2026, 10, 26), 16);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics).toContain('DTSTART:20261130T090000');
    expect(ics).toContain('RRULE:FREQ=WEEKLY;COUNT=16');
    expect(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
  });

  it('replaces a teacher on re-import and keeps what was added by hand', () => {
    const t = table();
    t.me = ada;
    t.lessons.push(lesson('m', 'Dr. Ada', 4, 540, 595, { manual: true }));
    const file = T.gather('new.pdf', [
      {
        teacher: 'Dr. Ada',
        institution: 'Example',
        periods: T.DEFAULT_PERIODS,
        lessons: [{ day: 1, start: 540, end: 595, subject: 'New', room: '', groups: [] }],
      },
    ]);
    let n = 0;
    const added = T.addImport(t, file, 'add', () => `n${++n}`, 1);
    expect(added.lessons.map((l) => l.id).sort()).toEqual(['d', 'm', 'n1']);
    expect(added.me).toEqual(ada);
    const fresh = T.addImport(t, file, 'replace', () => `f${++n}`, 1);
    expect(fresh.teachers).toEqual(['Dr. Ada']);
    expect(fresh.lessons).toHaveLength(1);
    expect(T.mergeTimetables(added, fresh).lessons).toHaveLength(4);
  });

  it('breaks class labels into parts', () => {
    expect(T.parseGroup('F-25 BS Computer Engineering - Section C (3rd Semester)')).toMatchObject({
      batch: 'F-25',
      program: 'BS Computer Engineering',
      section: 'C',
      semester: 3,
    });
    expect(T.shortGroup('F-25 BS Computer Engineering - Section C (3rd Semester)')).toBe('BS CE 3C');
    expect(T.parseSubject('CSC206 Software Engineering (3+0)')).toMatchObject({
      code: 'CSC206',
      title: 'Software Engineering',
      note: '3+0',
    });
  });
});
