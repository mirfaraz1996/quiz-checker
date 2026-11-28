import { mean } from '../core/stats';
import { clock, duration, momentOf, parseSubject, status } from '../core/timetable';
import { me } from '../tt/actions';
import { useNow } from '../tt/clock';
import { keyComplete, unconfirmed } from '../core/grade';
import { haptic } from '../device';
import { db } from '../store';
import { openClassForm, openQuizForm } from './forms';
import { Icon, type IconName } from './icons';
import { useNav } from './nav';
import { Empty, Ring, Screen, useTween } from './parts';
import { checkQueue, percents, plural, quizAverage, sectionOf, subsOf } from './queries';
import { openScan } from './ScanFlow';
import { loadSample } from './sampleActions';
import { niceDate, sectionColor } from './theme';

function Stat({ value, label, suffix = '' }: { value: number | null; label: string; suffix?: string }) {
  const shown = useTween(value ?? 0);
  return (
    <div class="stat">
      <b>{value === null ? '–' : Math.round(shown) + suffix}</b>
      <span>{label}</span>
    </div>
  );
}

/** A glance at the timetable from the marking side. */
function NextClass() {
  const nav = useNav();
  const date = useNow(15000);
  const t = db.timetable;
  const who = me(t);
  if (!t || !who) return null;
  const state = status(t, who, momentOf(date));
  const current = state.current[0];
  const next = state.next && state.next.daysAhead === 0 ? state.next : null;
  const focus = current ?? next?.session;
  if (!focus) return null;
  return (
    <button class="next-class" onClick={() => (haptic(), nav.tab('today'))}>
      <Icon name="today" size={20} />
      <span>
        <strong>{parseSubject(focus.subject).title}</strong>
        <small>
          {current ? `In class until ${clock(current.end)}` : `In ${duration(Math.ceil(next!.inMinutes))}`}
          {focus.room ? `, ${focus.room}` : ''}
        </small>
      </span>
      <Icon name="next" size={16} />
    </button>
  );
}

export function Home() {
  const nav = useNav();
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const queue = checkQueue();
  const recent = [...db.quizzes].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  const average = mean(db.quizzes.flatMap(percents));
  const noKey = recent.find((q) => !keyComplete(q) && subsOf(q.id).length > 0);
  const onPage = db.submissions.filter(unconfirmed).length;

  const check = () => {
    haptic('bump');
    const sub = db.submissions.find((s) => s.id === queue[0])!;
    const quiz = db.quizzes.find((q) => q.id === sub.quizId)!;
    nav.open({ name: 'review', id: sub.id, queue: checkQueue(quiz.id) });
  };

  const quick = (icon: IconName, label: string, run: () => void) => (
    <button class="quick" onClick={() => (haptic(), run())}>
      <span><Icon name={icon} size={22} /></span>
      {label}
    </button>
  );

  return (
    <Screen
      root
      title={greeting}
      subtitle={new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
      class="home"
    >
      <NextClass />
      {db.sections.length === 0 ? (
        <Empty icon="classes" title="Add your first class" text="A class holds your students, quizzes and marks.">
          <button class="btn primary" onClick={() => openClassForm(nav)}>New class</button>
          <button class="btn plain" onClick={loadSample}>Try it with sample data</button>
        </Empty>
      ) : (
        <>
          <section class={`hero ${queue.length ? '' : 'calm'}`}>
            {queue.length ? (
              <>
                <div class="hero-number">{queue.length}</div>
                <div class="hero-text">
                  <h2>{queue.length === 1 ? 'sheet needs you' : 'sheets need you'}</h2>
                  <p>Confirm unsure letters and add written marks.</p>
                </div>
                <button class="btn" onClick={check}>Start checking</button>
              </>
            ) : (
              <>
                <div class="hero-number"><Icon name="check" size={46} /></div>
                <div class="hero-text">
                  <h2>{db.submissions.length ? 'All caught up' : 'Ready to mark'}</h2>
                  <p>
                    {onPage
                      ? `${plural(onPage, 'sheet')} still ${onPage === 1 ? 'needs' : 'need'} checking on the class page.`
                      : db.submissions.length
                        ? 'Every sheet has been checked.'
                        : 'Scan a stack of answer sheets to get started.'}
                  </p>
                </div>
                <button class="btn" onClick={() => openScan(nav)}>Scan sheets</button>
              </>
            )}
          </section>

          {noKey && (
            <button class="notice" onClick={() => nav.open({ name: 'key', id: noKey.id })}>
              <Icon name="key" size={18} />
              {noKey.title} has scanned sheets but no answer key. Tap to set it.
            </button>
          )}

          <div class="stats">
            <Stat value={db.submissions.length} label="Sheets" />
            <Stat value={average} label="Average" suffix="%" />
            <Stat value={db.sections.reduce((n, s) => n + s.roster.length, 0)} label="Students" />
          </div>

          <div class="quicks">
            {quick('plus', 'New quiz', () => openQuizForm(nav))}
            {quick('classes', 'New class', () => openClassForm(nav))}
            {quick('chart', 'Reports', () => nav.tab('reports'))}
          </div>

          {recent.length > 0 && (
            <>
              <h2 class="heading">Recent quizzes</h2>
              <div class="carousel">
                {recent.map((quiz) => {
                  const section = sectionOf(quiz);
                  const avg = quizAverage(quiz);
                  const waiting = checkQueue(quiz.id).length;
                  return (
                    <button key={quiz.id} class="quiz-card" style={{ borderTopColor: sectionColor(section) }} onClick={() => nav.open({ name: 'quiz', id: quiz.id })}>
                      <strong>{quiz.title}</strong>
                      <small>{section.name}</small>
                      <Ring percent={avg} size={78} stroke={8}>
                        <b>{avg === null ? '–' : `${Math.round(avg)}%`}</b>
                      </Ring>
                      <span class="quiz-card-foot">
                        {waiting ? <em class="tag warn">{waiting} to check</em> : <em class="tag">{plural(subsOf(quiz.id).length, 'sheet')}</em>}
                        <small>{niceDate(quiz.date)}</small>
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}
    </Screen>
  );
}
