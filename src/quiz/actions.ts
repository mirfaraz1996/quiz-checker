// Keeping a quiz in step with the class page: sending it, fetching the results,
// sending sheets scanned here, and the three sheets that are kept.
import { fitIn, keptNos, outOfDate, setupFor, signed, targetOf, type PageQuiz } from '../core/online';
import { ApiError } from '../qr/api';
import { page } from '../qr/actions';
import { db, deletePages, heldPage, holdPage, newId, pageData, pageUrl, savePage, update } from '../store';
import type { PageImage, Quiz, Submission } from '../types';

/** The class page takes photos up to this size, as base64 text. */
const MOST_PHOTO = 900_000;

const quizOf = (id: string) => db.quizzes.find((q) => q.id === id);

function server() {
  const found = page();
  if (!found) throw new ApiError('Connect this phone to your class page first.', 'unlinked');
  return found;
}

/** An older class page knows nothing of quizzes. */
function explain(e: unknown): never {
  const error = e as ApiError;
  if (error.status === 404 && !error.reason)
    throw new ApiError('Your class page needs the 4.5 update before it can take quizzes.', 'old', 404);
  throw error;
}

/** Counts the changes made from here, so that an older answer cannot undo a newer one. */
const changes = new Map<string, number>();
const changesOf = (quizId: string) => changes.get(quizId) ?? 0;
const changed = (quizId: string) => changes.set(quizId, changesOf(quizId) + 1);

async function apply(quizId: string, detail: PageQuiz) {
  let unwanted: PageImage[] = [];
  await update((d) => (unwanted = fitIn(d, quizId, detail, Date.now())));
  await deletePages([{ pages: unwanted } as Submission]);
}

/** Puts the quiz and its key on the class page, for one of its classes. */
export async function sendQuiz(quizId: string, classId: string, className: string, pages: number) {
  const quiz = quizOf(quizId)!;
  const detail = await server().saveQuiz(quizId, setupFor(quiz, classId, pages)).catch(explain);
  changed(quizId);
  await update((d) => {
    const q = d.quizzes.find((x) => x.id === quizId)!;
    q.online = {
      students: [],
      open: false,
      finalized: false,
      released: false,
      picks: null,
      deletes: null,
      fetched: 0,
      ...q.online,
      class: classId,
      className,
      pages,
      sent: signed(q, classId, pages),
    };
    delete q.online.gone;
    const section = d.sections.find((s) => s.id === q.sectionId);
    if (section) section.pageClass = classId;
  });
  await apply(quizId, detail);
}

const refreshing = new Map<string, Promise<void>>();

/** Fetches the results, after sending any change made to the quiz on this phone. */
export function refresh(quizId: string): Promise<void> {
  const running = refreshing.get(quizId);
  if (running) return running;
  const job = (async () => {
    const page = server();
    const before = changesOf(quizId);
    let detail: PageQuiz;
    try {
      // Looked at first: sending would bring back a quiz deleted on the computer.
      detail = await page.quiz(quizId);
    } catch (e) {
      if ((e as ApiError).reason === 'noquiz') {
        await update((d) => {
          const online = d.quizzes.find((q) => q.id === quizId)?.online;
          if (online) Object.assign(online, { gone: true, open: false });
        });
        return;
      }
      return explain(e);
    }
    const quiz = quizOf(quizId);
    if (!quiz?.online) return;
    if (outOfDate(quiz)) {
      const { class: classId, pages } = quiz.online;
      const sent = signed(quiz, classId, pages);
      detail = await page.saveQuiz(quizId, setupFor(quiz, classId, pages));
      await update((d) => {
        const online = d.quizzes.find((q) => q.id === quizId)?.online;
        if (online) online.sent = sent;
      });
    }
    // Something sent from here meanwhile has already brought newer results.
    if (changesOf(quizId) === before) await apply(quizId, detail);
  })().finally(() => refreshing.delete(quizId));
  refreshing.set(quizId, job);
  return job;
}

export async function startCollecting(quizId: string, minutes: number) {
  await refresh(quizId);
  const detail = await server().collect(quizId, minutes);
  changed(quizId);
  await apply(quizId, detail);
}

/** A saved page as the class page will take it, made smaller if need be. */
async function photoFor(id: string): Promise<string> {
  const data = await pageData(id);
  if (!data) throw new ApiError('A picture of this sheet is missing from this phone. Delete the sheet and scan it again.');
  if (data.length <= MOST_PHOTO) return data;
  const image = new Image();
  image.src = `data:image/jpeg;base64,${data}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  for (let side = 1900; side >= 1100; side -= 400) {
    const scale = Math.min(1, side / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
    const smaller = canvas.toDataURL('image/jpeg', 0.7).split(',')[1];
    canvas.width = canvas.height = 0;
    if (smaller.length <= MOST_PHOTO) return smaller;
  }
  throw new ApiError('A picture of this sheet is too large to send. Scan it again.');
}

const sending = new Set<string>();

/**
 * Gives the class page a sheet scanned here, under its student's name. Once it
 * has arrived, the phone keeps the marks and removes the pictures.
 * @param replace the teacher has been told that it takes the place of a sheet there
 * @param arrived called just before the sheet leaves this phone's list
 */
export async function sendSheet(subId: string, { replace = false, arrived }: { replace?: boolean; arrived?: () => unknown } = {}): Promise<void> {
  const sub = db.submissions.find((s) => s.id === subId);
  const quiz = sub && quizOf(sub.quizId);
  if (!sub || !quiz?.online || sub.web || sending.has(subId)) return;
  const section = db.sections.find((s) => s.id === quiz.sectionId)!;
  const to = targetOf(quiz, section, sub);
  if (!to) throw new ApiError('Choose which student this sheet is from.', 'student');
  if (!sub.pages.length) throw new ApiError('There is no picture of this sheet. Scan it to send it.', 'pages');
  sending.add(subId);
  try {
    // A change to the quiz, such as its number of boxes, goes first.
    await refresh(quiz.id);
    if (quizOf(quiz.id)?.online?.gone) throw new ApiError('This quiz is no longer on the class page.');
    // The student may have sent one since this was scanned.
    if (!replace && db.submissions.some((s) => s.quizId === quiz.id && s.web?.no === to.no))
      throw new ApiError(`The class page now has a sheet from ${to.name}. To replace it with this one, press save again.`, 'replace');
    const page = server();
    // The page takes four pages of a sheet.
    const pages = sub.pages.slice(0, 4);
    for (let i = 0; i < pages.length; i++) await page.sendPage(quiz.id, to.no, i + 1, await photoFor(pages[i].id));
    // Answers nobody has looked at stay marked as unsure.
    const answers = sub.answers.slice(0, quiz.questions).map((a) => ({ letter: a.letter, check: a.check && !sub.reviewed }));
    // Where no table was found and nothing was typed, the computer has a go at reading it.
    const unread = sub.gridMissing && answers.every((a) => !a.letter);
    const detail = await page.sendMarks(quiz.id, to.no, {
      partB: quiz.partBMax > 0 ? sub.partB : null,
      ...(unread ? { gridMissing: true } : { answers, reviewed: sub.reviewed, gridMissing: sub.gridMissing }),
    });
    changed(quiz.id);
    await arrived?.();
    await update((d) => (d.submissions = d.submissions.filter((s) => s.id !== subId)));
    await apply(quiz.id, detail);
    await deletePages([sub]);
  } finally {
    sending.delete(subId);
  }
}

/** The pictures of a kept sheet: saved ones, or fetched to look at now. */
export async function keptPages(sub: Submission): Promise<PageImage[]> {
  // A restored backup may name pictures that are not on this phone.
  if (sub.pages.length && (await pageUrl(sub.pages[0].id))) return sub.pages;
  const web = sub.web!;
  const out: PageImage[] = [];
  for (const n of web.photos) {
    const id = `held:${sub.id}:${web.at}:${n}`;
    const url = heldPage(id) ? null : URL.createObjectURL(await server().photo(sub.quizId, web.no, n));
    if (url) holdPage(id, url);
    out.push({ id, ...(await sizeOf(id)) });
  }
  return out;
}

async function sizeOf(id: string) {
  const image = new Image();
  image.src = (await pageUrl(id))!;
  await image.decode();
  return { width: image.naturalWidth, height: image.naturalHeight };
}

const base64Of = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** The kept sheets whose pictures are not all saved on this phone yet. */
export const unsavedKept = (quiz: Quiz) => {
  const nos = keptNos(quiz.online?.picks);
  return db.submissions.filter((s) => s.quizId === quiz.id && s.web && nos.includes(s.web.no) && s.web.photos.length > 0 && !s.pages.length);
};

/** Saves the kept sheets' pictures on this phone, to look at without a connection. */
export async function saveKept(quizId: string) {
  await refresh(quizId);
  for (const sub of unsavedKept(quizOf(quizId)!)) {
    const pages: PageImage[] = [];
    try {
      for (const n of sub.web!.photos) {
        const blob = await server().photo(quizId, sub.web!.no, n);
        const id = newId();
        await savePage(id, await base64Of(blob));
        pages.push({ id, width: 0, height: 0 });
        Object.assign(pages[pages.length - 1], await sizeOf(id));
      }
    } catch (e) {
      await deletePages([{ pages } as Submission]);
      throw e;
    }
    let placed = false;
    await update((d) => {
      // The results may have been fetched again meanwhile.
      const now = d.submissions.find((s) => s.id === sub.id && s.web?.at === sub.web!.at);
      if (now && !now.pages.length) {
        now.pages = pages;
        placed = true;
      }
    });
    if (!placed) await deletePages([{ pages } as Submission]);
  }
}

export async function forgetKept(quizId: string) {
  const gone = db.submissions.filter((s) => s.quizId === quizId && s.web && s.pages.length);
  const pictures = gone.flatMap((s) => s.pages);
  await update(() => gone.forEach((s) => (s.pages = [])));
  await deletePages([{ pages: pictures } as Submission]);
}
