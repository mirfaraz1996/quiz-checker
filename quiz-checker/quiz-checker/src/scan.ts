/** Turns photos of sheets into marked submissions. */
import { toGray } from './core/image';
import { readSheet, type ReadSheet } from './core/reader';
import type { Rect } from './core/grid';
import { cleanName, cleanRoll, findHeader, matchStudent, textInside, type OcrLine } from './core/names';
import { recognise } from './native';
import { newId, savePage } from './store';
import type { PageImage, Quiz, Section, Submission } from './types';

const WORK_SIDE = 2200;
const SAVE_SCALE = 0.7;

async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    throw new Error('One of the pictures could not be opened. Use a JPEG or PNG photo.');
  }
  return img;
}

const live: HTMLCanvasElement[] = [];

/** iOS limits total canvas memory, so give it back as soon as a page is finished. */
function releaseCanvases() {
  for (const c of live.splice(0)) c.width = c.height = 0;
}

function canvas(width: number, height: number) {
  const c = document.createElement('canvas');
  live.push(c);
  c.width = Math.max(1, Math.round(width));
  c.height = Math.max(1, Math.round(height));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = 'high';
  return { c, ctx };
}

const jpeg = (c: HTMLCanvasElement, quality: number) => c.toDataURL('image/jpeg', quality).split(',')[1];

interface Loaded {
  /** The page, rotated upright if a grid was found. */
  picture: HTMLCanvasElement;
  sheet: ReadSheet | null;
}

async function open(url: string, questions: number, options: number): Promise<Loaded> {
  const img = await loadImage(url);
  const scale = Math.min(1, WORK_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const original = canvas(img.naturalWidth * scale, img.naturalHeight * scale);
  const { width, height } = original.c;
  original.ctx.drawImage(img, 0, 0, width, height);
  const sheet = readSheet(toGray(original.ctx.getImageData(0, 0, width, height).data, width, height), questions, options);
  if (!sheet?.angle) return { picture: original.c, sheet };
  const turned = canvas(width, height);
  turned.ctx.translate(width / 2, height / 2);
  turned.ctx.rotate(-sheet.angle);
  turned.ctx.drawImage(original.c, -width / 2, -height / 2);
  return { picture: turned.c, sheet };
}

/** Reads the text in one region, enlarged so handwriting is easier to recognise. */
async function readRegion(picture: HTMLCanvasElement, r: Rect, words: string[]): Promise<string> {
  const w = r.w * picture.width, h = r.h * picture.height;
  const zoom = Math.max(1, Math.min(4, 160 / h));
  const crop = canvas(w * zoom + 40, h * zoom + 40);
  crop.ctx.drawImage(picture, r.x * picture.width, r.y * picture.height, w, h, 20, 20, w * zoom, h * zoom);
  const lines = (await recognise(jpeg(crop.c, 0.92), words)) ?? [];
  return [...lines].sort((a, b) => a.x - b.x).map((l) => l.text).join(' ');
}

async function identify(picture: HTMLCanvasElement, lines: OcrLine[], section: Section) {
  const header = findHeader(lines);
  if (!header) return { name: '', roll: '', strip: null };
  const words = section.roster.flatMap((s) => s.name.split(/\s+/)).filter(Boolean);
  let name = cleanName(await readRegion(picture, header.name, words));
  if (!name) name = cleanName(textInside(lines, header.name));
  let roll = '';
  if (header.roll) {
    roll = cleanRoll(await readRegion(picture, header.roll, []));
    if (!roll) roll = cleanRoll(textInside(lines, header.roll));
  }
  const known = matchStudent({ name, roll }, section.roster);
  return { name: known?.name ?? name, roll: known?.roll ?? roll, strip: header.strip };
}

async function store(picture: HTMLCanvasElement): Promise<PageImage> {
  const small = canvas(picture.width * SAVE_SCALE, picture.height * SAVE_SCALE);
  small.ctx.drawImage(picture, 0, 0, small.c.width, small.c.height);
  const page = { id: newId(), width: small.c.width, height: small.c.height };
  await savePage(page.id, jpeg(small.c, 0.75));
  return page;
}

const scaled = (r: Rect, sx: number, sy: number): Rect => ({
  x: Math.round(r.x * sx),
  y: Math.round(r.y * sy),
  w: Math.round(r.w * sx),
  h: Math.round(r.h * sy),
});

const pause = () => new Promise((r) => setTimeout(r, 30));

/**
 * A page with a name line or an answer grid starts a new student. Any other page
 * is the back of the previous sheet. If a page fails, the ones already read are kept.
 */
export async function readStudentSheets(
  urls: string[],
  quiz: Quiz,
  section: Section,
  progress: (message: string) => void,
): Promise<{ added: Submission[]; error: string }> {
  const out: Submission[] = [];
  let at = 0;
  try {
    for (let i = 0; i < urls.length; i++) {
      releaseCanvases();
      at = i + 1;
      progress(`Reading page ${i + 1} of ${urls.length}`);
      await pause();
      const { picture, sheet } = await open(urls[i], quiz.questions, quiz.options);
      const lines = await recognise(jpeg(picture, 0.85));
      const hasNameLine = !!lines && !!findHeader(lines);
      const previous = out[out.length - 1];
      // A short quiz could be confused with a small table on the back, so then
      // also require the printed "Name" label.
      const gridIsEnough = !!sheet && (!lines || !previous || quiz.questions >= 8);
      const front = hasNameLine || gridIsEnough;
      const page = await store(picture);
      if (!front && previous) {
        previous.pages.push(page);
        continue;
      }
      const who = lines ? await identify(picture, lines, section) : { name: '', roll: '', strip: null };
      const sx = page.width / picture.width, sy = page.height / picture.height;
      let header: Rect | undefined;
      if (who.strip) header = scaled(who.strip, page.width, page.height);
      else if (sheet) {
        const first = sheet.answers[0].box;
        const y = Math.max(0, first.y - first.h * 3.4);
        header = scaled({ x: first.x, y, w: picture.width * 0.82, h: first.y - y }, sx, sy);
        header.w = Math.min(header.w, page.width - header.x);
      }
      out.push({
        id: newId(),
        quizId: quiz.id,
        name: who.name,
        roll: who.roll,
        answers: Array.from({ length: quiz.questions }, (_, q) => {
          const a = sheet?.answers[q];
          return a ? { letter: a.letter, check: a.check, box: scaled(a.box, sx, sy) } : { letter: '', check: true };
        }),
        partB: null,
        pages: [page],
        header,
        reviewed: false,
        gridMissing: !sheet,
        createdAt: Date.now() + i,
      });
    }
  } catch (e) {
    const kept = out.length === 1 ? '1 sheet before it was saved' : `${out.length} sheets before it were saved`;
    return { added: out, error: `Stopped at page ${at}: ${(e as Error).message} The ${kept}.` };
  } finally {
    releaseCanvases();
  }
  return { added: out, error: '' };
}

/** Reads the teacher's filled-in sheet. Uses the first page that has a grid. */
export async function readKeySheet(urls: string[], quiz: Quiz) {
  try {
    for (const url of urls) {
      releaseCanvases();
      await pause();
      const { picture, sheet } = await open(url, quiz.questions, quiz.options);
      if (sheet) {
        const { width, height } = picture;
        return { picture: picture.toDataURL('image/jpeg', 0.8), width, height, answers: sheet.answers };
      }
    }
    return null;
  } finally {
    releaseCanvases();
  }
}
