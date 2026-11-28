/** Every quiz in every class, newest first. */
import { useState } from 'preact/hooks';
import { haptic } from '../device';
import { db } from '../store';
import { openClassForm, openQuizForm } from './forms';
import { useNav } from './nav';
import { Empty, NavButton, Ring, Screen, Search } from './parts';
import { checkQueue, plural, quizAverage, sectionOf, subsOf } from './queries';
import { loadSample } from './sampleActions';
import { niceDate } from './theme';

export function Quizzes() {
  const nav = useNav();
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const all = db.quizzes.filter((x) => sectionOf(x)).sort((a, b) => b.date.localeCompare(a.date) || b.title.localeCompare(a.title, undefined, { numeric: true }));
  const list = all.filter((x) => `${x.title} ${sectionOf(x).name}`.toLowerCase().includes(q));

  return (
    <Screen root title="Quizzes" action={db.sections.length > 0 ? <NavButton icon="plus" label="New quiz" onClick={() => openQuizForm(nav)} /> : undefined}>
      {db.sections.length === 0 ? (
        <Empty icon="file" title="No quizzes yet" text="Create a class first, then make a quiz for it.">
          <button class="btn primary" onClick={() => openClassForm(nav)}>New class</button>
          <button class="btn plain" onClick={loadSample}>Try it with sample data</button>
        </Empty>
      ) : all.length === 0 ? (
        <Empty icon="file" title="No quizzes yet" text="Make a quiz, set its answer key, then scan the answer sheets.">
          <button class="btn primary" onClick={() => openQuizForm(nav)}>New quiz</button>
        </Empty>
      ) : (
        <>
          {all.length > 6 && <Search value={query} placeholder="Search quizzes and classes" onChange={setQuery} />}
          <div class="group">
            {list.map((quiz) => {
              const average = quizAverage(quiz);
              const waiting = checkQueue(quiz.id).length;
              return (
                <button key={quiz.id} class="row" onClick={() => (haptic(), nav.open({ name: 'quiz', id: quiz.id }))}>
                  <Ring percent={average} size={46} stroke={5}>
                    <b>{average === null ? '–' : Math.round(average)}</b>
                  </Ring>
                  <span class="row-main">
                    <span>{quiz.title}</span>
                    <small>
                      {sectionOf(quiz).name}, {niceDate(quiz.date)}
                    </small>
                  </span>
                  {waiting ? <em class="tag warn">{waiting} to check</em> : <em class="tag">{plural(subsOf(quiz.id).length, 'sheet')}</em>}
                </button>
              );
            })}
          </div>
          {!list.length && <p class="muted center">Nothing matches “{query}”.</p>}
        </>
      )}
    </Screen>
  );
}
