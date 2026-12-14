/** Sheets for creating and editing classes, quizzes and students. */
import { useState } from 'preact/hooks';
import { haptic } from '../device';
import { normalise, parseRoster } from '../core/names';
import { db, newId, settings, update } from '../store';
import type { Quiz, Section, Student } from '../types';
import { Icon } from './icons';
import type { Nav } from './nav';
import { openSheet, showToast } from './overlay';
import { Field, Segmented, Stepper } from './parts';
import { COLORS, today } from './theme';

function ClassForm({ section, nav, close }: { section?: Section; nav?: Nav; close: () => void }) {
  const used = new Set(db.sections.map((s) => s.color));
  const [name, setName] = useState(section?.name ?? '');
  const [color, setColor] = useState(section?.color ?? Object.keys(COLORS).find((c) => !used.has(c)) ?? 'indigo');
  const save = (e: Event) => {
    e.preventDefault();
    if (!name.trim()) return;
    haptic('success');
    close();
    if (section) return void update(() => Object.assign(section, { name: name.trim(), color }));
    const id = newId();
    update((d) => d.sections.push({ id, name: name.trim(), color, roster: [] }));
    nav?.tab('classes', { name: 'section', id });
  };
  return (
    <form onSubmit={save}>
      <Field label="Class or section name">
        <input value={name} placeholder="BSCS 5C" onInput={(e) => setName(e.currentTarget.value)} />
      </Field>
      <div class="swatches" role="radiogroup" aria-label="Colour">
        {Object.entries(COLORS).map(([key, value]) => (
          <button type="button" key={key} role="radio" aria-checked={key === color} aria-label={key} style={{ background: value }} onClick={() => (haptic(), setColor(key))}>
            {key === color && <Icon name="check" size={20} />}
          </button>
        ))}
      </div>
      <button class="btn primary" disabled={!name.trim()}>{section ? 'Save class' : 'Create class'}</button>
    </form>
  );
}

export const openClassForm = (nav?: Nav, section?: Section) =>
  openSheet(section ? 'Edit class' : 'New class', (close) => <ClassForm section={section} nav={nav} close={close} />);

function QuizForm({ quiz, sectionId, nav, close }: { quiz?: Quiz; sectionId?: string; nav?: Nav; close: () => void }) {
  const base = quiz ?? settings();
  const [section, setSection] = useState(quiz?.sectionId ?? sectionId ?? db.sections[0]?.id);
  const [title, setTitle] = useState(quiz?.title ?? `Quiz ${db.quizzes.filter((q) => q.sectionId === (sectionId ?? db.sections[0]?.id)).length + 1}`);
  const [date, setDate] = useState(quiz?.date ?? today());
  const [questions, setQuestions] = useState(base.questions);
  const [options, setOptions] = useState(String(base.options));
  const [marks, setMarks] = useState(base.marksPerQuestion);
  const [partB, setPartB] = useState(base.partBMax);
  const [weight, setWeight] = useState(quiz?.weight ?? 0);
  const [everyQuiz, setEveryQuiz] = useState(false);
  const valid = !!title.trim() && !!section;
  const total = Math.round((questions * marks + partB) * 100) / 100;
  const counts = weight > 0 ? weight : total;

  const save = (e: Event) => {
    e.preventDefault();
    if (!valid) return;
    haptic('success');
    close();
    const values = { title: title.trim(), date, questions, options: Number(options), marksPerQuestion: marks, partBMax: partB, weight: weight > 0 ? weight : undefined };
    if (quiz) {
      update((d) => {
        Object.assign(quiz, values);
        if (values.weight === undefined) delete quiz.weight;
        if (everyQuiz) for (const other of d.quizzes) if (other.sectionId === quiz.sectionId) other.weight = values.weight;
        quiz.key = Array.from({ length: questions }, (_, i) =>
          [...(quiz.key[i] ?? '')].filter((c) => 'ABCDE'.indexOf(c) < values.options).join(''),
        );
        for (const s of d.submissions.filter((x) => x.quizId === quiz.id)) {
          while (s.answers.length < questions) s.answers.push({ letter: '', check: true });
          if (s.partB !== null) s.partB = partB ? Math.min(s.partB, partB) : null;
        }
      });
    } else {
      const id = newId();
      update((d) => d.quizzes.push({ id, sectionId: section!, key: Array(questions).fill(''), ...values }));
      nav?.tab('classes', { name: 'section', id: section! }, { name: 'quiz', id });
    }
  };

  return (
    <form onSubmit={save}>
      <Field label="Quiz name">
        <input value={title} onInput={(e) => setTitle(e.currentTarget.value)} onFocus={(e) => e.currentTarget.select()} />
      </Field>
      <div class="two">
        {!quiz && !sectionId && (
          <Field label="Class">
            <select value={section} onChange={(e) => setSection(e.currentTarget.value)}>
              {db.sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="Date">
          <input type="date" value={date} onInput={(e) => setDate(e.currentTarget.value)} />
        </Field>
      </div>
      <div class="group">
        <div class="row static">
          <span class="row-main">Answer boxes</span>
          <Stepper label="Answer boxes" value={questions} min={1} max={100} onChange={setQuestions} />
        </div>
        <div class="row static">
          <span class="row-main">Marks per box</span>
          <Stepper label="Marks per box" value={marks} min={0.5} max={10} step={0.5} onChange={setMarks} />
        </div>
        <div class="row static">
          <span class="row-main">
            <span>Written part</span>
            <small>Marked by you, 0 for none</small>
          </span>
          <Stepper label="Written part marks" value={partB} min={0} max={100} onChange={setPartB} />
        </div>
        <div class="row static">
          <span class="row-main">
            <span>Counts for</span>
            <small>{weight > 0 ? `Marks are scaled from ${total} to ${weight}` : `Marks as marked, out of ${total}`}</small>
          </span>
          <Stepper label="Counts for marks" value={weight} min={0} max={1000} step={0.5} onChange={setWeight} />
        </div>
        {quiz && (
          <label class="row static">
            <span class="row-main">
              <span>Use for every quiz in this class</span>
              <small>{weight > 0 ? `Each quiz will count for ${weight}` : 'Each quiz will count as marked'}</small>
            </span>
            <input type="checkbox" checked={everyQuiz} onChange={(e) => setEveryQuiz(e.currentTarget.checked)} />
          </label>
        )}
      </div>
      <Segmented options={[{ value: '4', label: 'Choices A to D' }, { value: '5', label: 'A to E' }]} value={options} onChange={setOptions} />
      <button class="btn primary" disabled={!valid}>{quiz ? 'Save quiz' : `Create quiz, out of ${counts}`}</button>
    </form>
  );
}

export const openQuizForm = (nav?: Nav, options: { quiz?: Quiz; sectionId?: string } = {}) =>
  openSheet(options.quiz ? 'Quiz settings' : 'New quiz', (close) => <QuizForm {...options} nav={nav} close={close} />);

function StudentForm({ section, student, close, saved }: { section: Section; student?: Student; close: () => void; saved?: (s: Student) => void }) {
  const [name, setName] = useState(student?.name ?? '');
  const [roll, setRoll] = useState(student?.roll ?? '');
  const taken = !!roll.trim() && section.roster.some((r) => r !== student && normalise(r.roll) === normalise(roll));
  const save = (e: Event) => {
    e.preventDefault();
    if (!name.trim() || taken) return;
    haptic('success');
    close();
    const next = { name: name.trim(), roll: roll.trim() };
    update((d) => {
      if (!student) return void section.roster.push(next);
      // Keep this student's marked sheets attached to the new details.
      const quizzes = new Set(d.quizzes.filter((q) => q.sectionId === section.id).map((q) => q.id));
      for (const s of d.submissions)
        if (quizzes.has(s.quizId) && (student.roll ? normalise(s.roll) === normalise(student.roll) : normalise(s.name) === normalise(student.name)))
          Object.assign(s, next);
      Object.assign(student, next);
    });
    saved?.(next);
  };
  return (
    <form onSubmit={save}>
      <Field label="Name">
        <input value={name} autocapitalize="words" autocorrect="off" onInput={(e) => setName(e.currentTarget.value)} />
      </Field>
      <Field label="Roll number">
        <input value={roll} autocapitalize="characters" autocorrect="off" onInput={(e) => setRoll(e.currentTarget.value)} />
        {taken && <small class="error">Another student already has this roll number.</small>}
      </Field>
      <button class="btn primary" disabled={!name.trim() || taken}>{student ? 'Save student' : 'Add student'}</button>
    </form>
  );
}

export const openStudentForm = (section: Section, student?: Student, saved?: (s: Student) => void) =>
  openSheet(student ? 'Edit student' : 'Add student', (close) => <StudentForm section={section} student={student} close={close} saved={saved} />);

function RosterForm({ section, close }: { section: Section; close: () => void }) {
  const [text, setText] = useState(() => section.roster.map((r) => [r.roll, r.name].filter(Boolean).join(', ')).join('\n'));
  const parsed = parseRoster(text);
  return (
    <>
      <p class="muted">One student per line: roll number, then name. You can paste from a spreadsheet.</p>
      <textarea
        rows={9}
        value={text}
        autocapitalize="words"
        autocorrect="off"
        spellcheck={false}
        placeholder={'22F-3101, Ayesha Khan\n22F-3102, Bilal Ahmed'}
        onInput={(e) => setText(e.currentTarget.value)}
      />
      <button
        class="btn primary"
        onClick={() => {
          haptic('success');
          update(() => (section.roster = parsed));
          close();
          showToast(`Class list saved: ${parsed.length} students`);
        }}
      >
        Save {parsed.length} students
      </button>
    </>
  );
}

export const openRosterForm = (section: Section) => openSheet('Class list', (close) => <RosterForm section={section} close={close} />);
