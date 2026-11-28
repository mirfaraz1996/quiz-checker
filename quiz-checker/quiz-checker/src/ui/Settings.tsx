import { signOut } from '../att/session';
import { haptic } from '../device';
import { shareFile } from '../share';
import { backupText, db, eraseAll, isDatabase, mergeBackup, setSetting, settings } from '../store';
import type { Settings } from '../types';
import { Icon, type IconName } from './icons';
import { openTour } from './Onboarding';
import { confirmSheet, openSheet, showToast } from './overlay';
import { Screen, Segmented, Stepper, Toggle } from './parts';
import { plural } from './queries';
import { clearSample, loadSample } from './sampleActions';
import { ACCENTS, COLORS, today } from './theme';

export async function backup() {
  try {
    showToast(await shareFile(`Quiz Checker backup ${today()}.json`, backupText(), 'application/json'));
  } catch (e) {
    showToast(`Could not back up: ${(e as Error).message}`);
  }
}

export async function restore(file: File) {
  try {
    const data = JSON.parse(await file.text());
    if (!isDatabase(data)) throw new Error('bad');
    const lessons = data.timetable?.lessons?.length;
    const ok = await confirmSheet(
      'Restore this backup?',
      `It has ${plural(data.sections.length, 'class', 'classes')}, ${plural(data.submissions.length, 'marked sheet')}${lessons ? ` and a timetable with ${plural(lessons, 'lesson')}` : ''}. They are added to what is here, and matching records are replaced.`,
      'Restore',
    );
    if (!ok) return;
    await mergeBackup(data);
    haptic('success');
    showToast('Backup restored');
  } catch {
    showToast('That file is not a Quiz Checker backup.');
  }
}

const tips = () =>
  openSheet('Scanning tips', () => (
    <ul class="tips">
      <li>Lay the sheet flat on a darker surface, with even light and no shadow across the table.</li>
      <li>Keep all four corners in the picture. The camera flattens the page for you.</li>
      <li>Scan front pages and back pages in order. A page without a name line joins the sheet before it.</li>
      <li>Ask students to write one clear capital letter in each box.</li>
      <li>Add a class list first. Names are then matched even when the handwriting is rough.</li>
      <li>Boxes outlined in yellow were unclear. Check them before you export.</li>
    </ul>
  ));

export function Appearance() {
  const s = settings();
  const set = (change: Partial<Settings>) => setSetting(change);
  return (
    <>
      <div class="panel">
        <Segmented
          options={[
            { value: 'system', label: 'Auto' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
          value={s.theme}
          onChange={(theme) => set({ theme })}
        />
        <div class="swatches" role="radiogroup" aria-label="Accent colour">
          {ACCENTS.map((a) => (
            <button key={a} role="radio" aria-checked={a === s.accent} aria-label={a} style={{ background: COLORS[a] }} onClick={() => (haptic(), set({ accent: a }))}>
              {a === s.accent && <Icon name="check" size={20} />}
            </button>
          ))}
        </div>
      </div>
      <div class="group">
        <div class="row static">
          <span class="row-main">Vibration feedback</span>
          <Toggle label="Vibration feedback" checked={s.haptics} onChange={(haptics) => set({ haptics })} />
        </div>
      </div>
    </>
  );
}

export function SettingsScreen() {
  const s = settings();
  const set = (change: Partial<Settings>) => setSetting(change);
  const sample = db.sections.some((x) => x.sample);

  const row = (icon: IconName, label: string, detail: string, run: () => void, danger = false) => (
    <button class={`row ${danger ? 'danger' : ''}`} onClick={() => (haptic(), run())}>
      <Icon name={icon} />
      <span class="row-main">
        <span>{label}</span>
        {detail && <small>{detail}</small>}
      </span>
      <Icon name="next" size={16} />
    </button>
  );

  const stepper = (label: string, key: 'questions' | 'marksPerQuestion' | 'partBMax', min: number, max: number, step = 1) => (
    <div class="row static">
      <span class="row-main">{label}</span>
      <Stepper label={label} value={s[key]} min={min} max={max} step={step} onChange={(v) => set({ [key]: v })} />
    </div>
  );

  return (
    <Screen root title="Settings">
      <h2 class="heading">Appearance</h2>
      <Appearance />

      <h2 class="heading">Marking</h2>
      <div class="group">
        <div class="row static">
          <span class="row-main">
            <span>Pass mark</span>
            <small>Percent of the total</small>
          </span>
          <Stepper label="Pass mark" value={s.passPercent} min={0} max={100} step={5} onChange={(passPercent) => set({ passPercent })} />
        </div>
      </div>

      <h2 class="heading">New quizzes start with</h2>
      <div class="group">
        {stepper('Answer boxes', 'questions', 1, 100)}
        {stepper('Marks per box', 'marksPerQuestion', 0.5, 10, 0.5)}
        {stepper('Written part', 'partBMax', 0, 100)}
        <div class="row static">
          <span class="row-main">Choices</span>
          <Segmented options={[{ value: '4', label: 'A–D' }, { value: '5', label: 'A–E' }]} value={String(s.options)} onChange={(v) => set({ options: Number(v) })} />
        </div>
      </div>

      <h2 class="heading">Your data</h2>
      <div class="group">
        {row('save', 'Back up', 'Save marks to Files or send them to yourself', backup)}
        <label class="row">
          <Icon name="restore" />
          <span class="row-main">
            <span>Restore a backup</span>
            <small>Pictures of sheets are not in backups</small>
          </span>
          <Icon name="next" size={16} />
          <input
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              const input = e.currentTarget;
              if (input.files?.[0]) restore(input.files[0]);
              input.value = '';
            }}
          />
        </label>
        {sample
          ? row('star', 'Remove sample data', 'Deletes only the made-up classes', clearSample)
          : row('star', 'Add sample data', 'Two made-up classes to explore', loadSample)}
        {row(
          'trash',
          'Erase everything',
          '',
          async () => {
            if (await confirmSheet('Erase everything?', 'All classes, quizzes, marks, scanned pages, the timetable, QR attendance results and the attendance page address are removed from this phone. Attendance saved in SAP or on your class page stays there. This cannot be undone.', 'Erase everything')) {
              await signOut();
              await eraseAll();
              await setSetting({ portalUrl: '' });
              showToast('Everything erased');
            }
          },
          true,
        )}
      </div>

      <h2 class="heading">Help</h2>
      <div class="group">
        {row('camera', 'Scanning tips', '', tips)}
        {row('help', 'Show the introduction', '', openTour)}
      </div>
      <p class="hint center">Quiz Checker 4.0. Your marks and timetable stay on this phone unless you send them to your class page.</p>
    </Screen>
  );
}
