import { useState } from 'preact/hooks';
import { matches, totalMax } from '../core/grade';
import { history, mean, provisional, ranking } from '../core/stats';
import { shareText } from '../share';
import { db, settings } from '../store';
import { Trend } from './charts';
import { openStudentForm } from './forms';
import { Icon } from './icons';
import { useNav } from './nav';
import { actions, showToast } from './overlay';
import { Empty, formatMark, NavButton, Screen } from './parts';
import { addByHand } from './queries';
import { removeStudent } from './SectionScreen';
import { niceDate } from './theme';

export function StudentScreen({ id, roll, name }: { id: string; roll: string; name: string }) {
  const nav = useNav();
  const section = db.sections.find((s) => s.id === id);
  // Keep hold of the record itself, so editing the name does not lose it.
  const [student] = useState(() => section?.roster.find((r) => matches(r, { roll, name })) ?? { roll, name });
  if (!section) return <Screen title="Class removed">{null}</Screen>;
  const results = history(db, section, student);
  const done = results.filter((r) => r.percent !== null);
  const average = mean(done.map((r) => r.percent!));
  const ranked = ranking(db, section).filter((r) => r.average !== null);
  const place = ranked.findIndex((r) => r.student === student) + 1;
  const pass = settings().passPercent;

  const share = async () => {
    const lines = results.map((r) => {
      const score = r.sub && provisional(r.quiz, r.sub);
      return `${r.quiz.title}: ${!r.sub ? 'no sheet' : !score || score.partial ? 'not finished' : `${formatMark(score.value)}/${formatMark(score.max)}`}`;
    });
    const head = `${student.name}${student.roll ? ` (${student.roll})` : ''}, ${section.name}`;
    try {
      showToast(await shareText([head, ...lines, average === null ? '' : `Average: ${Math.round(average)}%`].filter(Boolean).join('\n')));
    } catch (e) {
      showToast(`Could not share: ${(e as Error).message}`);
    }
  };

  const menu = () =>
    actions(student.name, [
      { label: 'Share marks', icon: 'share', run: share },
      { label: 'Edit student', icon: 'edit', run: () => openStudentForm(section, student) },
      {
        label: 'Remove from class',
        detail: 'Scanned sheets are kept',
        icon: 'trash',
        danger: true,
        run: () => {
          nav.back();
          setTimeout(() => removeStudent(section, student), 360);
        },
      },
    ]);

  return (
    <Screen
      title={student.name}
      subtitle={[student.roll, section.name].filter(Boolean).join(', ')}
      action={section.roster.includes(student) ? <NavButton icon="more" label="Student options" onClick={menu} /> : undefined}
    >
      <div class="stats">
        <div class="stat">
          <b class={average !== null && average < pass ? 'low' : ''}>{average === null ? '–' : `${Math.round(average)}%`}</b>
          <span>Average</span>
        </div>
        <div class="stat">
          <b>{place || '–'}</b>
          <span>{place ? `rank of ${ranked.length}` : 'Rank'}</span>
        </div>
        <div class="stat">
          <b>{results.filter((r) => r.sub).length}</b>
          <span>of {results.length} quizzes</span>
        </div>
      </div>
      {done.length > 0 && (
        <div class="panel">
          <h2>Progress</h2>
          <Trend points={done.map((r) => ({ label: niceDate(r.quiz.date), value: r.percent! }))} passPercent={pass} />
        </div>
      )}
      {results.length === 0 ? (
        <Empty icon="file" title="No quizzes yet" text="Marks appear here after the class has a quiz." />
      ) : (
        <>
          <h2 class="heading">Quizzes</h2>
          <div class="group">
            {[...results].reverse().map(({ quiz, sub, percent }) => {
              const score = sub && provisional(quiz, sub);
              return (
                <button
                  key={quiz.id}
                  class="row"
                  onClick={() =>
                    sub
                      ? nav.open({ name: 'review', id: sub.id })
                      : actions(`${quiz.title}: no sheet`, [
                          { label: 'Enter marks by hand', icon: 'edit', run: () => nav.open({ name: 'review', id: addByHand(quiz, student) }) },
                        ])
                  }
                >
                  <span class="row-main">
                    <span>{quiz.title}</span>
                    <small>
                      {niceDate(quiz.date)}
                      {!sub ? ', no sheet' : !score ? ', set the answer key' : score.partial ? ', written marks missing' : ''}
                    </small>
                  </span>
                  <span class={`score ${percent !== null && percent < pass ? 'low' : ''}`}>
                    {score ? `${formatMark(score.value)}/${formatMark(score.partial ? score.max : totalMax(quiz))}` : '–'}
                  </span>
                  <Icon name="next" size={16} />
                </button>
              );
            })}
          </div>
        </>
      )}
    </Screen>
  );
}
