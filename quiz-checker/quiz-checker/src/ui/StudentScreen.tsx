import { useState } from 'preact/hooks';
import { matches, totalMax } from '../core/grade';
import { inRoster, notSent } from '../core/online';
import { history, mean, provisional, ranking } from '../core/stats';
import { shareText } from '../share';
import { db, settings } from '../store';
import { Trend } from './charts';
import { openStudentForm } from './forms';
import { Icon } from './icons';
import { useNav } from './nav';
import { actions, showToast } from './overlay';
import { Empty, formatMark, NavButton, Screen } from './parts';
import { addByHand, plural } from './queries';
import { scanFor } from './ScanFlow';
import { removeStudent } from './SectionScreen';
import { niceDate } from './theme';
import type { Quiz } from '../types';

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

  const withoutSheet = (quiz: Quiz) => {
    if (!quiz.online || quiz.online.gone)
      return actions(`${quiz.title}: no sheet`, [
        { label: 'Enter marks by hand', icon: 'edit', run: () => nav.open({ name: 'review', id: addByHand(quiz, student) }) },
      ]);
    // The class page takes a sheet only with its picture.
    const there = notSent(db, quiz).find((s) => inRoster(section, s) === student);
    if (!there) return showToast('This student is not on the class page’s list for this quiz.');
    actions(`${quiz.title}: no sheet`, [{ label: 'Scan their sheet', icon: 'scan', run: () => scanFor(nav, quiz, there) }]);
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
          <span>of {plural(results.length, 'quiz', 'quizzes')}</span>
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
                  onClick={() => (sub ? nav.open({ name: 'review', id: sub.id }) : withoutSheet(quiz))}
                >
                  <span class="row-main">
                    <span>{quiz.title}</span>
                    <small>
                      {niceDate(quiz.date)}
                      {!sub
                        ? ', no sheet'
                        : sub.web?.needs.includes('reading')
                          ? ', waiting to be read'
                          : sub.web?.needs.includes('check')
                            ? ', to check on the class page'
                            : !score
                              ? ', set the answer key'
                              : score.partial
                                ? ', written marks missing'
                                : ''}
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
