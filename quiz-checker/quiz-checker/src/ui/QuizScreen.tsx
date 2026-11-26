import { useState } from 'preact/hooks';
import { db, removeSubmissions, update } from '../store';
import { byRoll, issues, keyComplete, matches, mcqScore, quizCsv, totalMax, totalScore } from '../core/grade';
import { readStudentSheets } from '../scan';
import { shareFile } from '../share';
import type { Nav } from './App';
import { Busy, Capture, Screen } from './parts';
import { QuizForm } from './QuizForm';

export function QuizScreen({ id, nav }: { id: string; nav: Nav }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const quiz = db.quizzes.find((q) => q.id === id);
  if (!quiz) return null;
  const section = db.sections.find((s) => s.id === quiz.sectionId)!;
  const subs = db.submissions.filter((s) => s.quizId === id).sort(byRoll);
  const ready = keyComplete(quiz);
  const toCheck = subs.filter((s) => issues(s, subs, section).length);
  const unmarkedB = quiz.partBMax ? subs.filter((s) => s.partB === null).length : 0;
  const missing = section.roster.filter((r) => !subs.some((s) => matches(r, s)));
  const complete = ready ? subs.filter((s) => !quiz.partBMax || s.partB !== null) : [];
  const average = complete.length ? complete.reduce((a, s) => a + totalScore(quiz, s), 0) / complete.length : null;

  const scan = async (urls: string[]) => {
    setError('');
    setBusy('Opening pictures');
    try {
      const { added, error } = await readStudentSheets(urls, quiz, section, setBusy);
      await update((d) => d.submissions.push(...added));
      setError(error);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      urls.filter((u) => u.startsWith('blob:')).forEach(URL.revokeObjectURL);
      setBusy('');
    }
  };

  const remove = async () => {
    if (!confirm(`Delete ${quiz.title} and its ${subs.length} marked sheets? This cannot be undone.`)) return;
    nav.back();
    await removeSubmissions((s) => s.quizId === id);
    await update((d) => (d.quizzes = d.quizzes.filter((q) => q.id !== id)));
  };

  return (
    <Screen
      title={quiz.title}
      onBack={nav.back}
      action={<button class="link" onClick={() => setEditing(true)}>Settings</button>}
      footer={<Capture label="Scan student sheets" onPages={scan} onError={setError} />}
    >
      <p class="sub">{section.name}, {quiz.date}, out of {totalMax(quiz)}</p>

      <button class={`row boxed ${ready ? '' : 'attention'}`} onClick={() => nav.open({ name: 'key', id })}>
        <span class="row-main">
          <strong>Answer key</strong>
          <small class={ready ? 'keyline' : ''}>
            {ready ? quiz.key.slice(0, quiz.questions).join(' ') : 'Set it to see scores'}
          </small>
        </span>
      </button>

      {error && <p class="error" role="alert">{error}</p>}

      {subs.length === 0 ? (
        <div class="empty">
          <p>
            Scan the whole stack in one go. Scan each front side, and the back too if you want it on screen while you mark
            the written part.
          </p>
        </div>
      ) : (
        <>
          <p class="summary">
            {subs.length} marked
            {average !== null && `, average ${average.toFixed(1)}`}
            {toCheck.length > 0 && <span class="flag">{toCheck.length} to check</span>}
            {unmarkedB > 0 && <span class="flag">{unmarkedB} without written marks</span>}
          </p>
          <ul class="list">
            {subs.map((s) => {
              const problems = issues(s, subs, section);
              const pending = quiz.partBMax > 0 && s.partB === null;
              return (
                <li key={s.id}>
                  <button class="row" onClick={() => nav.open({ name: 'review', id: s.id })}>
                    <span class="row-main">
                      <strong>{s.name || 'Name not read'}</strong>
                      <small>{s.roll || 'No roll number'}</small>
                      {problems.length > 0 && <small class="warn">{problems.join(', ')}</small>}
                    </span>
                    <span class="score">
                      {ready ? (
                        <>
                          <b>{pending ? mcqScore(quiz, s.answers) : totalScore(quiz, s)}</b>
                          <small>{pending ? 'boxes only' : `of ${totalMax(quiz)}`}</small>
                        </>
                      ) : (
                        <small>no key</small>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {subs.length > 0 && missing.length > 0 && (
        <details>
          <summary>No sheet yet: {missing.length} on the class list</summary>
          <ul class="plain">
            {missing.map((r) => <li key={r.roll + r.name}>{[r.roll, r.name].filter(Boolean).join(', ')}</li>)}
          </ul>
        </details>
      )}

      <div class="stack">
        {subs.length > 0 && (
          <button
            onClick={() =>
              shareFile(`${section.name} ${quiz.title}.csv`, quizCsv(db, quiz), 'text/csv').catch((e) => setError(e.message))
            }
          >
            Export results (CSV)
          </button>
        )}
        <button class="danger" onClick={remove}>Delete quiz</button>
      </div>

      {editing && (
        <QuizForm
          title="Quiz settings"
          submit="Save settings"
          initial={quiz}
          onClose={() => setEditing(false)}
          onSave={(v) => {
            update((d) => {
              Object.assign(quiz, v);
              quiz.key = Array.from({ length: v.questions }, (_, i) =>
                [...(quiz.key[i] ?? '')].filter((c) => 'ABCDE'.indexOf(c) < v.options).join(''),
              );
              for (const s of d.submissions.filter((x) => x.quizId === id)) {
                while (s.answers.length < v.questions) s.answers.push({ letter: '', check: true });
                if (s.partB !== null) s.partB = v.partBMax ? Math.min(s.partB, v.partBMax) : null;
              }
            });
            setEditing(false);
          }}
        />
      )}
      {busy && <Busy message={busy} />}
    </Screen>
  );
}
