import { useState } from 'preact/hooks';
import { db, newId, removeSubmissions, update } from '../store';
import { gradebookCsv, totalMax } from '../core/grade';
import { parseRoster } from '../core/names';
import { shareFile } from '../share';
import type { Nav } from './App';
import { Modal, Screen } from './parts';
import { QuizForm } from './QuizForm';

export function SectionScreen({ id, nav }: { id: string; nav: Nav }) {
  const [modal, setModal] = useState<'quiz' | 'roster' | null>(null);
  const [roster, setRoster] = useState('');
  const [error, setError] = useState('');
  const section = db.sections.find((s) => s.id === id);
  if (!section) return null;
  const quizzes = db.quizzes.filter((q) => q.sectionId === id).reverse();
  const parsed = modal === 'roster' ? parseRoster(roster) : [];

  const openRoster = () => {
    setRoster(section.roster.map((r) => [r.roll, r.name].filter(Boolean).join(', ')).join('\n'));
    setModal('roster');
  };

  const rename = () => {
    const name = prompt('Section name', section.name)?.trim();
    if (name) update(() => (section.name = name));
  };

  const remove = async () => {
    if (!confirm(`Delete ${section.name} with all its quizzes and marks? This cannot be undone.`)) return;
    const ids = new Set(quizzes.map((q) => q.id));
    nav.back();
    await removeSubmissions((s) => ids.has(s.quizId));
    await update((d) => {
      d.quizzes = d.quizzes.filter((q) => q.sectionId !== id);
      d.sections = d.sections.filter((s) => s.id !== id);
    });
  };

  return (
    <Screen
      title={section.name}
      onBack={nav.back}
      action={<button class="link" onClick={() => setModal('quiz')}>New quiz</button>}
    >
      <button class="row boxed" onClick={openRoster}>
        <span class="row-main">
          <strong>Class list</strong>
          <small>
            {section.roster.length
              ? `${section.roster.length} students`
              : 'Add it so names are matched much more accurately'}
          </small>
        </span>
      </button>

      <h2>Quizzes</h2>
      {quizzes.length === 0 ? (
        <div class="empty">
          <p>No quizzes in this section yet.</p>
          <button class="primary" onClick={() => setModal('quiz')}>New quiz</button>
        </div>
      ) : (
        <ul class="list">
          {quizzes.map((q) => {
            const n = db.submissions.filter((s) => s.quizId === q.id).length;
            return (
              <li key={q.id}>
                <button class="row" onClick={() => nav.open({ name: 'quiz', id: q.id })}>
                  <span class="row-main">
                    <strong>{q.title}</strong>
                    <small>{q.date}, out of {totalMax(q)}</small>
                  </span>
                  <span class="row-end">{n === 1 ? '1 sheet' : `${n} sheets`}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div class="stack">
        {quizzes.length > 0 && (
          <button
            onClick={() =>
              shareFile(`${section.name} gradebook.csv`, gradebookCsv(db, section), 'text/csv').catch((e) => setError(e.message))
            }
          >
            Export gradebook (all quizzes)
          </button>
        )}
        <button onClick={rename}>Rename section</button>
        <button class="danger" onClick={remove}>Delete section</button>
        {error && <p class="error" role="alert">{error}</p>}
      </div>

      {modal === 'roster' && (
        <Modal title="Class list" onClose={() => setModal(null)}>
          <p>One student per line: roll number, then name. You can paste straight from a spreadsheet.</p>
          <textarea
            rows={10}
            value={roster}
            autocapitalize="words"
            autocorrect="off"
            spellcheck={false}
            placeholder={'22F-3101, Ayesha Khan\n22F-3102, Bilal Ahmed'}
            onInput={(e) => setRoster(e.currentTarget.value)}
          />
          <button
            class="primary"
            onClick={() => {
              update(() => (section.roster = parsed));
              setModal(null);
            }}
          >
            Save {parsed.length} students
          </button>
        </Modal>
      )}

      {modal === 'quiz' && (
        <QuizForm
          title="New quiz"
          submit="Add quiz"
          initial={db.quizzes.filter((q) => q.sectionId === id).at(-1)}
          fresh
          onClose={() => setModal(null)}
          onSave={(values) => {
            const quizId = newId();
            update((d) => d.quizzes.push({ id: quizId, sectionId: id, key: Array(values.questions).fill(''), ...values }));
            setModal(null);
            nav.open({ name: 'quiz', id: quizId });
          }}
        />
      )}
    </Screen>
  );
}
