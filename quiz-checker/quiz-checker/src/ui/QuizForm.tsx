import { useState } from 'preact/hooks';
import type { Quiz } from '../types';
import { Field, Modal } from './parts';

export type QuizValues = Pick<Quiz, 'title' | 'date' | 'questions' | 'options' | 'marksPerQuestion' | 'partBMax'>;

const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

export function QuizForm(props: {
  title: string;
  submit: string;
  initial?: Quiz;
  /** Copy the settings of `initial` but not its title and date. */
  fresh?: boolean;
  onClose: () => void;
  onSave: (v: QuizValues) => void;
}) {
  const from = props.initial;
  const [title, setTitle] = useState(props.fresh ? '' : (from?.title ?? ''));
  const [date, setDate] = useState(props.fresh ? today() : (from?.date ?? today()));
  const [questions, setQuestions] = useState(String(from?.questions ?? 15));
  const [options, setOptions] = useState(from?.options ?? 4);
  const [marks, setMarks] = useState(String(from?.marksPerQuestion ?? 1));
  const [partB, setPartB] = useState(String(from?.partBMax ?? 15));

  const n = Number(questions), m = Number(marks), b = Number(partB);
  const valid =
    title.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= 100 && m > 0 && b >= 0 && partB !== '';

  return (
    <Modal title={props.title} onClose={props.onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) props.onSave({ title: title.trim(), date, questions: n, options, marksPerQuestion: m, partBMax: b });
        }}
      >
        <Field label="Quiz name">
          <input value={title} placeholder="Quiz 2" onInput={(e) => setTitle(e.currentTarget.value)} />
        </Field>
        <Field label="Date">
          <input type="date" value={date} onInput={(e) => setDate(e.currentTarget.value)} />
        </Field>
        <Field label="Answer boxes">
          <input inputMode="numeric" value={questions} onInput={(e) => setQuestions(e.currentTarget.value)} />
        </Field>
        <Field label="Choices">
          <select value={options} onChange={(e) => setOptions(Number(e.currentTarget.value))}>
            <option value={4}>A to D</option>
            <option value={5}>A to E</option>
          </select>
        </Field>
        <Field label="Marks per box">
          <input inputMode="decimal" value={marks} onInput={(e) => setMarks(e.currentTarget.value)} />
        </Field>
        <Field label="Written part marks (0 if none)">
          <input inputMode="decimal" value={partB} onInput={(e) => setPartB(e.currentTarget.value)} />
        </Field>
        <button class="primary" disabled={!valid}>{props.submit}</button>
      </form>
    </Modal>
  );
}
