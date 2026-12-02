/** Choosing a quiz, getting pictures, showing progress and the result. */
import { useState } from 'preact/hooks';
import { haptic } from '../device';
import { keyComplete } from '../core/grade';
import { isNative, scanWithCamera } from '../native';
import { readKeySheet, readOneSheet, readStudentSheets } from '../scan';
import { inRoster, notSent } from '../core/online';
import type { QrStudent } from '../core/qr';
import { db, update } from '../store';
import type { Quiz } from '../types';
import { Icon } from './icons';
import type { Nav } from './nav';
import { openSheet, setCover, showToast } from './overlay';
import { Avatar, Search } from './parts';
import { openClassForm, openQuizForm } from './forms';
import { needsCheck } from './queries';
import { sectionColor } from './theme';

function Capture({ onPages }: { onPages: (urls: string[]) => void }) {
  const files = (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const urls = [...(input.files ?? [])]
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      .map((f) => URL.createObjectURL(f));
    input.value = '';
    if (urls.length) onPages(urls);
  };
  const camera = async () => {
    haptic('bump');
    try {
      const urls = await scanWithCamera();
      if (urls.length) onPages(urls);
    } catch (e) {
      showToast((e as Error).message);
    }
  };
  return (
    <div class="capture">
      {/* The document camera only exists in the phone app. */}
      {isNative && (
        <button class="capture-card main" onClick={camera}>
          <Icon name="camera" size={30} />
          <strong>Use camera</strong>
          <small>Finds and flattens each page</small>
        </button>
      )}
      <label class="capture-card">
        <Icon name="photo" size={30} />
        <strong>{isNative ? 'From photos' : 'Choose pictures'}</strong>
        <small>{isNative ? 'Pick pictures you took' : 'From this computer'}</small>
        <input type="file" accept="image/*" multiple onChange={files} />
      </label>
    </div>
  );
}

const release = (urls: string[]) => urls.filter((u) => u.startsWith('blob:')).forEach(URL.revokeObjectURL);

function progressCover(title: string, page: number, total: number) {
  setCover(() => (
    <div class="layer scanning" role="status">
      <div class="scan-paper">
        <i /><i /><i /><i /><i /><i />
        <b />
      </div>
      <h2>{title}</h2>
      <p>{total ? `Page ${page} of ${total}` : 'Opening pictures'}</p>
      <div class="bar-track"><span style={{ width: `${total ? ((page - 0.5) / total) * 100 : 4}%` }} /></div>
    </div>
  ));
}

async function markSheets(nav: Nav, quiz: Quiz, urls: string[]) {
  const section = db.sections.find((s) => s.id === quiz.sectionId)!;
  progressCover('Marking sheets', 0, 0);
  try {
    const { added, error } = await readStudentSheets(urls, quiz, section, (p, n) => progressCover('Marking sheets', p, n));
    await update((d) => d.submissions.push(...added));
    setCover(null);
    haptic(error ? 'warning' : 'success');
    const check = added.filter((s) => needsCheck(s, quiz, section)).map((s) => s.id);
    const toSection = { name: 'section' as const, id: section.id };
    openSheet(error ? 'Scan stopped early' : 'Scan finished', (close) => (
      <div class="result">
        <div class={`result-mark ${error ? 'bad' : ''}`}><Icon name={error ? 'alert' : 'check'} size={44} /></div>
        <h3>{added.length === 1 ? '1 sheet marked' : `${added.length} sheets marked`}</h3>
        <p class="muted">
          {error || (check.length ? `${check.length} ${check.length === 1 ? 'needs' : 'need'} a quick look.` : 'Every sheet was read clearly.')}
          {!keyComplete(quiz) && ' Set the answer key to see scores.'}
        </p>
        {check.length > 0 && (
          <button class="btn primary" onClick={() => (close(), nav.tab('classes', toSection, { name: 'quiz', id: quiz.id }, { name: 'review', id: check[0], queue: check }))}>
            Check them now
          </button>
        )}
        <button class={`btn ${check.length ? 'plain' : 'primary'}`} onClick={() => (close(), nav.tab('classes', toSection, { name: 'quiz', id: quiz.id }))}>
          See results
        </button>
      </div>
    ));
  } catch (e) {
    setCover(null);
    showToast((e as Error).message);
  } finally {
    release(urls);
  }
}

/** Scans the sheet of one student who has not sent theirs, and opens it to be checked. */
export function scanFor(nav: Nav, quiz: Quiz, student: QrStudent) {
  const section = db.sections.find((s) => s.id === quiz.sectionId)!;
  const who = inRoster(section, student) ?? { name: student.name, roll: student.reg || student.no };
  openSheet(`Scan ${who.name}’s sheet`, (close) => (
    <>
      <Capture
        onPages={async (urls) => {
          close();
          progressCover('Reading the sheet', 0, 0);
          try {
            const sheet = await readOneSheet(urls, quiz, { name: who.name, roll: who.roll, to: student.no }, (p, n) => progressCover('Reading the sheet', p, n));
            await update((d) => d.submissions.push(sheet));
            setCover(null);
            haptic('success');
            nav.tab('classes', { name: 'section', id: section.id }, { name: 'quiz', id: quiz.id }, { name: 'review', id: sheet.id, queue: [sheet.id] });
          } catch (e) {
            setCover(null);
            haptic('warning');
            showToast((e as Error).message);
          } finally {
            release(urls);
          }
        }}
      />
      <p class="hint">Scan every page of this one sheet, the answer table included.</p>
    </>
  ));
}

/** For a quiz on the class page: whose sheet is about to be scanned. */
function NotSentPicker({ nav, quiz, close, several }: { nav: Nav; quiz: Quiz; close: () => void; several: () => void }) {
  const [query, setQuery] = useState('');
  const missing = notSent(db, quiz);
  const q = query.trim().toLowerCase();
  const list = missing.filter((s) => `${s.name} ${s.no} ${s.reg}`.toLowerCase().includes(q));
  return (
    <>
      <p class="muted">
        {missing.length ? 'Whose sheet is it? These students have not sent one.' : quiz.online!.students.length ? 'Every student has a sheet.' : 'Get the results first, to see who has not sent a sheet.'}
      </p>
      {missing.length > 7 && <Search value={query} placeholder="Search name or number" onChange={setQuery} />}
      {list.length > 0 && (
        <div class="group picklist">
          {list.map((s) => (
            <button key={s.no} class="row" onClick={() => (haptic(), close(), setTimeout(() => scanFor(nav, quiz, s), 80))}>
              <Avatar name={s.name} size={34} />
              <span class="row-main">
                <span>{s.name}</span>
                <small>{s.reg || s.no}</small>
              </span>
              <Icon name="scan" size={18} />
            </button>
          ))}
        </div>
      )}
      <button class="btn plain" onClick={several}>Scan several at once</button>
    </>
  );
}

function ScanPicker({ nav, quizId, close }: { nav: Nav; quizId?: string; close: () => void }) {
  const [picked, setPicked] = useState(quizId);
  const [stack, setStack] = useState(false);
  const quiz = db.quizzes.find((q) => q.id === picked);
  if (!quiz) {
    const recent = [...db.quizzes].sort((a, b) => b.date.localeCompare(a.date));
    return (
      <>
        <p class="muted">Which quiz are these sheets for?</p>
        <div class="group">
          {recent.map((q) => {
            const section = db.sections.find((s) => s.id === q.sectionId)!;
            return (
              <button key={q.id} class="row" onClick={() => (haptic(), setPicked(q.id))}>
                <i class="dot" style={{ background: sectionColor(section) }} />
                <span class="row-main">
                  <span>{q.title}</span>
                  <small>{section.name}</small>
                </span>
                <Icon name="next" size={16} />
              </button>
            );
          })}
        </div>
        <button
          class="btn plain"
          onClick={() => {
            close();
            setTimeout(() => (db.sections.length ? openQuizForm(nav) : openClassForm(nav)), 80);
          }}
        >
          {db.sections.length ? 'New quiz' : 'Create your first class'}
        </button>
      </>
    );
  }
  const section = db.sections.find((s) => s.id === quiz.sectionId)!;
  const online = quiz.online && !quiz.online.gone;
  return (
    <>
      <p class="muted">
        <strong>{quiz.title}</strong>, {section.name}
      </p>
      {online && !stack ? <NotSentPicker nav={nav} quiz={quiz} close={close} several={() => setStack(true)} /> : <Stack nav={nav} quiz={quiz} close={close} />}
    </>
  );
}

function Stack({ nav, quiz, close }: { nav: Nav; quiz: Quiz; close: () => void }) {
  return (
    <>
      {!keyComplete(quiz) && (
        <button class="notice" onClick={() => (close(), nav.open({ name: 'key', id: quiz.id }))}>
          <Icon name="key" size={18} /> The answer key is not set yet. Tap to set it, or scan now and set it later.
        </button>
      )}
      <Capture onPages={(urls) => (close(), markSheets(nav, quiz, urls))} />
      <p class="hint">Scan the whole stack in one go, about 20 pages at a time. A back page is attached to the front scanned before it.</p>
    </>
  );
}

export function openScan(nav: Nav, quizId?: string) {
  openSheet('Scan sheets', (close) => <ScanPicker nav={nav} quizId={quizId} close={close} />);
}

export interface KeyScan {
  picture: string;
  width: number;
  height: number;
  boxes: { x: number; y: number; w: number; h: number }[];
  check: boolean[];
}

export function openKeyScan(quiz: Quiz, done: (letters: string[], scan: KeyScan) => void) {
  openSheet('Scan answer key', (close) => (
    <>
      <p class="muted">Scan one sheet that has the correct letters written in the boxes.</p>
      <Capture
        onPages={async (urls) => {
          close();
          progressCover('Reading the key', 1, 1);
          try {
            const r = await readKeySheet(urls, quiz);
            setCover(null);
            if (!r) {
              haptic('warning');
              return showToast('No answer grid found. Get the whole table in the picture.');
            }
            haptic('success');
            done(
              r.answers.map((a) => a.letter),
              { picture: r.picture, width: r.width, height: r.height, boxes: r.answers.map((a) => a.box), check: r.answers.map((a) => a.check || !a.letter) },
            );
          } catch (e) {
            setCover(null);
            showToast((e as Error).message);
          } finally {
            release(urls);
          }
        }}
      />
    </>
  ));
}
