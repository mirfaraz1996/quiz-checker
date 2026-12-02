/** A result fetched from the class page. It is changed there, so here it is only shown. */
import { useEffect, useState } from 'preact/hooks';
import { isCorrect, keyComplete, mcqMax, mcqScore, totalMax } from '../../core/grade';
import { keptNos } from '../../core/online';
import { provisional } from '../../core/stats';
import { haptic } from '../../device';
import { keptPages } from '../../quiz/actions';
import type { PageImage, Quiz, Section, Submission } from '../../types';
import { Icon } from '../icons';
import { useNav } from '../nav';
import { Avatar, formatMark, PenScore, Screen, usePage } from '../parts';
import { openViewer } from '../Viewer';
import { keptAs } from './Online';

interface Props {
  sub: Submission;
  quiz: Quiz;
  section: Section;
  at: number;
  count: number;
  step: (n: number) => void;
  from: string;
}

export function WebSheet({ sub, quiz, section, at, count, step, from }: Props) {
  const nav = useNav();
  const web = sub.web!;
  const reading = web.needs.includes('reading');
  const ready = keyComplete(quiz) && !reading;
  const score = provisional(quiz, sub);
  const kept = keptAs(quiz, web.no);
  const note = reading
    ? 'Your computer has not read this sheet yet. Open the quiz on the class page.'
    : web.needs.includes('check')
      ? 'Some answers are waiting to be checked on your computer.'
      : web.needs.includes('written')
        ? 'The written marks are still missing. Enter them on your computer.'
        : '';
  return (
    <Screen
      class={`review ${from ? 'from-' + from : ''}`}
      title={sub.name}
      subtitle={`${quiz.title}, ${section.name}`}
      footer={
        <div class="reviewbar">
          <button class="round" aria-label="Previous sheet" disabled={at <= 0} onClick={() => step(-1)}><Icon name="back" size={22} /></button>
          <button class="btn primary" onClick={() => (haptic(), nav.back())}>Done</button>
          <button class="round" aria-label="Next sheet" disabled={at >= count - 1} onClick={() => step(1)}><Icon name="next" size={22} /></button>
        </div>
      }
    >
      {note && (
        <p class="notice">
          <Icon name="alert" size={18} />
          {note}
        </p>
      )}
      <div class="group">
        <div class="row static">
          <Avatar name={sub.name} />
          <span class="row-main">
            <span>{sub.roll}</span>
            <small>{web.how === 'teacher' ? 'Scanned by you' : 'Sent by the student'}</small>
          </span>
          {kept && <em class="tag good">{kept}</em>}
        </div>
      </div>

      <div class="panel total">
        {score ? (
          <>
            <PenScore value={score.value} max={web.needs.includes('written') ? score.max : totalMax(quiz)} />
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
          <p class="muted">{reading ? 'No score until the sheet is read.' : 'Set the answer key to see the score.'}</p>
        )}
      </div>

      {!reading && (
        <>
          <h2 class="heading">Answers</h2>
          <ol class="tiles still">
            {sub.answers.slice(0, quiz.questions).map((a, i) => {
              const state = a.check ? 'unsure' : !ready ? '' : isCorrect(a.letter, quiz.key[i]) ? 'right' : 'wrong';
              return (
                <li key={i}>
                  <div class={state} role="img" aria-label={`Question ${i + 1}, ${a.letter || 'blank'}${state ? ', ' + state : ''}`}>
                    <small>{i + 1}</small>
                    <b>
                      {a.letter || '–'}
                      {state === 'wrong' && <i>{quiz.key[i]}</i>}
                    </b>
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}

      <KeptPictures sub={sub} quiz={quiz} />
      <p class="hint">Marks are changed on your computer’s class page, then fetched here.</p>
    </Screen>
  );
}

/** The pictures of a kept sheet: from this phone if saved, else fetched to look at. */
export function KeptPictures({ sub, quiz }: { sub: Submission; quiz: Quiz }) {
  const kept = keptNos(quiz.online?.picks).includes(sub.web!.no);
  const [pages, setPages] = useState<PageImage[] | null>(null);
  const [problem, setProblem] = useState('');
  const [again, setAgain] = useState(0);
  const wanted = sub.pages.length > 0 || (kept && !quiz.online?.gone && sub.web!.photos.length > 0);

  useEffect(() => {
    let live = true;
    setPages(null);
    setProblem('');
    if (wanted)
      keptPages(sub)
        .then((found) => live && setPages(found))
        .catch((e: Error) => live && setProblem(e.message));
    return () => void (live = false);
  }, [sub.id, sub.web!.at, wanted, sub.pages.length, again]);

  if (!wanted)
    return (
      <p class="hint">
        {quiz.online?.finalized
          ? 'Only the best, average and worst sheets keep their pictures.'
          : 'The pictures stay on the class page. After you finalize, the best, average and worst sheets can be seen here.'}
      </p>
    );
  return (
    <>
      <h2 class="heading">Pages</h2>
      {problem ? (
        <>
          <p class="error">{problem}</p>
          <button class="btn plain" onClick={() => setAgain(again + 1)}>Try again</button>
        </>
      ) : pages ? (
        <div class="thumbs" data-noswipe>
          {pages.map((p, i) => (
            <Picture key={p.id} page={p} number={i + 1} onClick={() => openViewer({ pages, start: i })} />
          ))}
        </div>
      ) : (
        <p class="muted" role="status">Getting the pictures</p>
      )}
    </>
  );
}

function Picture({ page, number, onClick }: { page: PageImage; number: number; onClick: () => void }) {
  const url = usePage(page.id);
  return (
    <button class="thumb-page" aria-label={`Open page ${number}`} onClick={onClick}>
      {url ? <img src={url} alt="" /> : <span class="muted">{url === null ? 'Picture missing' : ''}</span>}
      <small>{number}</small>
    </button>
  );
}
