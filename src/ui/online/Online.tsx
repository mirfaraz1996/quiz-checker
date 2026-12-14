/** A quiz on the class page: sending it there, collecting, and what comes back. */
import { useEffect, useState } from 'preact/hooks';
import { keyComplete, totalMax } from '../../core/grade';
import { likelyClass, notSent, readyToSend, unsent } from '../../core/online';
import { KIND_NAMES, samplesOf } from '../../core/samples';
import { samplesPdf } from '../../quiz/samplesPdf';
import { provisional } from '../../core/stats';
import { haptic } from '../../device';
import type { ApiError, ServerClass } from '../../qr/api';
import { page } from '../../qr/actions';
import { forgetKept, refresh, saveKept, sendQuiz, sendSheet, startCollecting, unsavedKept } from '../../quiz/actions';
import { db } from '../../store';
import type { Quiz, Submission } from '../../types';
import { Connect } from '../att/Connect';
import { Icon } from '../icons';
import { useNav } from '../nav';
import { openSheet, showToast } from '../overlay';
import { Avatar, formatMark, Segmented, Stepper } from '../parts';
import { plural, sectionOf, subsOf } from '../queries';
import { niceDate } from '../theme';

export const openCollect = (quizId: string) => openSheet('Collect from students', (close) => <CollectSheet quizId={quizId} close={close} />);

function CollectSheet({ quizId, close }: { quizId: string; close: () => void }) {
  const quiz = db.quizzes.find((q) => q.id === quizId);
  const [moving, setMoving] = useState(false);
  if (!quiz) return null;
  if (!db.qr?.server)
    return (
      <>
        <p class="muted">Students send photos of their sheets to your class page, so connect this phone to it first.</p>
        <Connect />
      </>
    );
  const online = quiz.online;
  // Sending a deleted quiz again would start it empty and drop the marks fetched before.
  if (online?.gone && db.submissions.some((s) => s.quizId === quizId && s.web))
    return <p class="muted">This quiz was deleted on the class page. Its marks stay on this phone. To collect again, use Copy this quiz and collect with the copy.</p>;
  if (!online || online.gone || moving) return <SendForm quiz={quiz} done={() => setMoving(false)} />;
  return <StartForm quiz={quiz} close={close} move={() => setMoving(true)} />;
}

function SendForm({ quiz, done }: { quiz: Quiz; done: () => void }) {
  const section = sectionOf(quiz);
  const [classes, setClasses] = useState<ServerClass[] | null>(null);
  const [picked, setPicked] = useState('');
  const [pages, setPages] = useState(quiz.online?.pages ?? (quiz.partBMax > 0 ? 2 : 1));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [again, setAgain] = useState(0);

  useEffect(() => {
    let live = true;
    setProblem('');
    page()!
      .state()
      .then(({ classes }) => {
        if (!live) return;
        setClasses(classes);
        setPicked(likelyClass(section, classes.filter((c) => c.count)));
      })
      .catch((e: ApiError) => live && setProblem(e.message));
    return () => void (live = false);
  }, [again]);

  const chosen = classes?.find((c) => c.id === picked);
  const send = async () => {
    haptic();
    setBusy(true);
    setProblem('');
    try {
      await sendQuiz(quiz.id, chosen!.id, [chosen!.name, chosen!.detail].filter(Boolean).join(', '), pages);
      haptic('success');
      done();
    } catch (e) {
      haptic('warning');
      setProblem((e as Error).message);
    }
    setBusy(false);
  };

  if (!classes)
    return problem ? (
      <>
        <p class="error" role="alert">{problem}</p>
        <button class="btn plain" onClick={() => setAgain(again + 1)}>Try again</button>
      </>
    ) : (
      <p class="muted center" role="status">Getting your classes</p>
    );
  if (!classes.length)
    return <p class="muted">Your class page has no classes yet. Add your timetable or a student list from Attendance, then come back.</p>;
  return (
    <>
      <p class="muted">Which class on your class page takes {quiz.title}?</p>
      <div class="group courses picklist" role="radiogroup" aria-label="Class">
        {classes.map((c) => (
          <button key={c.id} class="row" role="radio" aria-checked={c.id === picked} disabled={!c.count} onClick={() => (haptic(), setPicked(c.id))}>
            <span class="row-main">
              <span class="wrap">{c.name}</span>
              <small>{[c.detail, c.count ? plural(c.count, 'student') : 'No student list yet'].filter(Boolean).join(', ')}</small>
            </span>
            {c.id === picked && <Icon name="check" />}
          </button>
        ))}
      </div>
      <div class="group">
        <div class="row static">
          <span class="row-main">
            <span>Pages in each sheet</span>
            <small>Students photograph every one</small>
          </span>
          <Stepper label="Pages in each sheet" value={pages} min={1} max={4} onChange={setPages} />
        </div>
      </div>
      {!keyComplete(quiz) && <p class="hint">The answer key is not complete. You can collect now and finish it before finalizing.</p>}
      {problem && <p class="error" role="alert">{problem}</p>}
      <button class="btn primary" disabled={!chosen || busy} onClick={send}>{busy ? 'Sending' : 'Send to class page'}</button>
    </>
  );
}

function StartForm({ quiz, close, move }: { quiz: Quiz; close: () => void; move: () => void }) {
  const online = quiz.online!;
  const [minutes, setMinutes] = useState('3');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const run = async (length: number) => {
    haptic();
    setBusy(true);
    setProblem('');
    try {
      await startCollecting(quiz.id, length);
      haptic('success');
      close();
      showToast(length ? 'Collecting. Show the code from your computer.' : 'Collecting stopped');
    } catch (e) {
      haptic('warning');
      setProblem((e as Error).message);
    }
    setBusy(false);
  };
  const hasSheets = db.submissions.some((s) => s.quizId === quiz.id && s.web);
  if (online.finalized)
    return (
      <p class="muted">
        {quiz.title} is finalized. To collect more sheets, choose Undo finalize on the class page. You can still scan a missing sheet from this phone.
      </p>
    );
  return (
    <>
      <p class="muted">
        {quiz.title} is on your class page for {online.className}.
      </p>
      <ol class="tips">
        <li>On your computer, open the class page and choose Quizzes, then {quiz.title}.</li>
        <li>{online.open ? 'Choose Open the screen, and show the code to your class.' : 'Start collecting here or there. The computer shows the code.'}</li>
        <li>Keep that page open. It reads the sheets as they arrive.</li>
      </ol>
      {problem && <p class="error" role="alert">{problem}</p>}
      {online.open ? (
        <button class="btn primary" disabled={busy} onClick={() => run(0)}>Stop collecting</button>
      ) : (
        <>
          <Segmented options={['2', '3', '5', '10'].map((m) => ({ value: m, label: `${m} min` }))} value={minutes} onChange={setMinutes} />
          <button class="btn primary" disabled={busy} onClick={() => run(Number(minutes))}>{busy ? 'Starting' : 'Start collecting'}</button>
        </>
      )}
      {!hasSheets && !online.open && <button class="btn plain" onClick={move}>Change the class or pages</button>}
    </>
  );
}

/** Fetches results when the quiz is opened, and every few seconds while collecting. */
export function useResults(quiz: Quiz | undefined) {
  const [trouble, setTrouble] = useState('');
  const [busy, setBusy] = useState(false);
  const id = quiz?.id;
  const on = !!quiz?.online && !quiz.online.gone && !!db.qr?.server;
  const open = !!quiz?.online?.open;
  const sent = quiz?.online?.sent;
  const changed = JSON.stringify(quiz && [quiz.title, quiz.date, quiz.questions, quiz.options, quiz.marksPerQuestion, quiz.partBMax, quiz.weight, quiz.key]);

  const get = async (asked: boolean) => {
    if (asked) setBusy(true);
    try {
      await refresh(id!);
      setTrouble('');
      if (asked) {
        haptic('success');
        showToast('Results are up to date');
      }
    } catch (e) {
      setTrouble((e as Error).message);
      if (asked) {
        haptic('warning');
        showToast((e as Error).message);
      }
    }
    if (asked) setBusy(false);
  };

  useEffect(() => {
    if (!on) return;
    get(false);
    // Coming back to the app is the moment the computer has usually done something.
    const seen = () => document.visibilityState === 'visible' && get(false);
    document.addEventListener('visibilitychange', seen);
    const timer = open ? window.setInterval(() => seen(), 6000) : 0;
    return () => {
      document.removeEventListener('visibilitychange', seen);
      clearInterval(timer);
    };
  }, [id, on, open, changed, sent === undefined]);

  return { trouble: on ? trouble : '', busy, get: () => get(true) };
}

/** Sends every sheet scanned here that clearly belongs to a student. */
async function sendAll(sheets: Submission[]) {
  let sent = 0;
  let problem = '';
  for (const s of sheets) {
    try {
      await sendSheet(s.id);
      sent++;
    } catch (e) {
      problem = (e as Error).message;
      if ((e as ApiError).reason === 'offline') break;
    }
  }
  haptic(problem ? 'warning' : 'success');
  showToast(problem ? `${sent ? `${plural(sent, 'sheet')} saved. ` : ''}${problem}` : `${plural(sent, 'sheet')} saved to the class page`);
}

export function OnlineCard({ quiz, trouble }: { quiz: Quiz; trouble: string }) {
  const nav = useNav();
  const [busy, setBusy] = useState(false);
  const online = quiz.online!;
  const subs = subsOf(quiz.id);
  const web = subs.filter((s) => s.web);
  const here = unsent(db.submissions, quiz.id);
  const ready = readyToSend(db, quiz);
  const others = here.filter((s) => !ready.includes(s));
  const waiting = web.filter((s) => s.web!.needs.length).length;
  const [kind, state] = online.gone
    ? ['bad', 'Removed there']
    : online.open
      ? ['live', 'Collecting']
      : online.finalized
        ? ['good', online.released ? 'Marks released' : 'Finalized']
        : waiting
          ? ['warn', `${waiting} to finish`]
          : web.length
            ? ['warn', 'Ready to finalize']
            : ['', 'Not collected'];
  return (
    <div class="panel online">
      <div class="online-head">
        <h2>Class page</h2>
        <em class={`tag ${kind}`}>{state}</em>
      </div>
      <p>
        <b>{web.length}</b> of {plural(online.students.length, 'sheet')} in, {online.className}
      </p>
      <p class="muted">
        {online.gone
          ? web.length
            ? 'This quiz was deleted on the class page. The marks fetched before stay here. To collect again, copy the quiz.'
            : 'This quiz was deleted on the class page.'
          : online.open
            ? 'Show the code from your computer. Keep that page open.'
            : online.finalized
              ? 'Every mark is saved. The best, average and worst sheets are kept.'
              : waiting
                ? 'Check them on your computer, in Quizzes.'
                : web.length
                  ? 'Finalize it on your computer, in Quizzes.'
                  : 'Nothing has arrived yet.'}
      </p>
      {trouble && <p class="error" role="alert">{trouble}</p>}
      {here.length > 0 && !online.gone && (
        <div class="unsent">
          <p>{here.length === 1 ? '1 sheet scanned here is' : `${here.length} sheets scanned here are`} not on the class page yet.</p>
          {ready.length > 0 && (
            <button
              class="btn plain"
              disabled={busy}
              onClick={async () => {
                haptic();
                setBusy(true);
                await sendAll(ready);
                setBusy(false);
              }}
            >
              {busy ? 'Saving' : ready.length === 1 ? 'Save it to the class page' : `Save ${ready.length} to the class page`}
            </button>
          )}
          {others.length > 0 && (
            <button class="btn plain" onClick={() => nav.open({ name: 'review', id: others[0].id, queue: others.map((s) => s.id) })}>
              {ready.length ? `Look at ${plural(others.length, 'other')}` : others.length === 1 ? 'Look at it' : 'Look at them'}
            </button>
          )}
        </div>
      )}
      {!(online.gone && web.length) && !(online.finalized && !online.gone) && (
        <button class="btn plain" onClick={() => (haptic(), openCollect(quiz.id))}>
          {online.gone ? 'Send it again' : online.open ? 'Collecting options' : web.length ? 'Collect more' : 'Collect from students'}
        </button>
      )}
    </div>
  );
}

/** The date, here, of a moment. */
const dayOf = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 10);

const KINDS = [
  ['best', 'Best'],
  ['average', 'Average'],
  ['worst', 'Worst'],
] as const;

/** "Best", "Average" or "Worst" for a kept sheet. */
export const keptAs = (quiz: Quiz, no: string) => KINDS.filter(([k]) => quiz.online?.picks?.[k] === no).map(([, label]) => label).join(', ');

/** After finalizing: the three sheets whose photos are kept. */
export function KeptSheets({ quiz }: { quiz: Quiz }) {
  const nav = useNav();
  const [busy, setBusy] = useState(false);
  const online = quiz.online?.finalized ? quiz.online : undefined;
  const picked = samplesOf(db, quiz);
  if (!picked.length) return null;
  const rows = picked.map(({ kind, sub }) => ({ label: KIND_NAMES[kind], sub }));
  const toSave = online ? unsavedKept(quiz).length : 0;
  const saved = !!online && subsOf(quiz.id).some((s) => s.web && s.pages.length);
  const makePdf = async () => {
    haptic();
    setBusy(true);
    try {
      const message = await samplesPdf(quiz);
      if (message) showToast(message);
    } catch (e) {
      haptic('warning');
      showToast((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <>
      <h2 class="heading">{online ? 'Kept sheets' : 'Best, average and worst'}</h2>
      <div class="group">
        {rows.map(({ label, sub }) => {
          const score = provisional(quiz, sub!);
          return (
            <button key={label} class="row" onClick={() => (haptic(), nav.open({ name: 'review', id: sub!.id, queue: [...new Set(rows.map((r) => r.sub!.id))] }))}>
              <Avatar name={sub!.name} />
              <span class="row-main">
                <span>{sub!.name}</span>
                <small>
                  {label} sheet{sub!.pages.length ? ', saved on this phone' : ''}
                </small>
              </span>
              <span class="score">
                {score ? formatMark(score.value) : '–'}
                {score && <small>/{formatMark(score.partial ? score.max : totalMax(quiz))}</small>}
              </span>
              <Icon name="next" size={16} />
            </button>
          );
        })}
      </div>
      <button class="btn plain" disabled={busy} onClick={makePdf}>
        <Icon name="share" size={18} />
        {busy ? 'Making the PDF' : 'Save the three as a PDF'}
      </button>
      {toSave > 0 && (
        <button
          class="btn plain"
          disabled={busy}
          onClick={async () => {
            haptic();
            setBusy(true);
            try {
              await saveKept(quiz.id);
              haptic('success');
              showToast('Saved on this phone');
            } catch (e) {
              haptic('warning');
              showToast((e as Error).message);
            }
            setBusy(false);
          }}
        >
          <Icon name="photo" size={18} />
          {busy ? 'Saving' : 'Save their pictures on this phone'}
        </button>
      )}
      {saved && (
        <button class="btn plain" onClick={() => (haptic(), forgetKept(quiz.id), showToast('Pictures removed from this phone'))}>
          Remove saved pictures
        </button>
      )}
      {!!online?.deletes && online.deletes > Date.now() && (
        <p class="hint">The class page deletes the other sheets’ photos on {niceDate(dayOf(online.deletes))}.</p>
      )}
    </>
  );
}

/** The students with nothing handed in, for the results list. */
export const waitingFor = (quiz: Quiz) => notSent(db, quiz);
