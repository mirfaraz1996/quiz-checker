/** Finds the Name / Roll No fields in OCR output and matches them to the class list. */
import type { Student } from '../types';
import type { Rect } from './grid';

export interface OcrWord extends Rect {
  text: string;
}

export interface OcrLine extends Rect {
  text: string;
  words: OcrWord[];
}

/** Regions are fractions of the page (0..1), origin top left. */
export interface HeaderFields {
  name: Rect;
  roll: Rect | null;
  /** The whole name line, for showing to the teacher. */
  strip: Rect;
}

const NAME = /^(student)?name(?![a-z])[:.;_\-]*/i;
const ROLL = /^(roll|reg)(?=$|[^a-z]|no(?![a-z])|number)[:.;_\-]*(no|number|#)?[:.;_\-]*/i;
const NUMBER = /^(no|number|#|num)[:.;_\-]*/i;
const SECTION = /^(section|sec)(?![a-z])[:.;_\-]*/i;

const clamp = (r: Rect): Rect => {
  const x = Math.max(0, r.x), y = Math.max(0, r.y);
  return { x, y, w: Math.max(0.01, Math.min(1, r.x + r.w) - x), h: Math.max(0.005, Math.min(1, r.y + r.h) - y) };
};

const mid = (r: Rect) => r.y + r.h / 2;

export function findHeader(lines: OcrLine[]): HeaderFields | null {
  const words = lines.flatMap((l) => l.words);
  const rowOf = (l: OcrWord) =>
    words.filter((w) => Math.abs(mid(w) - mid(l)) < l.h * 1.1 && w.x > l.x + l.w * 0.5);
  // A real name field is written "Name:" or shares its line with Roll / Section.
  // This skips question text such as "B1 Name it" on the back page.
  const label = words
    .filter((w) => NAME.test(w.text) && w.y < 0.5)
    .filter((w) => w.text.includes(':') || rowOf(w).some((o) => ROLL.test(o.text) || SECTION.test(o.text)))
    .sort((a, b) => a.y - b.y || a.x - b.x)[0];
  if (!label) return null;
  const lh = label.h;
  const sameRow = rowOf(label);
  const first = (re: RegExp) => sameRow.filter((w) => re.test(w.text)).sort((a, b) => a.x - b.x)[0];
  const roll = first(ROLL);
  const section = first(SECTION);

  // If OCR glued handwriting onto the label ("Name:Ali"), start inside that word.
  const extra = label.text.replace(NAME, '').length / label.text.length;
  const nameStart = label.x + label.w * (1 - extra);
  const top = mid(label) - lh * 1.9, height = lh * 2.75;
  const nameEnd = roll ? roll.x : section ? section.x : nameStart + 0.45;
  const name = clamp({ x: nameStart, y: top, w: nameEnd - nameStart - 0.004, h: height });

  let rollBox: Rect | null = null;
  if (roll) {
    const no = sameRow.find((w) => NUMBER.test(w.text) && w.x > roll.x && w.x - (roll.x + roll.w) < lh * 3);
    const anchor = no ?? roll;
    const left = anchor.text.replace(no ? NUMBER : ROLL, '').length / anchor.text.length;
    const start = anchor.x + anchor.w * (1 - left);
    const end = section && section.x > start ? section.x : start + 0.22;
    rollBox = clamp({ x: start, y: top, w: end - start - 0.004, h: height });
  }
  const left = label.x - 0.01;
  const right = Math.max(name.x + name.w, rollBox ? rollBox.x + rollBox.w : 0, section ? section.x + 0.2 : 0);
  // A little taller than the OCR regions so large handwriting is fully visible.
  const strip = clamp({ x: left, y: top - lh * 0.3, w: right - left, h: height + lh * 0.7 });
  return { name, roll: rollBox, strip };
}

/** Text of the words whose centre lies inside a region. */
export function textInside(lines: OcrLine[], r: Rect): string {
  return lines
    .flatMap((l) => l.words)
    .filter((w) => {
      const cx = w.x + w.w / 2, cy = mid(w);
      return cx > r.x && cx < r.x + r.w && cy > r.y + r.h * 0.12 && cy < r.y + r.h * 0.92;
    })
    .sort((a, b) => a.x - b.x)
    .map((w) => w.text)
    .join(' ');
}

const strip = (s: string) =>
  s.replace(/[_|—–]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[:;.,\-\s]+|[:;,\-\s]+$/g, '');

export function cleanName(raw: string): string {
  return strip(
    strip(raw)
      .replace(/^(student\s*)?name\b[\s:.;\-]*/i, '')
      .replace(/\broll\b.*$/i, '')
      .replace(/[^\p{L}\s.'\-]/gu, ' '),
  );
}

export function cleanRoll(raw: string): string {
  const s = strip(
    strip(raw)
      .replace(/^(roll|reg)?\s*(no|number|#)\b[\s:.;\-]*/i, '')
      .replace(/^roll\b[\s:.;\-]*/i, '')
      .replace(/\bsec(tion)?\b.*$/i, ''),
  );
  const out = s.replace(/\s*([\-/])\s*/g, '$1').replace(/[^A-Za-z0-9\-/ ]/g, '').trim().toUpperCase();
  // A roll number always has a digit; anything else is leftover printed text.
  return /\d/.test(out) ? out.replace(/ /g, '') : '';
}

export const normalise = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Digits and the letters they are most often mistaken for count as equal. */
const foldRoll = (s: string) => normalise(s).replace(/o/g, '0').replace(/[il]/g, '1').replace(/s/g, '5').replace(/z/g, '2');

export function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

const similarity = (a: string, b: string) =>
  a && b ? 1 - editDistance(a, b) / Math.max(a.length, b.length) : 0;

/** Compares names allowing for swapped order or a missing middle / last name. */
function nameScore(read: string, real: string): number {
  const whole = similarity(normalise(read), normalise(real));
  const parts = read.split(/\s+/).map(normalise).filter((p) => p.length > 1);
  const realParts = real.split(/\s+/).map(normalise).filter(Boolean);
  if (!parts.length || !realParts.length) return whole;
  const byWord =
    parts.reduce((sum, p) => sum + Math.max(...realParts.map((r) => similarity(p, r))), 0) / parts.length;
  // Matching only some of the words is weaker evidence than matching all of them.
  const coverage = Math.min(1, parts.length / realParts.length);
  return Math.max(whole, byWord * (0.75 + 0.25 * coverage));
}

/**
 * The class-list entry this sheet most likely belongs to, or null if unsure.
 * A wrong match gives someone else's marks away, so ties are left for the teacher.
 */
export function matchStudent(read: Student, roster: Student[]): Student | null {
  const roll = foldRoll(read.roll);
  const scored = roster.map((s) => {
    const name = read.name ? nameScore(read.name, s.name) : 0;
    const real = foldRoll(s.roll);
    const exact = roll !== '' && real === roll;
    const close = roll.length >= 3 && real !== '' && editDistance(roll, real) === 1;
    return { s, name, exact, score: name + (exact ? 1 : close ? 0.35 : 0) };
  });
  scored.sort((a, b) => b.score - a.score);
  const [best, next] = scored;
  if (!best) return null;
  const margin = best.score - (next?.score ?? 0);
  // Roll matches exactly and the name does not clearly point at somebody else.
  if (best.exact && margin > 0.2) return best.s;
  if (!best.exact && best.name >= 0.65 && margin >= 0.12 && !scored.some((c) => c.exact)) return best.s;
  return null;
}

/** One student per line: "22F-1234, Ali Khan", tab separated, or just a name. */
export function parseRoster(text: string): Student[] {
  const out: Student[] = [];
  for (const line of text.split(/\r?\n/)) {
    let parts = line.split(/[,;\t]/).map((p) => p.trim()).filter(Boolean);
    if (parts.length === 1) {
      const m = parts[0].match(/^(\S*\d\S*)\s+(.+)$/) ?? null;
      const end = parts[0].match(/^(.+?)\s+(\S*\d\S*)$/) ?? null;
      if (m) parts = [m[1], m[2]];
      else if (end) parts = [end[1], end[2]];
    }
    if (!parts.length || /^(roll|name|s\.?\s*no|sr)\b/i.test(parts[0])) continue;
    // "1, 22F-1234, Ali Khan": ignore a leading serial number.
    if (parts.length > 2 && /^\d{1,3}\.?$/.test(parts[0])) parts = parts.slice(1);
    const rollAt = parts.findIndex((p) => /\d/.test(p));
    const roll = rollAt >= 0 ? parts[rollAt] : '';
    const name = parts.filter((_, i) => i !== rollAt).join(' ');
    if (name || roll) out.push({ roll, name });
  }
  return out;
}
