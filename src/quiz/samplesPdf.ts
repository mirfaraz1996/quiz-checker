import { db, pageUrl } from '../store';
import { shareBytes } from '../share';
import { photoPdf, type PdfPage } from '../core/photoPdf';
import { KIND_NAMES, samplesOf } from '../core/samples';
import { totalMax } from '../core/grade';
import { provisional } from '../core/stats';
import { niceDate } from '../ui/theme';
import { keptPages } from './actions';
import type { Quiz } from '../types';

const mark = (n: number) => String(Math.round(n * 100) / 100);

/** The best, average and worst sheets of a quiz as one PDF, with the quiz and class on every page. */
export async function samplesPdf(quiz: Quiz): Promise<string> {
  const section = db.sections.find((s) => s.id === quiz.sectionId);
  const className = quiz.online?.className || section?.name || '';
  const pages: PdfPage[] = [];
  for (const { kind, sub } of samplesOf(db, quiz)) {
    const images = sub.web ? await keptPages(sub) : sub.pages;
    const score = provisional(quiz, sub);
    for (let i = 0; i < images.length; i++) {
      const url = await pageUrl(images[i].id);
      if (!url) continue;
      const blob = await (await fetch(url)).blob();
      const size = images[i].width ? images[i] : await measure(url);
      pages.push({
        title: `${KIND_NAMES[kind]} sheet: ${sub.name || 'No name'}`,
        detail:
          `${quiz.title}, ${className}, ${niceDate(quiz.date)}. ` +
          `${score ? `${mark(score.value)} of ${mark(score.partial ? score.max : totalMax(quiz))}. ` : ''}` +
          `Page ${i + 1} of ${images.length}.`,
        jpeg: new Uint8Array(await blob.arrayBuffer()),
        width: size.width,
        height: size.height,
      });
    }
  }
  if (!pages.length) throw new Error('There are no pictures of the best, average and worst sheets to put in a PDF.');
  return shareBytes(`${quiz.title} ${className} samples.pdf`, photoPdf(pages), 'application/pdf');
}

async function measure(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return { width: image.naturalWidth, height: image.naturalHeight };
}
