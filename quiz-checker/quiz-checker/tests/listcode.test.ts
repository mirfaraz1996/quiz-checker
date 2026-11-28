// A class list on its way from the computer: the extension writes the codes,
// they are read off real pictures of them, and the app puts the list together.
import jsQR from 'jsqr';
import qrcode from 'qrcode-generator';
import { describe, expect, it } from 'vitest';
// @ts-expect-error: plain JavaScript, loaded by the extension as it is
import { asText, codeTexts, keyOf, merge, missing } from '../extension/codes.js';
import { ListReader } from '../src/core/listcode';
import { parseRoster } from '../src/core/qr';

const reading = (count: number, from = 1, expected: number | null = count, more: object = {}) => ({
  event: 'Software Engineering SEC A',
  code: 'XYZ100',
  expected,
  students: Array.from({ length: count }, (_, i) => ({
    no: String(90000000 + from + i),
    reg: i % 3 ? '' : `023-23-${String(from + i).padStart(4, '0')}`,
    name: `Sample Student ${from + i}`,
  })),
  ...more,
});

/** Draws a code as the extension does, then reads the picture as the phone does. */
function through(text: string): string {
  const code = qrcode(0, 'M');
  code.addData(text, 'Byte');
  code.make();
  const n = code.getModuleCount();
  const size = 4;
  const side = (n + 6) * size;
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      if (code.isDark(y, x))
        for (let j = 0; j < size; j++)
          for (let i = 0; i < size; i++) {
            const at = (((y + 3) * size + j) * side + (x + 3) * size + i) * 4;
            pixels[at] = pixels[at + 1] = pixels[at + 2] = 0;
          }
  return jsQR(pixels, side, side)?.data ?? '';
}

function readAll(texts: string[], reader = new ListReader()) {
  let last = null;
  for (const text of texts) last = reader.add(text);
  return last;
}

describe('the codes for a class', () => {
  it('carry a whole class through pictures of the codes, in any order', () => {
    const list = merge(undefined, reading(62));
    const texts: string[] = codeTexts(list);
    expect(texts.length).toBeGreaterThan(5);
    // Small enough to read off a screen.
    // No bigger than the code the extension's window is sized for.
    for (const text of texts) {
      const code = qrcode(0, 'M');
      code.addData(text, 'Byte');
      code.make();
      expect(code.getModuleCount()).toBeLessThanOrEqual(65);
    }

    const reader = new ListReader();
    const shuffled = [...texts.slice(3), ...texts.slice(0, 3)];
    let progress = null;
    for (const [i, text] of shuffled.entries()) {
      progress = reader.add(through(text));
      // The camera sees the same code many times.
      progress = reader.add(through(text));
      expect(progress!.got.filter(Boolean)).toHaveLength(i + 1);
    }
    expect(progress!.list).toEqual({
      key: 'XYZ100|Software Engineering SEC A',
      title: 'Software Engineering SEC A',
      code: 'XYZ100',
      expected: 62,
      students: reading(62).students,
    });
  });

  it('keep names in any alphabet', () => {
    const odd = reading(3);
    odd.students[0].name = 'Zoë Müller-Šimek';
    odd.students[1].name = 'محمد مثال';
    odd.students[2].name = 'Quote " \\ Tab\tName';
    const texts: string[] = codeTexts(merge(undefined, odd));
    expect(texts.join('')).toMatch(/^[\x20-\x7e]+$/);
    const names = readAll(texts.map(through))!.list!.students.map((s) => s.name);
    expect(names).toEqual(['Zoë Müller-Šimek', 'محمد مثال', 'Quote " \\ Tab Name']);
  });

  it('start over when the codes change halfway', () => {
    const first: string[] = codeTexts(merge(undefined, reading(40)));
    const second: string[] = codeTexts(merge(undefined, reading(40, 100)));
    const reader = new ListReader();
    reader.add(first[0]);
    reader.add(first[1]);
    expect(reader.add(second[2])!.got.filter(Boolean)).toHaveLength(1);
    expect(readAll(second, reader)!.list!.students[0].no).toBe('90000100');
  });

  it('are told apart from other codes', () => {
    const reader = new ListReader();
    for (const text of ['', 'QCA1:{}', 'PUP1:{}', 'https://example.edu/s#x', 'PUL1:abc:0/2:x', 'PUL1:abc:3/2:x', 'PUL1:abc:1/999:x', 'PUL1:abc:1/151:x'])
      expect(reader.add(text)).toBeNull();
  });

  it('are refused when the pieces do not make the list they name', () => {
    const texts: string[] = codeTexts(merge(undefined, reading(30)));
    texts[1] = texts[1].replace('Sample', 'Simple');
    expect(readAll(texts)).toMatchObject({ broken: true });
    // The reader is ready for another go.
    expect(readAll(codeTexts(merge(undefined, reading(2))), new ListReader())!.list).toBeTruthy();
  });

  it('drop what is not a student', () => {
    const list = merge(undefined, reading(2));
    list.students.push(['', '', 'No number'], ['90000009', '', ''], list.students[0], ['x', '', 'Letters only']);
    expect(readAll(codeTexts(list))!.list!.students).toHaveLength(2);
    expect(readAll(codeTexts({ ...list, students: [] }))).toMatchObject({ broken: true });
    expect(readAll(codeTexts({ ...list, title: ' ' }))).toMatchObject({ broken: true });
  });

  it('name a class the page did not name', () => {
    const found = reading(2, 1, null, { event: '', code: '' });
    expect(keyOf(found)).toBe('|');
    const list = { ...merge(undefined, found), title: 'Evening group', renamed: true };
    expect(readAll(codeTexts(list))!.list).toMatchObject({ key: '|Evening group', title: 'Evening group', expected: null });
  });
});

describe('collecting a long class', () => {
  it('adds each part of the table to the parts before it', () => {
    let list = merge(undefined, reading(60, 1, 130));
    expect(missing(list)).toBe(70);
    list = merge(list, reading(60, 50, 130));
    expect(list.students).toHaveLength(109);
    list = merge(list, reading(30, 101, 130));
    expect(list.students).toHaveLength(130);
    expect(missing(list)).toBe(0);
    expect(list.students.map((s: string[]) => s[0])).toEqual(reading(130).students.map((s) => s.no));
  });

  it('starts afresh when the whole table is on screen, so leavers drop out', () => {
    const list = merge(merge(undefined, reading(5)), reading(4, 2));
    expect(list.students).toHaveLength(4);
  });

  it('keeps a name the teacher typed', () => {
    const list = merge({ ...merge(undefined, reading(3)), title: 'My section', renamed: true }, reading(3));
    expect(list.title).toBe('My section');
  });

  it('does not mix two tables that have no class named', () => {
    const unnamed = (from: number) => reading(5, from, null, { event: '', code: '' });
    expect(merge(merge(undefined, unnamed(1)), unnamed(4)).students).toHaveLength(8);
    expect(merge(merge(undefined, unnamed(1)), unnamed(100)).students).toHaveLength(5);
  });

  it('copies as lines the class page can take', () => {
    const { students, skipped } = parseRoster(asText(merge(undefined, reading(4))));
    expect(skipped).toEqual([]);
    expect(students).toEqual(reading(4).students);
  });
});
