/** Picking a PDF, reading it, and showing what was found before it is saved. */
import type { ComponentChildren } from 'preact';
import { gather, type Imported } from '../../core/timetable';
import { haptic } from '../../device';
import { db } from '../../store';
import { saveImport, setMe } from '../../tt/actions';
import { readPdf, type ReadFile } from '../../tt/pdf';
import { Icon } from '../icons';
import type { Nav } from '../nav';
import { openSheet, setCover, showToast } from '../overlay';
import { plural } from '../queries';
import { openPicker } from './shared';

function Reading({ done, total }: { done: number; total: number }) {
  return (
    <div class="layer scanning" role="status">
      <div class="scan-paper">
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
        <b />
      </div>
      <h2>Reading the timetable</h2>
      <p>{total ? `Page ${Math.min(done + 1, total)} of ${total}` : 'Opening the file'}</p>
      <span class="bar-track">
        <span style={{ width: `${total ? (done / total) * 100 : 4}%` }} />
      </span>
    </div>
  );
}

export const askWho = (nav: Nav) =>
  openPicker(
    'Whose timetable is yours?',
    ['teacher', 'class'],
    async (who) => {
      await setMe(who);
      nav.tab('today');
    },
    { selected: db.timetable?.me, hint: 'Teachers pick their name. Students pick their class.' },
  );

function Result({ file, read, nav, close }: { file: Imported; read: ReadFile; nav: Nav; close: () => void }) {
  const doubtful = read.pages.filter((p) => p.problems.length);
  const checked = read.pages.filter((p) => p.printed !== null && !p.problems.length).length;
  const has = !!db.timetable?.lessons.length;
  const total = file.lessons.length;

  const save = async (mode: 'replace' | 'add') => {
    haptic('success');
    close();
    await saveImport(file, mode);
    if (db.timetable?.me) {
      showToast('Timetable saved');
      nav.tab('today');
    } else askWho(nav);
  };

  return (
    <>
      <div class="result">
        <span class={`result-mark ${doubtful.length || read.skipped.length ? 'bad' : ''}`}>
          <Icon name={doubtful.length || read.skipped.length ? 'alert' : 'check'} size={44} />
        </span>
        <h3>{plural(file.teachers.length, 'teacher')} found</h3>
        <p class="muted">
          {plural(total, 'lesson')} from {file.name}.{' '}
          {checked === read.pages.length
            ? `Every page matches the totals printed on it.`
            : checked
              ? `${checked} of ${read.pages.length} pages match their printed totals.`
              : 'The file prints no totals to check against.'}
        </p>
      </div>
      {(doubtful.length > 0 || read.skipped.length > 0) && (
        <>
          <h2 class="heading">Check these pages</h2>
          <div class="group">
            {doubtful.map((p) => (
              <div class="row static" key={p.page}>
                <span class="row-main">
                  <span>
                    Page {p.page}, {p.teacher}
                  </span>
                  <small class="warn">{p.problems.join(' ')}</small>
                </span>
              </div>
            ))}
            {read.skipped.map((p) => (
              <div class="row static" key={p.page}>
                <span class="row-main">
                  <span>Page {p.page} was left out</span>
                  <small class="warn">{p.why}</small>
                </span>
              </div>
            ))}
          </div>
        </>
      )}
      {has ? (
        <>
          <button class="btn primary" onClick={() => save('replace')}>
            Replace my timetable
          </button>
          <button class="btn plain" onClick={() => save('add')}>
            Add to my timetable
          </button>
          <p class="hint">Replace for a new version or semester. Add for another department’s file.</p>
        </>
      ) : (
        <button class="btn primary" onClick={() => save('replace')}>
          Use this timetable
        </button>
      )}
    </>
  );
}

let busy = false;

export async function importPdf(file: File, nav: Nav) {
  if (busy) return;
  busy = true;
  setCover(() => <Reading done={0} total={0} />);
  try {
    if (file.size > 30 * 1024 * 1024) throw new Error('That file is larger than 30 MB.');
    const read = await readPdf(await file.arrayBuffer(), (done, total) => setCover(() => <Reading done={done} total={total} />));
    setCover(null);
    const found = gather(file.name, read.pages);
    if (!found.lessons.length) {
      haptic('warning');
      openSheet('No timetable found', (close) => (
        <>
          <p class="muted">{read.skipped[0]?.why ?? 'The pages have no lessons on them.'}</p>
          <p class="muted">
            Use the teacher timetables exported as PDF from aSc Timetables: one page for each teacher, with days down the side and
            lecture times across the top.
          </p>
          <button class="btn primary" onClick={close}>
            OK
          </button>
        </>
      ));
      return;
    }
    haptic('success');
    openSheet('Timetable read', (close) => <Result file={found} read={read} nav={nav} close={close} />);
  } catch (e) {
    setCover(null);
    haptic('warning');
    showToast((e as Error).message || 'That file could not be read.');
  } finally {
    busy = false;
  }
}

/** A button that opens the file picker. A label, because iPhone only opens it from a direct tap. */
export function ImportButton(props: { nav: Nav; class: string; children: ComponentChildren }) {
  return (
    <label class={props.class}>
      {props.children}
      <input
        type="file"
        accept="application/pdf,.pdf"
        onChange={(e) => {
          const input = e.currentTarget;
          if (input.files?.[0]) importPdf(input.files[0], props.nav);
          input.value = '';
        }}
      />
    </label>
  );
}
