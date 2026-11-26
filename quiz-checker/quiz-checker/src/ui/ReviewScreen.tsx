/** One student's sheet. Swipe sideways to move between students. */
import { useEffect, useState } from 'preact/hooks';
import { byRoll, isCorrect, issues, keyComplete, matches, mcqMax, mcqScore, totalMax, totalScore } from '../core/grade';
import { normalise } from '../core/names';
import { haptic } from '../device';
import { db, removeWithUndo, update } from '../store';
import type { PageImage, Quiz, Section, Submission } from '../types';
import { openStudentForm } from './forms';
import { drag } from './gestures';
import { Icon } from './icons';
import { useNav } from './nav';
import { actions, openSheet, showToast } from './overlay';
import { Avatar, Crop, Field, formatMark, NavButton, PenScore, Screen, Search, usePage } from './parts';
import { needsCheck, sectionOf, subsOf } from './queries';
import { openViewer } from './Viewer';

export function ReviewScreen({ id, queue }: { id: string; queue?: string[] }) {
  const nav = useNav();
  // The order is fixed when the screen opens, so editing a name does not shuffle it.
  const [order, setOrder] = useState<string[]>(() => {
    if (queue?.includes(id)) return queue;
    const first = db.submissions.find((s) => s.id === id);
    return first ? subsOf(first.quizId).sort(byRoll).map((s) => s.id) : [];
  });
  const [current, setCurrent] = useState(id);
  const [from, setFrom] = useState<'' | 'left' | 'right'>('');
  const list = order.filter((x) => db.submissions.some((s) => s.id === x));
  const sub = db.submissions.find((s) => s.id === current);

  if (!sub)
    return (
      <Screen title="Sheet removed">
        <p class="muted center">This sheet is no longer here.</p>
      </Screen>
    );
  const quiz = db.quizzes.find((q) => q.id === sub.quizId)!;
  const section = sectionOf(quiz);
  const at = Math.max(0, list.indexOf(current));

  const go = (to: string, direction: 'left' | 'right') => {
    haptic();
    setFrom(direction);
    setCurrent(to);
  };
  const step = (n: number) => list[at + n] && go(list[at + n], n > 0 ? 'right' : 'left');

  const waiting = [...list.slice(at + 1), ...list.slice(0, at)].find((x) => needsCheck(db.submissions.find((s) => s.id === x)!, quiz, section));

  const confirm = () => {
    haptic('success');
    update(() => {
      sub.reviewed = true;
      sub.answers.forEach((a) => (a.check = false));
    });
    if (waiting) go(waiting, 'right');
    else {
      nav.back();
      showToast(quiz.partBMax > 0 && sub.partB === null ? 'Checked. Written marks are still missing.' : 'Sheet checked');
    }
  };

  const remove = () => {
    const next = list[at + 1] ?? list[at - 1];
    const undo = removeWithUndo(sub.id);
    if (!undo) return;
    if (next) go(next, 'right');
    else nav.back();
    showToast('Sheet deleted', { label: 'Undo', run: undo.undo }, undo.commit);
  };

  /** For when two students' sheets were joined because the second front page was not recognised. */
  const split = (page: PageImage) => {
    const made = page.id + 's';
    update((d) => {
      sub.pages = sub.pages.filter((p) => p.id !== page.id);
      d.submissions.push({
        id: made,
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
    setOrder((o) => [...o.slice(0, at + 1), made, ...o.slice(at + 1)]);
    showToast('Made a separate sheet. It is next in line.');
  };

  const swipe = drag({
    axis: 'x',
    start: (e) => !(e.target as HTMLElement).closest('[data-noswipe], input, textarea, select'),
    move: () => {},
    end: (dx, _, vx) => {
      if (dx < -70 || vx < -0.45) step(1);
      else if (dx > 70 || vx > 0.45) step(-1);
    },
  });

  return (
    <div class="screen-swipe" {...swipe}>
      <Screen
        key={current}
        class={`review ${from ? 'from-' + from : ''}`}
        title={sub.name || 'Name not read'}
        subtitle={`${quiz.title}, ${section.name}`}
        action={
          <NavButton
            icon="more"
            label="Sheet options"
            onClick={() =>
              actions('This sheet', [
                ...(sub.pages.length ? [{ label: 'View pages', icon: 'photo' as const, run: () => openViewer({ pages: sub.pages, start: 0, onSplit: split }) }] : []),
                { label: 'Delete sheet', icon: 'trash' as const, danger: true, run: remove },
              ])
            }
          />
        }
        footer={
          <div class="reviewbar">
            <button class="round" aria-label="Previous sheet" disabled={at <= 0} onClick={() => step(-1)}><Icon name="back" size={22} /></button>
            <button class="btn primary" onClick={confirm}>
              <Icon name="check" size={20} />
              {waiting ? 'Looks good, next' : 'Looks good'}
            </button>
            <button class="round" aria-label="Next sheet" disabled={at >= list.length - 1} onClick={() => step(1)}><Icon name="next" size={22} /></button>
          </div>
        }
      >
        {list.length > 1 && (
          <div class="position">
            <div class="bar-track"><span style={{ width: `${((at + 1) / list.length) * 100}%` }} /></div>
            <span>{at + 1} of {list.length}. Swipe for the next one.</span>
          </div>
        )}
        <Sheet sub={sub} quiz={quiz} section={section} onSplit={split} />
      </Screen>
    </div>
  );
}

function Sheet({ sub, quiz, section, onSplit }: { sub: Submission; quiz: Quiz; section: Section; onSplit: (p: PageImage) => void }) {
  const front = sub.pages[0];
  const url = usePage(front?.id);
  const ready = keyComplete(quiz);
  const problems = issues(sub, subsOf(quiz.id), section);
  const listed = section.roster.find((r) => matches(r, sub));

  return (
    <>
      {problems.length > 0 && (
        <p class="notice">
          <Icon name="alert" size={18} />
          {problems.join('. ')}.
        </p>
      )}

      <div class="panel who">
        {url && sub.header && (
          <button class="namestrip" aria-label="Show the whole page" onClick={() => openViewer({ pages: sub.pages, start: 0, onSplit })}>
            <Crop src={url} width={front.width} height={front.height} box={sub.header} label="Name line on the sheet" />
          </button>
        )}
        <button class="row" onClick={() => openStudentPicker(sub, section)}>
          <Avatar name={sub.name} />
          <span class="row-main">
            <span>{sub.name || 'Choose the student'}</span>
            <small>
              {sub.roll || 'No roll number'}
              {listed ? '' : section.roster.length ? ', not on the class list' : ''}
            </small>
          </span>
          <em class="tag">Change</em>
        </button>
      </div>

      <div class="panel total">
        {ready ? (
          <>
            <PenScore value={totalScore(quiz, sub)} max={totalMax(quiz)} />
            <dl>
              <div>
                <dt>Boxes</dt>
                <dd>{formatMark(mcqScore(quiz, sub.answers))} of {formatMark(mcqMax(quiz))}</dd>
              </div>
              {quiz.partBMax > 0 && (
                <div>
                  <dt>Written</dt>
                  <dd>{sub.partB === null ? 'Not entered' : `${formatMark(sub.partB)} of ${formatMark(quiz.partBMax)}`}</dd>
                </div>
              )}
            </dl>
          </>
        ) : (
          <p class="muted">Set the answer key to see the score.</p>
        )}
      </div>

      <h2 class="heading">Answers</h2>
      <ol class="tiles">
        {sub.answers.slice(0, quiz.questions).map((a, i) => {
          const state = a.check ? 'unsure' : !ready ? '' : isCorrect(a.letter, quiz.key[i]) ? 'right' : 'wrong';
          return (
            <li key={i}>
              <button
                class={state}
                aria-label={`Question ${i + 1}, ${a.letter || 'blank'}${state ? ', ' + state : ''}`}
                onClick={() => (haptic(), openAnswerPicker(sub.id, i))}
              >
                <small>{i + 1}</small>
                <span class="hand">{url && a.box && <Crop src={url} width={front.width} height={front.height} box={a.box} label="" />}</span>
                <b>
                  {a.letter || '–'}
                  {state === 'wrong' && <i>{quiz.key[i]}</i>}
                </b>
              </button>
            </li>
          );
        })}
      </ol>

      {quiz.partBMax > 0 && <Written sub={sub} max={quiz.partBMax} />}

      {sub.pages.length > 0 && (
        <>
          <h2 class="heading">Pages</h2>
          <div class="thumbs" data-noswipe>
            {sub.pages.map((p, i) => (
              <Thumb key={p.id} page={p} number={i + 1} onClick={() => openViewer({ pages: sub.pages, start: i, onSplit })} />
            ))}
          </div>
        </>
      )}
    </>
  );
}

function Thumb({ page, number, onClick }: { page: PageImage; number: number; onClick: () => void }) {
  const url = usePage(page.id);
  return (
    <button class="thumb-page" aria-label={`Open page ${number}`} onClick={onClick}>
      {url ? <img src={url} alt="" /> : <span class="muted">{url === null ? 'Picture missing' : ''}</span>}
      <small>{number}</small>
    </button>
  );
}

/** Marks for the written part: drag the slider, tap a preset or type. */
function Written({ sub, max }: { sub: Submission; max: number }) {
  const [text, setText] = useState(() => (sub.partB === null ? '' : formatMark(sub.partB)));
  const [bad, setBad] = useState(false);
  useEffect(() => {
    if (!bad) setText(sub.partB === null ? '' : formatMark(sub.partB));
  }, [sub.partB]);
  const set = (v: number | null) => {
    setBad(false);
    setText(v === null ? '' : formatMark(v));
    update(() => (sub.partB = v));
  };
  const type = (value: string) => {
    setText(value);
    const n = Number(value.replace(',', '.'));
    const ok = value.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= max;
    setBad(value.trim() !== '' && !ok);
    update(() => (sub.partB = ok ? n : null));
  };
  const step = max <= 10 ? 0.5 : 1;
  const presets = [...new Set([0, Math.round(max / 2), Math.round(max * 0.75), max])];
  return (
    <div class="panel written" data-noswipe>
      <div class="written-head">
        <h2>Written part</h2>
        <label>
          <input inputMode="decimal" aria-label={`Written marks out of ${max}`} value={text} placeholder="–" onInput={(e) => type(e.currentTarget.value)} />
          <span>of {formatMark(max)}</span>
        </label>
      </div>
      <input
        type="range"
        aria-label="Written marks slider"
        min={0}
        max={max}
        step={step}
        value={sub.partB ?? 0}
        style={{ '--at': `${((sub.partB ?? 0) / max) * 100}%` } as never}
        onInput={(e) => set(Number(e.currentTarget.value))}
        onChange={() => haptic()}
      />
      <div class="presets">
        {presets.map((p) => (
          <button key={p} class={sub.partB === p ? 'on' : ''} onClick={() => (haptic(), set(p))}>{formatMark(p)}</button>
        ))}
        <button onClick={() => set(null)}>Clear</button>
      </div>
      {bad && <small class="error">Enter a number from 0 to {formatMark(max)}.</small>}
    </div>
  );
}

function openAnswerPicker(subId: string, start: number) {
  openSheet('Check answer', (close) => <AnswerPicker subId={subId} start={start} close={close} />);
}

function AnswerPicker({ subId, start, close }: { subId: string; start: number; close: () => void }) {
  const [i, setI] = useState(start);
  const sub = db.submissions.find((s) => s.id === subId);
  const url = usePage(sub?.pages[0]?.id);
  if (!sub) return null;
  const quiz = db.quizzes.find((q) => q.id === sub.quizId)!;
  const a = sub.answers[i];
  const front = sub.pages[0];
  const choose = (letter: string) => {
    haptic('bump');
    update(() => (sub.answers[i] = { ...sub.answers[i], letter, check: false }));
    // Move on to the next unsure box, or finish.
    const n = quiz.questions;
    for (let k = 1; k < n; k++) {
      const j = (i + k) % n;
      if (sub.answers[j].check) return void setTimeout(() => setI(j), 180);
    }
    setTimeout(close, 180);
  };
  return (
    <div class="answer">
      <div class="answer-nav">
        <button class="round" aria-label="Previous question" disabled={i === 0} onClick={() => setI(i - 1)}><Icon name="back" size={20} /></button>
        <strong>Question {i + 1}</strong>
        <button class="round" aria-label="Next question" disabled={i >= quiz.questions - 1} onClick={() => setI(i + 1)}><Icon name="next" size={20} /></button>
      </div>
      <div class="bigcrop" key={i}>
        {url && a.box ? <Crop src={url} width={front.width} height={front.height} box={a.box} label="The handwritten answer" /> : <span class="muted">No picture of this box</span>}
      </div>
      <p class="muted center">
        {a.check ? 'Not sure about this one. What did the student write?' : keyComplete(quiz) ? `Correct answer: ${[...quiz.key[i]].join(' or ')}` : 'Tap what the student wrote.'}
      </p>
      <div class="choices">
        {[...'ABCDE'.slice(0, quiz.options)].map((l) => (
          <button key={l} class={`${a.letter === l ? 'on' : ''} ${a.check && a.letter === l ? 'guess' : ''}`} onClick={() => choose(l)}>{l}</button>
        ))}
      </div>
      <button class={`btn plain ${!a.letter && !a.check ? 'on' : ''}`} onClick={() => choose('')}>Left blank</button>
    </div>
  );
}

function openStudentPicker(sub: Submission, section: Section) {
  openSheet('Whose sheet is this?', (close) => <StudentPicker sub={sub} section={section} close={close} />);
}

function StudentPicker({ sub, section, close }: { sub: Submission; section: Section; close: () => void }) {
  const [query, setQuery] = useState('');
  const [name, setName] = useState(sub.name);
  const [roll, setRoll] = useState(sub.roll);
  const [typing, setTyping] = useState(section.roster.length === 0);
  const assign = (who: { name: string; roll: string }) => {
    haptic('success');
    update(() => Object.assign(sub, { name: who.name, roll: who.roll }));
    close();
  };

  if (typing) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          // Typing a roll number from the class list fills in the name, and the other way round.
          const byNumber = section.roster.find((r) => r.roll && normalise(r.roll) === normalise(roll));
          const byName = !roll.trim() && section.roster.find((r) => normalise(r.name) === normalise(name));
          assign(byName || (byNumber && !name.trim() ? byNumber : { name: name.trim(), roll: roll.trim() }));
        }}
      >
        <Field label="Name">
          <input value={name} autocapitalize="words" autocorrect="off" onInput={(e) => setName(e.currentTarget.value)} />
        </Field>
        <Field label="Roll number">
          <input value={roll} autocapitalize="characters" autocorrect="off" onInput={(e) => setRoll(e.currentTarget.value)} />
        </Field>
        <button class="btn primary">Save</button>
        {section.roster.length > 0 && <button type="button" class="btn plain" onClick={() => setTyping(false)}>Back to the class list</button>}
      </form>
    );
  }

  const q = query.trim().toLowerCase();
  const taken = new Set(subsOf(sub.quizId).filter((s) => s.id !== sub.id).flatMap((s) => section.roster.filter((r) => matches(r, s))));
  // Students without a sheet come first: one of them is the likely owner.
  const list = [...section.roster]
    .sort((a, b) => Number(taken.has(a)) - Number(taken.has(b)) || byRoll(a, b))
    .filter((r) => `${r.name} ${r.roll}`.toLowerCase().includes(q));
  return (
    <>
      <Search value={query} placeholder="Search the class list" onChange={setQuery} />
      <div class="group picklist">
        {list.map((r) => (
          <button key={r.roll + r.name} class="row" onClick={() => assign(r)}>
            <Avatar name={r.name} size={34} />
            <span class="row-main">
              <span>{r.name}</span>
              <small>{[r.roll, taken.has(r) ? 'already has a sheet' : ''].filter(Boolean).join(', ')}</small>
            </span>
            {matches(r, sub) && <Icon name="check" />}
          </button>
        ))}
      </div>
      <button class="btn plain" onClick={() => setTyping(true)}>Type it instead</button>
      <button
        class="btn plain"
        onClick={() => {
          close();
          setTimeout(() => openStudentForm(section, undefined, (s) => update(() => Object.assign(sub, s))), 80);
        }}
      >
        Add a new student to the class
      </button>
    </>
  );
}
