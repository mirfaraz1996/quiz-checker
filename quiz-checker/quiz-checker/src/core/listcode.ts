// Reading the codes the computer extension shows for one class. No DOM, no storage.
// The extension (extension/codes.js) writes what is read here.
import { hash, plainId, type QrStudent } from './qr';
import type { SapList } from './sapimport';

/** A class list that came from the computer. */
export interface ScannedList extends SapList {
  /** How many students SAP lists, if the extension could tell. */
  expected: number | null;
}

export interface Progress {
  /** Which codes have been read, in order. */
  got: boolean[];
  /** The whole list, once every code has been read. */
  list?: ScannedList;
  /** Every code was read but together they are not a class list. */
  broken?: boolean;
}

const MOST_CODES = 150;
const MOST_STUDENTS = 1000;

const short = (value: unknown, length: number) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, length) : '';

/** The list in the codes' joined text, or null if it is not one. */
function readList(body: string): ScannedList | null {
  try {
    const v = JSON.parse(body);
    if (typeof v.k !== 'string' || typeof v.s !== 'string') return null;
    const title = short(v.t, 160);
    const key = v.k.slice(0, 300);
    const students: QrStudent[] = [];
    const seen = new Set<string>();
    for (const line of v.s.split('\n')) {
      const [no = '', reg = '', name = ''] = line.split('\t').map((cell: string) => short(cell, 120));
      const id = plainId(no);
      if (!/\d/.test(id) || no.length > 30 || reg.length > 30 || !name || seen.has(id)) continue;
      seen.add(id);
      students.push({ no, reg, name });
    }
    if (!title || !key.includes('|') || !students.length || students.length > MOST_STUDENTS) return null;
    const expected = Number.isInteger(v.e) && v.e >= 0 && v.e <= 100000 ? (v.e as number) : null;
    return { key, title, code: short(v.c, 40), students, expected };
  } catch {
    return null;
  }
}

/** Gathers the codes of one list, in whatever order the camera meets them. */
export class ListReader {
  private id = '';
  private pieces: (string | undefined)[] = [];

  /** Takes one code. Null if it is not one of the extension's. */
  add(text: string): Progress | null {
    const m = /^PUL1:([a-z0-9]{2,20}):(\d{1,3})\/(\d{1,3}):/.exec(text);
    if (!m) return null;
    const [head, id] = m;
    const part = Number(m[2]);
    const count = Number(m[3]);
    if (!(part >= 1 && part <= count && count <= MOST_CODES)) return null;
    // Another class, or the same one read again: start over with it.
    if (id !== this.id || count !== this.pieces.length) {
      this.id = id;
      this.pieces = new Array<string | undefined>(count).fill(undefined);
    }
    this.pieces[part - 1] = text.slice(head.length);
    const got = this.pieces.map((p) => p !== undefined);
    if (got.includes(false)) return { got };
    const body = this.pieces.join('');
    const list = hash(body) === id ? readList(body) : null;
    if (list) return { got, list };
    this.id = '';
    this.pieces = [];
    return { got, broken: true };
  }
}
