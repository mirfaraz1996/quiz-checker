import { useState } from 'preact/hooks';
import { db, isDatabase, mergeBackup, newId, update } from '../store';
import { shareFile } from '../share';
import type { Nav } from './App';
import { Field, Modal, Screen } from './parts';

export function Home({ nav }: { nav: Nav }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');

  const create = (e: Event) => {
    e.preventDefault();
    if (!name.trim()) return;
    const id = newId();
    update((d) => d.sections.push({ id, name: name.trim(), roster: [] }));
    setAdding(false);
    setName('');
    nav.open({ name: 'section', id });
  };

  const backup = () =>
    shareFile(`quiz-checker-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(db), 'application/json')
      .catch((e) => setMessage(e.message));

  const restore = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!isDatabase(data)) throw new Error();
      await mergeBackup(data);
      setMessage(`Restored ${data.sections.length} sections and ${data.submissions.length} marked sheets.`);
    } catch {
      setMessage('That file is not a Quiz Checker backup.');
    }
  };

  return (
    <Screen title="Sections" action={<button class="link" onClick={() => setAdding(true)}>New section</button>}>
      {db.sections.length === 0 ? (
        <div class="empty">
          <p>Add the class you teach, then add a quiz inside it.</p>
          <button class="primary" onClick={() => setAdding(true)}>New section</button>
        </div>
      ) : (
        <ul class="list">
          {db.sections.map((s) => {
            const quizzes = db.quizzes.filter((q) => q.sectionId === s.id).length;
            return (
              <li key={s.id}>
                <button class="row" onClick={() => nav.open({ name: 'section', id: s.id })}>
                  <span class="row-main">
                    <strong>{s.name}</strong>
                    <small>
                      {quizzes === 1 ? '1 quiz' : `${quizzes} quizzes`}
                      {s.roster.length > 0 && `, ${s.roster.length} students`}
                    </small>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <section class="quiet">
        <h2>Backup</h2>
        <p>Marks live only on this phone. Save a backup now and then. Backups hold marks, not sheet pictures.</p>
        <div class="pair">
          <button onClick={backup} disabled={!db.sections.length}>Save backup</button>
          <label class="button">
            Restore backup
            <input type="file" accept=".json,application/json" onChange={restore} />
          </label>
        </div>
        {message && <p role="status">{message}</p>}
      </section>

      {adding && (
        <Modal title="New section" onClose={() => setAdding(false)}>
          <form onSubmit={create}>
            <Field label="Section name">
              <input autoFocus value={name} placeholder="BSCS 5C" onInput={(e) => setName(e.currentTarget.value)} />
            </Field>
            <button class="primary" disabled={!name.trim()}>Add section</button>
          </form>
        </Modal>
      )}
    </Screen>
  );
}
