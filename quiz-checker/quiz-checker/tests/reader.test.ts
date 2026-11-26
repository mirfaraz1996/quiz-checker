import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { predict } from '../src/core/model';
import { readSheet } from '../src/core/reader';
import { pgm } from './pgm';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const image = (name: string) => pgm(gunzipSync(fixture(name)));

describe('letter model', () => {
  test('gives the same output as the trained Keras model', () => {
    const cases: { x: number[]; p: number[] }[] = JSON.parse(fixture('reference.json').toString());
    expect(cases.length).toBeGreaterThan(5);
    for (const c of cases) predict(Float32Array.from(c.x)).forEach((v, i) => expect(v).toBeCloseTo(c.p[i], 3));
  });
});

// The fixtures are a made-up sheet with computer-drawn "handwriting", tilted, blurred and shaded.
describe('sheet reading', () => {
  test('reads all 15 boxes of a tilted sheet', () => {
    const want: string[] = JSON.parse(fixture('sheet.json').toString());
    const sheet = readSheet(image('sheet.pgm.gz'), 15, 4)!;
    expect(sheet).not.toBeNull();
    expect(sheet.answers.map((a) => a.letter)).toEqual(want);
  });

  test('does not mistake the tables on the back page for the answer grid', () => {
    expect(readSheet(image('back-page.pgm.gz'), 15, 4)).toBeNull();
  });

  test('copes with a picture that has no table', () => {
    expect(readSheet({ data: new Uint8Array(600 * 800).fill(240), width: 600, height: 800 }, 15, 4)).toBeNull();
  });
});
