// The made-up sheet of the reader tests, as a student might photograph it:
// small in the frame, at an angle, on a darker desk, a little blurred.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { findPhotoGrid, homography, type Quad } from '../src/core/flatten';
import type { Gray } from '../src/core/image';
import { readPhoto } from '../src/core/photoread';
import { readSheet } from '../src/core/reader';
import { pgm } from './pgm';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const image = (name: string) => pgm(gunzipSync(fixture(name)));
const want: string[] = JSON.parse(fixture('sheet.json').toString());

/** The sheet seen with its corners (clockwise from its top left) at `corners` of the frame. */
function photograph(sheet: Gray, corners: Quad, width = 1500, height = 2000): Gray {
  const { width: w, height: h } = sheet;
  const back = homography(corners, [[0, 0], [w - 1, 0], [w - 1, h - 1], [0, h - 1]]);
  const sharp = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Four samples a pixel, as a lens averages what falls on each one.
      let sum = 0;
      for (const [dx, dy] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) {
        const px = x + dx, py = y + dy;
        const d = back[6] * px + back[7] * py + 1;
        const sx = (back[0] * px + back[1] * py + back[2]) / d;
        const sy = (back[3] * px + back[4] * py + back[5]) / d;
        sum += sx < 0 || sy < 0 || sx > w - 1 || sy > h - 1 ? 90 : sheet.data[Math.round(sy) * w + Math.round(sx)];
      }
      sharp[y * width + x] = sum / 4;
    }
  }
  const data = sharp.slice();
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      let sum = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) sum += sharp[(y + j) * width + x + i];
      data[y * width + x] = sum / 9;
    }
  }
  return { data, width, height };
}

const angled: Quad = [[210, 260], [1290, 120], [1420, 1830], [90, 1700]];

describe('a photographed sheet', { timeout: 60_000 }, () => {
  test('is read when held at an angle, which the scan reader cannot manage', () => {
    const photo = photograph(image('sheet.pgm.gz'), angled);
    expect(readSheet(photo, 15, 4)).toBeNull();
    const sheet = readPhoto(photo, 15, 4)!;
    expect(sheet).not.toBeNull();
    sheet.answers.forEach((a, i) => {
      // A letter may be unsure in a photo, but never wrong without saying so.
      if (a.letter !== want[i]) expect(a.check, `box ${i + 1}`).toBe(true);
    });
    expect(sheet.answers.filter((a, i) => a.letter === want[i]).length).toBeGreaterThanOrEqual(13);
    for (const { box } of sheet.answers) {
      expect(box.x + box.w).toBeLessThanOrEqual(sheet.page.width);
      expect(box.y + box.h).toBeLessThanOrEqual(sheet.page.height);
    }
  });

  test('is read when the phone was held sideways', () => {
    const turned: Quad = [[1420, 480], [1390, 1500], [60, 1550], [90, 430]];
    const sheet = readPhoto(photograph(image('sheet.pgm.gz'), turned), 15, 4)!;
    expect(sheet).not.toBeNull();
    expect(sheet.answers.filter((a, i) => a.letter === want[i]).length).toBeGreaterThanOrEqual(13);
  });

  test('is read like any scan when it is flat', () => {
    const sheet = readPhoto(image('sheet.pgm.gz'), 15, 4)!;
    expect(sheet.answers.map((a) => a.letter)).toEqual(want);
  });

  test('is turned down when it shows no answer table', () => {
    expect(findPhotoGrid(photograph(image('back-page.pgm.gz'), angled), 15)).toBeNull();
    expect(findPhotoGrid({ data: new Uint8Array(900 * 1200).fill(200), width: 900, height: 1200 }, 15)).toBeNull();
  });
});
