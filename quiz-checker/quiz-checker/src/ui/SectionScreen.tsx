import { useState } from 'preact/hooks';
import { byRoll, gradebookCsv, totalMax, totalScore } from '../core/grade';
import { history, mean, percent } from '../core/stats';
import { haptic } from '../device';
import { db, removeQuiz, removeSection, settings, update } from '../store';
import type { Section, Student } from '../types';
import { openClassForm, openQuizForm, openRosterForm, openStudentForm } from './forms';
import { Icon } from './icons';
import { useNav } from './nav';
import { actions, confirmSheet, showToast } from './overlay';
import { Avatar, Chips, Empty, formatMark, NavButton, Pager, Ring, Screen, Search, Segmented, SwipeRow } from './parts';
import { checkQueue, exportCsv, plural, quizAverage, quizzesOf, subsOf } from './queries';
import { niceDate } from './theme';

type View = 'quizzes' | 'students' | 'grades';
const VIEWS: View[] = ['quizzes', 'students', 'grades'];

const exportBook = (section: Section) => exportCsv(`${section.name} gradebook.csv`, gradebookCsv(db, section));

export function removeStudent(section: Section, student: Student) {
  const at = section.roster.indexOf(student);
  if (at < 0) return;
  update(() => section.roster.splice(at, 1));
  showToast(`${student.name} removed from the class`, { label: 'Undo', run: () => update(() => section.roster.splice(at, 0, student)) });
}

export function SectionScreen({ id }: { id: string }) {
  const nav = useNav();
  const section = db.sections.find((s) => s.id === id);
  const [view, setView] = useState<View>('quizzes');
  const [query, setQuery] = useState('');
  if (!section) return <Screen title="Class removed" backLabel="Back">{null}</Screen>;
  const quizzes = quizzesOf(id);

  const deleteClass = async () => {
    const note = quizzes.some((q) => q.online && !q.online.gone) ? ' The class page keeps its own copies of the quizzes sent to it.' : '';
    const ok = await confirmSheet(`Delete ${section.name}?`, `Its students, quizzes, marks and scanned pages are removed from this phone.${note}`, 'Delete class');
    if (!ok) return;
    nav.back();
    setTimeout(() => removeSection(id), 360);
  };
  const deleteQuiz = async (quizId: string, title: string) => {
    const online = quizzes.find((q) => q.id === quizId)?.online;
    const note = online && !online.gone ? ' The class page keeps its own copy.' : '';
    if (await confirmSheet(`Delete ${title}?`, `Its ${plural(subsOf(quizId).length, 'marked sheet')} will be removed from this phone.${note}`, 'Delete quiz')) removeQuiz(quizId);
  };

  const menu = () =>
    actions(section.name, [
      { label: 'Edit name and colour', icon: 'edit', run: () => openClassForm(nav, section) },
      { label: 'Paste class list', icon: 'copy', run: () => openRosterForm(section) },
      { label: 'Export gradebook', detail: 'Spreadsheet file', icon: 'share', run: () => exportBook(section) },
      { label: 'Delete class', icon: 'trash', danger: true, run: deleteClass },
    ]);

  const footer = {
    quizzes: <button class="btn primary" onClick={() => openQuizForm(nav, { sectionId: id })}><Icon name="plus" size={20} />New quiz</button>,
    students: <button class="btn primary" onClick={() => openStudentForm(section)}><Icon name="plus" size={20} />Add student</button>,
    grades: <button class="btn primary" onClick={() => exportBook(section)}><Icon name="share" size={20} />Export gradebook</button>,
  }[view];

  const q = query.trim().toLowerCase();
  const students = [...section.roster].sort(byRoll).filter((r) => `${r.name} ${r.roll}`.toLowerCase().includes(q));

  return (
    <Screen
      title={section.name}
      subtitle={`${plural(section.roster.length, 'student')}, ${plural(quizzes.length, 'quiz', 'quizzes')}`}
      backLabel="Classes"
      action={<NavButton icon="more" label="Class options" onClick={menu} />}
      footer={footer}
    >
      <Segmented
        options={[
          { value: 'quizzes', label: 'Quizzes' },
          { value: 'students', label: 'Students' },
          { value: 'grades', label: 'Gradebook' },
        ]}
        value={view}
        onChange={setView}
      />
      <Pager index={VIEWS.indexOf(view)} onIndex={(i) => (haptic(), setView(VIEWS[i]))}>
        {[
          quizzes.length === 0 ? (
            <Empty icon="file" title="No quizzes yet" text="Make a quiz, set its answer key, then scan the sheets." />
          ) : (
            <div class="group">
              {quizzes.map((quiz) => {
                const average = quizAverage(quiz);
                const waiting = checkQueue(quiz.id).length;
                return (
                  <SwipeRow key={quiz.id} onDelete={() => deleteQuiz(quiz.id, quiz.title)}>
                    <button class="row" onClick={() => nav.open({ name: 'quiz', id: quiz.id })}>
                      <Ring percent={average} size={48} stroke={5}>
                        <b>{average === null ? '–' : Math.round(average)}</b>
                      </Ring>
                      <span class="row-main">
                        <span>{quiz.title}</span>
                        <small>{niceDate(quiz.date)}, {plural(subsOf(quiz.id).length, 'sheet')}</small>
                      </span>
                      {waiting > 0 && <em class="tag warn">{waiting}</em>}
                      <Icon name="next" size={16} />
                    </button>
                  </SwipeRow>
                );
              })}
            </div>
          ),
          section.roster.length === 0 ? (
            <Empty icon="user" title="No students yet" text="With a class list, names on scanned sheets are matched automatically.">
              <button class="btn plain" onClick={() => openRosterForm(section)}>Paste class list</button>
            </Empty>
          ) : (
            <>
              <Search value={query} placeholder="Search students" onChange={setQuery} />
              <div class="group">
                {students.map((student) => {
                  const average = mean(history(db, section, student).map((h) => h.percent).filter((p): p is number => p !== null));
                  return (
                    <SwipeRow key={student.roll + student.name} label="Remove" onDelete={() => removeStudent(section, student)}>
                      <button class="row" onClick={() => nav.open({ name: 'student', id, roll: student.roll, student: student.name })}>
                        <Avatar name={student.name} />
                        <span class="row-main">
                          <span>{student.name}</span>
                          <small>{student.roll || 'No roll number'}</small>
                        </span>
                        {average !== null && <span class={`score ${average < settings().passPercent ? 'low' : ''}`}>{Math.round(average)}%</span>}
                        <Icon name="next" size={16} />
                      </button>
                    </SwipeRow>
                  );
                })}
              </div>
              {students.length === 0 && <p class="muted center">No student matches “{query}”.</p>}
              <p class="hint">Swipe a student left to remove them.</p>
            </>
          ),
          <Gradebook section={section} />,
        ]}
      </Pager>
    </Screen>
  );
}

function Gradebook({ section }: { section: Section }) {
  const nav = useNav();
  const [order, setOrder] = useState<'roll' | 'top'>('roll');
  const quizzes = quizzesOf(section.id).reverse();
  if (!quizzes.length || !section.roster.length)
    return <Empty icon="chart" title="Nothing to show yet" text="The gradebook fills in once the class has students and quizzes." />;
  const rows = section.roster.map((student) => {
    const results = history(db, section, student);
    return { student, results, average: mean(results.map((r) => r.percent).filter((p): p is number => p !== null)) };
  });
  rows.sort((a, b) => (order === 'top' ? (b.average ?? -1) - (a.average ?? -1) : byRoll(a.student, b.student)));
  const pass = settings().passPercent;
  return (
    <>
      <Chips options={[{ value: 'roll', label: 'By roll number' }, { value: 'top', label: 'Highest first' }]} value={order} onChange={setOrder} />
      <div class="book" data-noswipe>
        <table>
          <thead>
            <tr>
              <th>Student</th>
              <th>Avg</th>
              {quizzes.map((q) => (
                <th key={q.id}>
                  <button onClick={() => nav.open({ name: 'quiz', id: q.id })}>
                    {q.title}
                    <small>/{formatMark(totalMax(q))}</small>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ student, results, average }) => (
              <tr key={student.roll + student.name}>
                <th>
                  <button onClick={() => nav.open({ name: 'student', id: section.id, roll: student.roll, student: student.name })}>
                    {student.name}
                    <small>{student.roll}</small>
                  </button>
                </th>
                <td class={average !== null && average < pass ? 'low' : 'avg'}>{average === null ? '–' : `${Math.round(average)}%`}</td>
                {quizzes.map((quiz) => {
                  // history() runs oldest first, the same order as these columns, but match by id to be safe.
                  const sub = results.find((r) => r.quiz.id === quiz.id)?.sub;
                  const p = sub ? percent(quiz, sub) : null;
                  return (
                    <td key={quiz.id} class={p !== null && p < pass ? 'low' : ''}>
                      {sub ? (
                        <button onClick={() => nav.open({ name: 'review', id: sub.id })}>{p === null ? '…' : formatMark(totalScore(quiz, sub))}</button>
                      ) : (
                        <span class="muted">–</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p class="hint">A dash means no sheet. Dots mean the key or written marks are still missing.</p>
    </>
  );
}
