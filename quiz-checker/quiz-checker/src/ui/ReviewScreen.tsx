import { useState } from 'preact/hooks';
import { db, removeSubmissions, update } from '../store';
import { byRoll, isCorrect, issues, keyComplete, matches, mcqMax, mcqScore, totalMax, totalScore } from '../core/grade';
import type { PageImage, Submission } from '../types';
import type { Nav } from './App';
import { Crop, Screen, usePage } from './parts';

export function ReviewScreen({ id, nav }: { id: string; nav: Nav }) {
  const sub = db.submissions.find((s) => s.id === id);
  const [picked, setPicked] = useState<number | null>(null);
  const [partB, setPartB] = useState(() => (sub?.partB ?? '').toString());
  const front = sub?.pages[0];
  const url = usePage(front?.id);
  if (!sub) return null;
  const quiz = db.quizzes.find((q) => q.id === sub.quizId)!;
  const section = db.sections.find((s) => s.id === quiz.sectionId)!;
  const all = db.submissions.filter((s) => s.quizId === quiz.id).sort(byRoll);
  const ready = keyComplete(quiz);
  const problems = issues(sub, all, section);
  const letters = [...'ABCDE'.slice(0, quiz.options)];
  const needsWork = (s: Submission) => issues(s, all, section).length > 0 || (quiz.partBMax > 0 && s.partB === null);
  const at = all.findIndex((s) => s.id === id);
  const next = [...all.slice(at + 1), ...all.slice(0, at)].find(needsWork);

  const edit = (change: () => void) => update(change);

  const setName = (name: string) =>
    edit(() => {
      sub.name = name;
      // Picking a name from the class list fills in the roll number.
      const hit = section.roster.find((r) => r.name === name);
      if (hit) sub.roll = hit.roll;
    });
  const setRoll = (roll: string) =>
    edit(() => {
      sub.roll = roll;
      const hit = section.roster.find((r) => r.roll && matches(r, { roll, name: '' }));
      if (hit) sub.name = hit.name;
    });

  const setLetter = (i: number, letter: string) => {
    edit(() => (sub.answers[i] = { ...sub.answers[i], letter, check: false }));
    const more = sub.answers.findIndex((a, j) => j > i && j < quiz.questions && a.check);
    setPicked(more >= 0 ? more : null);
  };

  const typePartB = (text: string) => {
    setPartB(text);
    const n = Number(text.replace(',', '.'));
    if (text.trim() === '') edit(() => (sub.partB = null));
    else if (Number.isFinite(n) && n >= 0 && n <= quiz.partBMax) edit(() => (sub.partB = n));
    else edit(() => (sub.partB = null));
  };
  const partBBad = partB.trim() !== '' && sub.partB === null;

  const confirmSheet = () =>
    edit(() => {
      sub.reviewed = true;
      sub.answers.forEach((a) => (a.check = false));
    });
  const done = () => {
    confirmSheet();
    nav.back();
  };
  const doneAndNext = () => {
    confirmSheet();
    nav.swap({ name: 'review', id: next!.id });
  };

  const remove = async () => {
    if (!confirm('Delete this sheet and its marks?')) return;
    nav.back();
    await removeSubmissions((s) => s.id === id);
  };

  /** For when two students' sheets were joined because the second front page was not recognised. */
  const split = (page: PageImage) =>
    edit(() => {
      sub.pages = sub.pages.filter((p) => p.id !== page.id);
      db.submissions.push({
        id: page.id + 's',
        quizId: quiz.id,
        name: '',
        roll: '',
        answers: Array.from({ length: quiz.questions }, () => ({ letter: '', check: true })),
        partB: null,
        pages: [page],
        reviewed: false,
        gridMissing: true,
        createdAt: Date.now(),
      });
    });

  return (
    <Screen
      title={sub.name || 'Name not read'}
      onBack={nav.back}
      footer={
        <div class="pair">
          <button class={next ? '' : 'primary'} onClick={done}>Done</button>
          {next && <button class="primary" onClick={doneAndNext}>Done, next sheet</button>}
        </div>
      }
    >
      {problems.length > 0 && <p class="notice">{problems.join('. ')}.</p>}

      {url && sub.header && (
        <div class="namestrip">
          <Crop src={url} width={front!.width} height={front!.height} box={sub.header} label="Name line on the sheet" />
        </div>
      )}
      {url === null && <p class="notice">The picture of this sheet is not on this phone.</p>}

      <div class="who">
        <label class="field">
          <span>Name</span>
          <input list="names" value={sub.name} autocapitalize="words" autocorrect="off" onChange={(e) => setName(e.currentTarget.value.trim())} />
        </label>
        <label class="field">
          <span>Roll number</span>
          <input list="rolls" value={sub.roll} autocapitalize="characters" autocorrect="off" onChange={(e) => setRoll(e.currentTarget.value.trim())} />
        </label>
        <datalist id="names">{section.roster.map((r) => <option value={r.name} />)}</datalist>
        <datalist id="rolls">{section.roster.map((r) => r.roll && <option value={r.roll} />)}</datalist>
      </div>
      {section.roster.length > 0 && (
        <select
          class="pick"
          aria-label="Pick from class list"
          value=""
          onChange={(e) => {
            const r = section.roster[Number(e.currentTarget.value)];
            if (r) edit(() => Object.assign(sub, { name: r.name, roll: r.roll }));
          }}
        >
          <option value="">Pick from class list</option>
          {section.roster.map((r, i) => <option value={i}>{[r.roll, r.name].filter(Boolean).join(', ')}</option>)}
        </select>
      )}

      <div class="total">
        {ready ? (
          <>
            <b>{totalScore(quiz, sub)}</b>
            <span>
              out of {totalMax(quiz)}
              <small>
                Boxes {mcqScore(quiz, sub.answers)} of {mcqMax(quiz)}
                {quiz.partBMax > 0 && `, written ${sub.partB ?? 'not entered'}`}
              </small>
            </span>
          </>
        ) : (
          <span>Set the answer key to see the score.</span>
        )}
      </div>

      <ol class="sheet">
        {sub.answers.slice(0, quiz.questions).map((a, i) => {
          const state = a.check ? 'unsure' : !ready ? '' : isCorrect(a.letter, quiz.key[i]) ? 'right' : 'wrong';
          return (
            <li key={i}>
              <button
                class={`${state} ${picked === i ? 'picked' : ''}`}
                onClick={() => setPicked(picked === i ? null : i)}
                aria-label={`Question ${i + 1}, ${a.letter || 'blank'}${state ? ', ' + state : ''}`}
              >
                <span class="num">{i + 1}</span>
                <span class="hand">
                  {url && a.box && <Crop src={url} width={front!.width} height={front!.height} box={a.box} label="" />}
                </span>
                <span class="read">
                  {a.letter || '–'}
                  {state === 'wrong' && <small>{quiz.key[i]}</small>}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      {picked !== null && (
        <div class="picker" role="group" aria-label={`Answer for question ${picked + 1}`}>
          <span>Question {picked + 1}</span>
          <div class="choices">
            {letters.map((l) => (
              <button key={l} class={sub.answers[picked].letter === l ? 'on' : ''} onClick={() => setLetter(picked, l)}>{l}</button>
            ))}
            <button class={sub.answers[picked].letter === '' ? 'on' : ''} onClick={() => setLetter(picked, '')}>Blank</button>
          </div>
        </div>
      )}

      {quiz.partBMax > 0 && (
        <label class="field">
          <span>Written part, out of {quiz.partBMax}</span>
          <input inputMode="decimal" value={partB} onInput={(e) => typePartB(e.currentTarget.value)} />
          {partBBad && <small class="error">Enter a number from 0 to {quiz.partBMax}.</small>}
        </label>
      )}

      {sub.pages.map((p, i) => (
        <PageView key={p.id} page={p} number={i + 1} onSplit={i > 0 ? () => split(p) : undefined} />
      ))}

      <div class="stack">
        <button class="danger" onClick={remove}>Delete sheet</button>
      </div>
    </Screen>
  );
}

function PageView({ page, number, onSplit }: { page: PageImage; number: number; onSplit?: () => void }) {
  const url = usePage(page.id);
  const [zoom, setZoom] = useState(false);
  if (!url) return null;
  return (
    <figure class="page">
      <div class={zoom ? 'zoomed' : ''}>
        <img src={url} alt={`Page ${number} of this sheet`} onClick={() => setZoom(!zoom)} />
      </div>
      <figcaption>
        Page {number}. Tap to {zoom ? 'shrink' : 'enlarge'}.
        {onSplit && <button class="link" onClick={onSplit}>This is another student</button>}
      </figcaption>
    </figure>
  );
}
