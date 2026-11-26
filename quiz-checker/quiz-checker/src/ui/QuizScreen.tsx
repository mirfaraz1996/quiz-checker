import { useState } from 'preact/hooks';
import { byRoll, issues, keyComplete, matches, quizCsv, totalMax } from '../core/grade';
import { percent, provisional, questionStats, quizStats } from '../core/stats';
import { haptic } from '../device';
import { shareText } from '../share';
import { db, newId, removeQuiz, removeWithUndo, settings, update } from '../store';
import type { Quiz, Section, Submission } from '../types';
import { Bar, Histogram } from './charts';
import { openQuizForm } from './forms';
import { Icon } from './icons';
import { useNav } from './nav';
import { actions, confirmSheet, openSheet, showToast } from './overlay';
import { Avatar, Chips, Empty, formatMark, NavButton, Pager, Ring, Screen, Search, Segmented, SwipeRow } from './parts';
import { addByHand, checkQueue, exportCsv, needsCheck, plural, sectionOf, subsOf } from './queries';
import { openScan } from './ScanFlow';
import { niceDate, sectionColor } from './theme';

type View = 'results' | 'questions' | 'key';
const VIEWS: View[] = ['results', 'questions', 'key'];
type Filter = 'all' | 'check' | 'passed' | 'failed' | 'missing';
type Sort = 'roll' | 'name' | 'high' | 'low';
const SORTS: Record<Sort, string> = { roll: 'Roll number', name: 'Name', high: 'Highest score', low: 'Lowest score' };

// Remembered while the app is open, so coming back from a sheet shows the same list.
const remembered = new Map<string, { view: View; filter: Filter; sort: Sort }>();

export function QuizScreen({ id }: { id: string }) {
  const nav = useNav();
  const quiz = db.quizzes.find((q) => q.id === id);
  const [state, setState] = useState(() => remembered.get(id) ?? { view: 'results' as View, filter: 'all' as Filter, sort: 'roll' as Sort });
  const [query, setQuery] = useState('');
  if (!quiz) return <Screen title="Quiz removed">{null}</Screen>;
  const set = (change: Partial<typeof state>) => {
    const next = { ...state, ...change };
    remembered.set(id, next);
    setState(next);
  };
  const section = sectionOf(quiz);
  const subs = subsOf(id).sort(byRoll);
  const pass = settings().passPercent;
  const stats = quizStats(quiz, subs, pass);
  const waiting = checkQueue(id);
  const ready = keyComplete(quiz);
  const listed = section.roster.filter((r) => subs.some((s) => matches(r, s))).length;

  const review = (sheet: string, queue?: string[]) => nav.open({ name: 'review', id: sheet, queue });

  const deleteQuiz = async () => {
    if (!(await confirmSheet(`Delete ${quiz.title}?`, `Its ${plural(subs.length, 'marked sheet')} will be removed too.`, 'Delete quiz'))) return;
    nav.back();
    setTimeout(() => removeQuiz(id), 360);
  };

  const duplicate = () =>
    actions(
      'Copy to which class?',
      db.sections.map((s) => ({
        label: s.name,
        detail: s.id === section.id ? 'This class' : 'Same questions and key',
        run: () => {
          const copy = { ...quiz, id: newId(), sectionId: s.id, title: s.id === section.id ? `${quiz.title} copy` : quiz.title, key: [...quiz.key] };
          update((d) => d.quizzes.push(copy));
          showToast(`Copied to ${s.name}`, { label: 'Open', run: () => nav.tab('classes', { name: 'section', id: s.id }, { name: 'quiz', id: copy.id }) });
        },
      })),
    );

  const summary = async () => {
    const lines = [`${quiz.title}, ${section.name}`, `${plural(stats.complete, 'finished sheet')} of ${stats.sheets}`];
    if (stats.average !== null)
      lines.push(`Average ${Math.round(stats.average)}%, highest ${Math.round(stats.highest!)}%, lowest ${Math.round(stats.lowest!)}%`, `${stats.passed} of ${stats.complete} passed`);
    try {
      showToast(await shareText(lines.join('\n')));
    } catch (e) {
      showToast(`Could not share: ${(e as Error).message}`);
    }
  };

  const menu = () =>
    actions(quiz.title, [
      { label: 'Export marks', detail: 'Spreadsheet file', icon: 'share', run: () => exportCsv(`${section.name} ${quiz.title}.csv`, quizCsv(db, quiz)) },
      { label: 'Share summary', icon: 'chart', run: summary },
      { label: 'Add a sheet by hand', icon: 'plus', run: () => review(addByHand(quiz)) },
      { label: 'Quiz settings', icon: 'edit', run: () => openQuizForm(nav, { quiz }) },
      { label: 'Copy this quiz', icon: 'copy', run: duplicate },
      { label: 'Delete quiz', icon: 'trash', danger: true, run: deleteQuiz },
    ]);

  return (
    <Screen
      title={quiz.title}
      subtitle={`${section.name}, ${niceDate(quiz.date)}`}
      backLabel={section.name.length > 11 ? 'Back' : section.name}
      action={<NavButton icon="more" label="Quiz options" onClick={menu} />}
      footer={
        <div class="pair">
          {waiting.length > 0 && (
            <button class="btn plain" onClick={() => (haptic(), review(waiting[0], waiting))}>
              Check {waiting.length}
            </button>
          )}
          <button class="btn primary" onClick={() => (haptic('bump'), openScan(nav, id))}>
            <Icon name="scan" size={20} />
            Scan sheets
          </button>
        </div>
      }
    >
      <div class="summary" style={{ background: sectionColor(section) }}>
        <Ring percent={stats.average} size={96} stroke={10} tone="light">
          <b>{stats.average === null ? '–' : `${Math.round(stats.average)}%`}</b>
          <small>average</small>
        </Ring>
        <dl>
          <div>
            <dt>Marked</dt>
            {/* Sheets from people who are not on the class list are shown separately. */}
            <dd>{section.roster.length ? `${listed} of ${section.roster.length}${stats.sheets > listed ? `, ${stats.sheets - listed} unmatched` : ''}` : stats.sheets}</dd>
          </div>
          <div>
            <dt>Passed</dt>
            <dd>{stats.complete ? `${stats.passed} of ${stats.complete}` : '–'}</dd>
          </div>
          <div>
            <dt>Highest</dt>
            <dd>{stats.highest === null ? '–' : `${Math.round(stats.highest)}%`}</dd>
          </div>
        </dl>
      </div>

      {!ready && (
        <button class="notice" onClick={() => nav.open({ name: 'key', id })}>
          <Icon name="key" size={18} />
          Set the answer key to see scores. {quiz.key.filter(Boolean).length} of {quiz.questions} set.
        </button>
      )}

      <Segmented
        options={[
          { value: 'results', label: 'Results' },
          { value: 'questions', label: 'Questions' },
          { value: 'key', label: 'Key' },
        ]}
        value={state.view}
        onChange={(view) => set({ view })}
      />
      <Pager index={VIEWS.indexOf(state.view)} onIndex={(i) => (haptic(), set({ view: VIEWS[i] }))}>
        {[
          <Results quiz={quiz} section={section} subs={subs} filter={state.filter} sort={state.sort} query={query} setQuery={setQuery} set={set} />,
          <Questions quiz={quiz} subs={subs} />,
          <KeyView quiz={quiz} />,
        ]}
      </Pager>
    </Screen>
  );
}

function Results(props: {
  quiz: Quiz;
  section: Section;
  subs: Submission[];
  filter: Filter;
  sort: Sort;
  query: string;
  setQuery: (q: string) => void;
  set: (change: { filter?: Filter; sort?: Sort }) => void;
}) {
  const nav = useNav();
  const { quiz, section, subs, filter, sort, query } = props;
  const pass = settings().passPercent;
  const missing = section.roster.filter((r) => !subs.some((s) => matches(r, s))).sort(byRoll);

  if (!subs.length && filter !== 'missing')
    return (
      <Empty icon="scan" title="No sheets yet" text="Tap Scan sheets and photograph the whole stack. Names and answers are read for you.">
        {missing.length > 0 && <button class="btn plain" onClick={() => props.set({ filter: 'missing' })}>Show the class list</button>}
      </Empty>
    );

  const is: Record<Exclude<Filter, 'missing'>, (s: Submission) => boolean> = {
    all: () => true,
    check: (s) => needsCheck(s, quiz, section),
    passed: (s) => (percent(quiz, s) ?? -1) >= pass,
    failed: (s) => {
      const p = percent(quiz, s);
      return p !== null && p < pass;
    },
  };
  const q = query.trim().toLowerCase();
  const found = (p: { name: string; roll: string }) => `${p.name} ${p.roll}`.toLowerCase().includes(q);
  const value = (s: Submission) => provisional(quiz, s)?.value ?? -1;
  const list =
    filter === 'missing'
      ? []
      : subs.filter((s) => is[filter](s) && found(s)).sort((a, b) =>
          sort === 'name' ? a.name.localeCompare(b.name) : sort === 'high' ? value(b) - value(a) : sort === 'low' ? value(a) - value(b) : byRoll(a, b),
        );

  const remove = (s: Submission) => {
    const undo = removeWithUndo(s.id);
    if (undo) showToast('Sheet deleted', { label: 'Undo', run: undo.undo }, undo.commit);
  };

  return (
    <>
      <div class="tools">
        <Search value={query} placeholder="Search name or roll" onChange={props.setQuery} />
        <button
          class="round"
          aria-label={`Sort order: ${SORTS[sort]}`}
          onClick={() =>
            actions(
              'Sort by',
              (Object.keys(SORTS) as Sort[]).map((k) => ({ label: SORTS[k], selected: k === sort, run: () => props.set({ sort: k }) })),
            )
          }
        >
          <Icon name="sort" size={20} />
        </button>
      </div>
      <Chips
        options={[
          { value: 'all', label: 'All', count: subs.length },
          { value: 'check', label: 'To check', count: subs.filter(is.check).length },
          { value: 'passed', label: 'Passed', count: subs.filter(is.passed).length },
          { value: 'failed', label: 'Failed', count: subs.filter(is.failed).length },
          { value: 'missing', label: 'Missing', count: missing.length },
        ]}
        value={filter}
        onChange={(f) => props.set({ filter: f })}
      />
      {filter === 'missing' ? (
        <div class="group">
          {missing.filter(found).map((r) => (
            <button
              key={r.roll + r.name}
              class="row"
              onClick={() =>
                actions(r.name, [
                  { label: 'Scan their sheet', icon: 'scan', run: () => openScan(nav, quiz.id) },
                  { label: 'Enter marks by hand', icon: 'edit', run: () => nav.open({ name: 'review', id: addByHand(quiz, r) }) },
                ])
              }
            >
              <Avatar name={r.name} />
              <span class="row-main">
                <span>{r.name}</span>
                <small>{r.roll}</small>
              </span>
              <Icon name="plus" size={18} />
            </button>
          ))}
        </div>
      ) : (
        <div class="group">
          {list.map((s) => {
            const score = provisional(quiz, s);
            const problems = issues(s, subs, section);
            if (quiz.partBMax > 0 && s.partB === null) problems.push('Written marks missing');
            const p = percent(quiz, s);
            return (
              <SwipeRow key={s.id} onDelete={() => remove(s)}>
                <button class="row" onClick={() => nav.open({ name: 'review', id: s.id, queue: list.map((x) => x.id) })}>
                  <Avatar name={s.name} />
                  <span class="row-main">
                    <span>{s.name || 'Name not read'}</span>
                    {problems.length ? <small class="warn">{problems.join(', ')}</small> : <small>{s.roll}</small>}
                  </span>
                  <span class={`score ${p !== null && p < pass ? 'low' : ''} ${score?.partial ? 'partial' : ''}`}>
                    {score ? (
                      <>
                        {formatMark(score.value)}
                        <small>/{formatMark(score.partial ? score.max : totalMax(quiz))}</small>
                      </>
                    ) : (
                      '–'
                    )}
                  </span>
                </button>
              </SwipeRow>
            );
          })}
        </div>
      )}
      {(filter === 'missing' ? !missing.filter(found).length : !list.length) && (
        <p class="muted center">
          {q ? `Nothing matches “${query}”.` : filter === 'check' ? 'Nothing left to check.' : filter === 'missing' ? 'Everyone on the class list has a sheet.' : 'No sheets in this group.'}
        </p>
      )}
    </>
  );
}

function Questions({ quiz, subs }: { quiz: Quiz; subs: Submission[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const [order, setOrder] = useState<'number' | 'hard'>('number');
  if (!subs.length || !keyComplete(quiz))
    return <Empty icon="chart" title="No question results yet" text="Set the answer key and scan sheets to see which questions were hard." />;
  const stats = questionStats(quiz, subs);
  if (order === 'hard') stats.sort((a, b) => a.correct - b.correct);
  const everyone = 'ABCDE'.slice(0, quiz.options);

  const acceptAll = (q: number) => {
    const before = quiz.key[q];
    haptic('success');
    update(() => (quiz.key = quiz.key.map((k, i) => (i === q ? everyone : k))));
    showToast(`Question ${q + 1} accepts any letter`, { label: 'Undo', run: () => update(() => (quiz.key = quiz.key.map((k, i) => (i === q ? before : k)))) });
  };

  return (
    <>
      <div class="panel">
        <h2>How scores spread</h2>
        <Histogram bins={quizStats(quiz, subs, settings().passPercent).bins} passPercent={settings().passPercent} />
      </div>
      <p class="muted">Share of the class that got each question right.</p>
      <Chips options={[{ value: 'number', label: 'In order' }, { value: 'hard', label: 'Hardest first' }]} value={order} onChange={setOrder} />
      <div class="group">
        {stats.map((s, i) => (
          <div key={s.q} class={`question ${open === s.q ? 'open' : ''}`}>
            <button class="row" aria-expanded={open === s.q} onClick={() => (haptic(), setOpen(open === s.q ? null : s.q))}>
              <span class="num">{s.q + 1}</span>
              <span class="row-main">
                <Bar percent={s.correct} tone={s.correct < 40 ? 'bad' : s.correct < 70 ? 'fair' : 'good'} delay={i * 20} />
              </span>
              <span class="pct">{Math.round(s.correct)}%</span>
              <Icon name="down" size={16} />
            </button>
            <div class="fold">
              <div>
                  <div class="spread">
                    {[...everyone, ''].map((letter) => (
                      <div key={letter} class={letter && s.key.includes(letter) ? 'correct' : ''}>
                        <span>{letter || 'Blank'}</span>
                        <Bar percent={((s.counts[letter] ?? 0) / subs.length) * 100} tone={letter && s.key.includes(letter) ? 'good' : 'soft'} />
                        <b>{s.counts[letter] ?? 0}</b>
                      </div>
                    ))}
                    {s.key !== everyone && (
                      <button class="btn plain" onClick={() => acceptAll(s.q)}>Accept any letter for this question</button>
                    )}
                  </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function KeyView({ quiz }: { quiz: Quiz }) {
  const nav = useNav();
  return (
    <>
      <ol class="keygrid">
        {Array.from({ length: quiz.questions }, (_, i) => (
          <li key={i} class={quiz.key[i] ? '' : 'unset'}>
            <small>{i + 1}</small>
            <b>{quiz.key[i] ? [...quiz.key[i]].join(' ') : '?'}</b>
          </li>
        ))}
      </ol>
      <button class="btn plain" onClick={() => nav.open({ name: 'key', id: quiz.id })}>
        <Icon name="edit" size={18} />
        {quiz.key.some(Boolean) ? 'Edit answer key' : 'Set answer key'}
      </button>
      <button
        class="btn plain"
        onClick={() =>
          openSheet('How marking works', () => (
            <p class="muted">
              Each box is worth {formatMark(quiz.marksPerQuestion)}. A blank or unreadable box scores nothing.
              {quiz.partBMax > 0 && ` The written part is out of ${formatMark(quiz.partBMax)} and you enter it on each sheet.`}
            </p>
          ))
        }
      >
        <Icon name="help" size={18} />
        How marking works
      </button>
    </>
  );
}
