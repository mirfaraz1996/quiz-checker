/** Files, reminders, corrections and sharing for the timetable. */
import { clashes, clock, DAYS, parseSubject, reminders, sessions, type Clash } from '../../core/timetable';
import { haptic } from '../../device';
import { db } from '../../store';
import { me, removeTimetable, setMe, loadSampleTimetable } from '../../tt/actions';
import { testReminder } from '../../tt/reminders';
import { Icon, type IconName } from '../icons';
import { useNav } from '../nav';
import { confirmSheet, openSheet, showToast } from '../overlay';
import { Empty, Screen } from '../parts';
import { plural } from '../queries';
import { Appearance, backup, restore } from '../Settings';
import { niceDate } from '../theme';
import { ImportButton } from './importFlow';
import { openLessonForm } from './LessonForm';
import { label, openPicker, openSession } from './shared';
import { RemindPanel } from './Today';
import { addToCalendar, shareWeek } from './Week';

const isoDay = (ms: number) => {
  const d = new Date(ms);
  return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

export function Manage() {
  const nav = useNav();
  const t = db.timetable;
  const who = me(t);
  const problems = t ? clashes(t).length : 0;

  const row = (icon: IconName, title: string, detail: string, run: () => void, danger = false) => (
    <button class={`row ${danger ? 'danger' : ''}`} onClick={() => (haptic(), run())}>
      <Icon name={icon} />
      <span class="row-main">
        <span>{title}</span>
        {detail && <small>{detail}</small>}
      </span>
      <Icon name="next" size={16} />
    </button>
  );

  return (
    <Screen root title="Manage">
      {t && t.lessons.length > 0 && (
        <>
          <div class="group">
            {row(
              'user',
              who ? label(who) : 'Choose your name or class',
              who ? 'Whose timetable Today and My week show' : '',
              () => openPicker('Show timetable for', ['teacher', 'class'], setMe, { selected: who }),
            )}
          </div>
          <h2 class="heading">Reminders</h2>
          <RemindPanel t={t} />
          <div class="group">
            {row('bell', 'Send a test notification', 'Arrives in a few seconds', async () => {
              try {
                showToast(await testReminder(who ? reminders(t, who, t.remind.lead)[0] : undefined));
              } catch (e) {
                showToast(`Could not send it: ${(e as Error).message}`);
              }
            })}
          </div>
          <h2 class="heading">Make changes</h2>
          <div class="group">
            {row('plus', 'Add a lesson', 'A make-up class, or one missing from the file', () => openLessonForm())}
            {row('alert', 'Double bookings', problems ? `${problems} found` : 'None found', () => nav.open({ name: 'clashes' }))}
          </div>
          {who && (
            <>
              <h2 class="heading">Share</h2>
              <div class="group">
                {row('share', 'Share my week', 'As a message', () => shareWeek(t, who))}
                {row('calendar', 'Add my classes to a calendar', 'Weekly events with rooms', () => addToCalendar(t, who))}
              </div>
            </>
          )}
        </>
      )}

      <h2 class="heading">Timetable files</h2>
      <div class="group">
        {t?.sources.map((s) => (
          <div class="row static" key={s.name}>
            <Icon name="file" />
            <span class="row-main">
              <span>{s.name}</span>
              <small>
                {plural(s.teachers, 'teacher')}, {plural(s.lessons, 'lesson')}, added {niceDate(isoDay(s.added))}
              </small>
            </span>
          </div>
        ))}
        <ImportButton nav={nav} class="row">
          <Icon name="plus" />
          <span class="row-main">
            <span>Import a PDF</span>
            <small>A new version, or another department</small>
          </span>
          <Icon name="next" size={16} />
        </ImportButton>
        {!t && row('star', 'Try a sample timetable', 'Made-up teachers and classes', () => loadSampleTimetable())}
        {t &&
          row(
            'trash',
            'Remove timetable',
            'Your quizzes and marks stay',
            async () => {
              if (
                await confirmSheet(
                  'Remove the timetable?',
                  'Imported lessons, your changes and class reminders are removed. Quizzes and marks are not touched.',
                  'Remove timetable',
                )
              ) {
                await removeTimetable();
                showToast('Timetable removed');
              }
            },
            true,
          )}
      </div>

      <h2 class="heading">App</h2>
      <div class="group">
        {row('sun', 'Appearance', 'Light or dark, accent colour, vibration', () => openSheet('Appearance', () => <Appearance />))}
        {row('save', 'Back up', 'Timetable, marks and settings', backup)}
        <label class="row">
          <Icon name="restore" />
          <span class="row-main">
            <span>Restore a backup</span>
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
      </div>
      <p class="hint center">Everything stays on this phone.</p>
    </Screen>
  );
}

export function Clashes() {
  const nav = useNav();
  const t = db.timetable;
  if (!t) return null;
  const list = clashes(t);
  const open = (c: Clash) =>
    openSheet('Double booking', (close) => (
      <>
        <p class="muted">
          {c.kind === 'class' ? 'This class' : c.kind === 'room' ? 'This room' : 'This teacher'} has two lessons at the same time
          on {DAYS[c.a.day]}.
        </p>
        <div class="group">
          {[c.a, c.b].map((l) => (
            <button
              key={l.id}
              class="row"
              onClick={() => {
                close();
                setTimeout(() => openSession(nav, sessions(t, [l])[0]), 60);
              }}
            >
              <span class="row-main">
                <span>{parseSubject(l.subject).title}</span>
                <small>
                  {l.teacher}, {l.room || 'no room'}, {clock(l.start)} to {clock(l.end)}
                </small>
              </span>
              <Icon name="next" size={16} />
            </button>
          ))}
        </div>
      </>
    ));
  return (
    <Screen title="Double bookings" subtitle="Two lessons in one room, or for one class or teacher, at once">
      {list.length ? (
        <div class="group">
          {list.map((c) => (
            <button key={c.kind + c.name + c.a.id + c.b.id} class="row" onClick={() => (haptic(), open(c))}>
              <Icon name={c.kind === 'room' ? 'door' : c.kind === 'class' ? 'classes' : 'user'} />
              <span class="row-main">
                <span>{label({ kind: c.kind, name: c.name })}</span>
                <small>
                  {DAYS[c.a.day]} {clock(c.b.start)},{' '}
                  {c.a.teacher === c.b.teacher ? c.a.teacher : `${c.a.teacher} and ${c.b.teacher}`}
                </small>
              </span>
              <Icon name="next" size={16} />
            </button>
          ))}
        </div>
      ) : (
        <Empty icon="check" title="No double bookings" text="Every teacher, class and room has at most one lesson at a time." />
      )}
    </Screen>
  );
}
