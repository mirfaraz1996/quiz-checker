// Reads one page of a teacher timetable (the layout aSc Timetables prints)
// from the text and ruled lines inside the PDF. Coordinates run left to right
// and bottom to top, in points.
import type { Period } from './timetable';

export interface TextBit {
  str: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  size: number;
}

export interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ReadLesson {
  day: number;
  start: number;
  end: number;
  lectures: number;
  subject: string;
  room: string;
  groups: string[];
}

export interface ReadPage {
  teacher: string;
  institution: string;
  periods: Period[];
  lessons: ReadLesson[];
  /** Lectures per week as printed on the page, if it prints them. */
  printed: number | null;
  /** Anything that does not add up; empty when the page checks out. */
  problems: string[];
}

const TIME_RANGE = /^(\d{1,2})[:.](\d{2})\s*([ap])?\.?(?:m\.?)?\s*(?:-|–|—|to)\s*(\d{1,2})[:.](\d{2})\s*([ap])?\.?(?:m\.?)?$/i;
const DAY = /^(mon|tue|wed|thu|fri|sat|sun)(?:day|s|sday|nesday|rs|rsday|r|urday)?\.?$/i;
const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const BREAK = /break|lunch|recess|prayer/i;

const cx = (b: TextBit) => (b.x0 + b.x1) / 2;
const cy = (b: TextBit) => (b.y0 + b.y1) / 2;
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

export function readTimes(text: string): { start: number; end: number } | null {
  const m = squash(text).match(TIME_RANGE);
  if (!m) return null;
  const [, h1, m1, s1, h2, m2, s2] = m;
  const at = (h: string, min: string, half?: string) => {
    let hour = Number(h);
    if (half) hour = (hour % 12) + (half.toLowerCase() === 'p' ? 12 : 0);
    else if (hour < 7) hour += 12; // "2:00" in a school day is the afternoon
    return hour * 60 + Number(min);
  };
  const end = at(h2, m2, s2);
  let start = at(h1, m1, s1 ?? s2);
  if (start >= end && !s1) start -= 720; // "11:10 - 12:05 PM"
  return start >= 0 && start < end ? { start, end } : null;
}

/** Bits that share a baseline and a size, joined into lines of text. */
function textLines(bits: TextBit[]): TextBit[] {
  const sorted = bits.slice().sort((a, b) => b.y0 - a.y0 || a.x0 - b.x0);
  const rows: TextBit[][] = [];
  for (const b of sorted) {
    const row = rows.find((r) => Math.abs(r[0].y0 - b.y0) < b.size * 0.4 && Math.abs(r[0].size - b.size) < 0.3);
    if (row) row.push(b);
    else rows.push([b]);
  }
  // A wide gap on one baseline means two separate pieces of text.
  const pieces = rows.flatMap((row) => {
    row.sort((a, b) => a.x0 - b.x0);
    const parts: TextBit[][] = [];
    for (const b of row) {
      const part = parts[parts.length - 1];
      if (part && b.x0 - part[part.length - 1].x1 < b.size * 0.7) part.push(b);
      else parts.push([b]);
    }
    return parts;
  });
  return pieces.map((row) => {
    let str = '';
    row.forEach((b, i) => {
      if (i && b.x0 - row[i - 1].x1 > b.size * 0.15) str += ' ';
      str += b.str;
    });
    return {
      str: squash(str),
      x0: row[0].x0,
      x1: Math.max(...row.map((b) => b.x1)),
      y0: Math.min(...row.map((b) => b.y0)),
      y1: Math.max(...row.map((b) => b.y1)),
      size: row[0].size,
    };
  });
}

/** Lines of the same size stacked tightly are one wrapped piece of text. */
function blocks(lines: TextBit[]): TextBit[] {
  const out: TextBit[] = [];
  for (const l of lines.slice().sort((a, b) => b.y0 - a.y0)) {
    // Wrapped lines share an edge or a centre; room, subject and class do not.
    const above = out.find(
      (b) =>
        Math.abs(b.size - l.size) < 0.3 &&
        b.y0 - l.y1 < l.size * 0.9 &&
        b.y0 > l.y0 &&
        l.x0 < b.x1 + 1 &&
        b.x0 < l.x1 + 1 &&
        (Math.abs(b.x0 - l.x0) < 2.5 || Math.abs(b.x1 - l.x1) < 2.5 || Math.abs(cx(b) - cx(l)) < 2.5),
    );
    if (above) {
      above.str = squash(`${above.str} ${l.str}`);
      above.x0 = Math.min(above.x0, l.x0);
      above.x1 = Math.max(above.x1, l.x1);
      above.y0 = l.y0;
    } else out.push({ ...l });
  }
  return out;
}

export function splitGroups(text: string): string[] {
  return squash(text)
    .replace(/\)\s*[/,]/g, ')\n')
    .replace(/(?:\/|\))\s*(?=[A-Z]{1,2}-\d{2}\b)/g, (m) => (m.startsWith(')') ? ')\n' : '\n'))
    .split('\n')
    .map((g) => squash(g.replace(/\/+\s*$/, '')))
    .filter(Boolean);
}

export function tidyName(name: string): string {
  return squash(name.replace(/\b(Dr|Mr|Mrs|Ms|Prof|Engr)\.(?=\S)/gi, '$1. '));
}

/** Sorted positions with near-duplicates removed. */
function positions(values: number[]): number[] {
  const out: number[] = [];
  for (const v of values.slice().sort((a, b) => a - b)) if (!out.length || v - out[out.length - 1] > 1.5) out.push(v);
  return out;
}

/** Subject names compared without punctuation: the totals table prints "&" as "_". */
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export function readPage(input: TextBit[], lines: Line[]): ReadPage | { error: string } {
  const bits = input.filter((b) => b.str.trim());
  if (!bits.length) return { error: 'There is no text on this page. A scanned or photographed timetable cannot be read.' };

  const vertical = lines.filter((l) => Math.abs(l.x1 - l.x2) < 0.6);
  const level = lines.filter((l) => Math.abs(l.y1 - l.y2) < 0.6);
  const crossingY = (y: number) =>
    positions(vertical.filter((l) => Math.min(l.y1, l.y2) - 0.5 <= y && Math.max(l.y1, l.y2) + 0.5 >= y).map((l) => l.x1));
  const crossingX = (x: number) =>
    positions(level.filter((l) => Math.min(l.x1, l.x2) - 0.5 <= x && Math.max(l.x1, l.x2) + 0.5 >= x).map((l) => l.y1));
  const around = (list: number[], v: number): [number, number] | null => {
    const above = list.findIndex((p) => p > v);
    return above > 0 ? [list[above - 1], list[above]] : null;
  };

  // Period columns, found from the time printed under each heading.
  // A heading is usually one piece of text; some files split it into several.
  const timed = (list: TextBit[]) => list.map((b) => ({ bit: b, time: readTimes(b.str) })).filter((h) => h.time);
  let heads = timed(bits);
  if (heads.length < 2) heads = timed(textLines(bits));
  const columns = heads
    .flatMap(({ bit, time }) => {
      const sides = around(crossingY(cy(bit)), cx(bit));
      return sides ? [{ x0: sides[0], x1: sides[1], bit, ...time! }] : [];
    })
    .sort((a, b) => a.x0 - b.x0);
  if (columns.length < 2) return { error: 'No lecture times were found on this page.' };

  const gridLeft = columns[0].x0;
  const gridRight = columns[columns.length - 1].x1;
  const headTop = Math.max(...columns.map((c) => c.bit.y1));

  const periods: Period[] = columns.map((c) => {
    const label = bits
      .filter((b) => b.y0 >= c.bit.y1 - 1 && b.y0 < c.bit.y1 + 40 && cx(b) > c.x0 && cx(b) < c.x1)
      .sort((a, b) => a.y0 - b.y0)[0];
    const text = label ? squash(label.str) : '';
    return { start: c.start, end: c.end, label: text, ...(BREAK.test(text) ? { break: true } : {}) };
  });
  let count = 0;
  for (const p of periods) if (!p.break) p.label = p.label || `Lecture ${++count}`;

  // Day rows, found from the names down the left side.
  const rows = bits
    .filter((b) => DAY.test(b.str.trim()) && cx(b) < gridLeft)
    .flatMap((b) => {
      const sides = around(crossingX(cx(b)), cy(b));
      const day = DAY_KEYS.indexOf(b.str.trim().slice(0, 3).toLowerCase());
      return sides ? [{ day, y0: sides[0], y1: sides[1] }] : [];
    });
  if (!rows.length) return { error: 'No day names were found beside the grid.' };

  const lessons: ReadLesson[] = [];
  const problems: string[] = [];

  for (const row of rows) {
    const walls = crossingY((row.y0 + row.y1) / 2).filter((x) => x >= gridLeft - 1 && x <= gridRight + 1);
    for (let i = 0; i + 1 < walls.length; i++) {
      const left = walls[i];
      const right = walls[i + 1];
      const covered = columns.filter((c, n) => {
        const middle = (c.x0 + c.x1) / 2;
        return middle > left && middle < right && !periods[n].break;
      });
      if (!covered.length) continue;
      const inside = bits.filter((b) => cx(b) > left && cx(b) < right && cy(b) > row.y0 && cy(b) < row.y1);
      if (!inside.length) continue;

      const height = row.y1 - row.y0;
      let room = '';
      let group = '';
      const subject: string[] = [];
      for (const block of blocks(textLines(inside))) {
        if (BREAK.test(block.str) && block.str.length < 8) continue;
        // The class sits in the bottom left corner and the room in the top right.
        const margin = Math.max(6, (right - left) * 0.07, block.size * 1.8);
        if (block.x0 - left < margin && block.y0 - row.y0 < height * 0.22) group = squash(`${group} ${block.str}`);
        else if (right - block.x1 < margin && row.y1 - block.y1 < height * 0.2) room = squash(`${room} ${block.str}`);
        else subject.push(block.str);
      }
      if (!subject.length) {
        if (group || room) problems.push('A box has a room or class but no subject.');
        continue;
      }
      lessons.push({
        day: row.day,
        start: covered[0].start,
        end: covered[covered.length - 1].end,
        lectures: covered.length,
        subject: squash(subject.join(' ')),
        room,
        groups: splitGroups(group),
      });
    }
  }

  // The name at the top of the page.
  const above = textLines(bits.filter((b) => b.y0 > headTop + 12 && cx(b) < gridRight)).sort(
    (a, b) => b.size - a.size || b.y0 - a.y0,
  );
  const teacher = above.length ? tidyName(above[0].str.replace(/^\s*(?:time\s*table|teacher)(?:\s+for)?\s*[:\-–]?\s*/i, '')) : '';
  if (!teacher) return { error: 'No teacher name was found at the top of this page.' };
  const institution = above.length > 1 ? above[1].str : '';

  // The "Subjects / Count" table beside the grid, used to check the reading.
  let printed: number | null = null;
  const counts = bits.filter((b) => b.x0 > gridRight + 1 && b.y0 < headTop + 60 && /^\d{1,3}$/.test(b.str.trim()));
  if (counts.length) {
    const found: Record<string, number> = {};
    for (const l of lessons) found[key(l.subject)] = (found[key(l.subject)] ?? 0) + l.lectures;
    for (const c of counts) {
      // The name may share a line with its number once pieces are joined.
      const label = bits
        .filter((b) => b !== c && b.x0 > gridRight + 1 && b.x1 <= c.x0 + 1 && Math.abs(b.y0 - c.y0) < c.size * 0.6)
        .sort((a, b) => a.x0 - b.x0)
        .map((b) => b.str)
        .join(' ');
      const n = Number(c.str);
      if (/lessons|lectures|total|periods/i.test(label)) printed = n;
      else if (label) {
        const got = found[key(label)];
        // Only report subjects we can match by name; the weekly total covers the rest.
        if (got !== undefined && got !== n) problems.push(`${squash(label)}: the page says ${n}, ${got} read.`);
      }
    }
  }
  const total = lessons.reduce((n, l) => n + l.lectures, 0);
  if (printed !== null && printed !== total) problems.push(`The page says ${printed} lectures a week, ${total} read.`);

  return { teacher, institution, periods, lessons, printed, problems };
}
