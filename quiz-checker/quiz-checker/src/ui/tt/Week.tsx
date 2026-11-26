/** A whole week for a teacher, class, room or subject: day by day or as a grid. */
import { useEffect, useState } from 'preact/hooks';
import { DAYS, SHORT_DAYS, calendar, clock, momentOf, weekLoad, weekText, type Timetable, type Who } from '../../core/timetable';
import { haptic } from '../../device';
import { shareFile, shareText } from '../../share';
import { db, redraw } from '../../store';
import { me } from '../../tt/actions';
import { now, useNow } from '../../tt/clock';
import { Icon } from '../icons';
import { useNav } from '../nav';
import { actions, showToast } from '../overlay';
import { Chips, Empty, NavButton, Pager, Screen, Segmented } from '../parts';
import { askWho } from './importFlow';
import { DayList, label, WeekGrid } from './shared';

let wanted: number | null = null;
let layout: 'day' | 'grid' = 'day';

/** Opens the week on a particular day next time it is shown. */
export function showDay(day: number) {
  wanted = day;
  layout = 'day';
  redraw();
}

const attempt = async (run: () => Promise<string>) => {
  try {
    showToast(await run());
  } catch (e) {
    showToast(`Could not share: ${(e as Error).message}`);
  }
};

const fileName = (who: Who) => `Timetable ${label(who)}`;

export function addToCalendar(t: Timetable, who: Who) {
  actions(
    'Add to calendar',
    [8, 16, 20].map((weeks) => ({
      label: `Repeat for ${weeks} weeks`,
      detail: weeks === 16 ? 'About one semester' : undefined,
      icon: 'calendar' as const,
      run: () => attempt(() => shareFile(`${fileName(who)}.ics`, calendar(t, who, now(), weeks), 'text/calendar')),
    })),
  );
}

export function shareWeek(t: Timetable, who: Who) {
  actions('Share this week', [
    {
      label: 'Send as text',
      detail: 'For a message or a class group',
      icon: 'share',
      run: () => attempt(() => shareText(weekText(t, who))),
    },
    {
      label: 'Add to calendar',
      detail: 'A calendar file with weekly events',
      icon: 'calendar',
      run: () => addToCalendar(t, who),
    },
  ]);
}

export function WeekView({ t, who, own }: { t: Timetable; who: Who; own?: boolean }) {
  const nav = useNav();
  const today = momentOf(useNow(60000)).day;
  const week = weekLoad(t, who);
  const days = week.map((d) => d.day);
  const first = () => {
    if (days.includes(today) && week.find((d) => d.day === today)!.lectures) return days.indexOf(today);
    return Math.max(
      0,
      week.findIndex((d) => d.lectures),
    );
  };
  const [index, setIndex] = useState(first);
  const [mode, setMode] = useState(layout);
  // A day tapped on the Today screen opens here, in "My week" only.
  useEffect(() => {
    if (!own || wanted === null) return;
    const i = days.indexOf(wanted);
    wanted = null;
    if (i >= 0) {
      setIndex(i);
      setMode('day');
    }
  });

  const lectures = week.reduce((n, d) => n + d.lectures, 0);
  const sittings = week.reduce((n, d) => n + d.sessions.length, 0);
  const working = week.filter((d) => d.lectures).length;
  const at = Math.min(index, week.length - 1);

  return (
    <>
      <div class="stats">
        <div class="stat">
          <b>{lectures}</b>
          <span>{lectures === 1 ? 'Lecture' : 'Lectures'}</span>
        </div>
        <div class="stat">
          <b>{sittings}</b>
          <span>{sittings === 1 ? 'Class' : 'Classes'}</span>
        </div>
        <div class="stat">
          <b>{working}</b>
          <span>{working === 1 ? 'Day' : 'Days'}</span>
        </div>
      </div>
      <Segmented
        options={[
          { value: 'day', label: 'By day' },
          { value: 'grid', label: 'Whole week' },
        ]}
        value={mode}
        onChange={(v) => setMode((layout = v))}
      />
      {mode === 'grid' ? (
        <>
          <WeekGrid t={t} who={who} days={days} nav={nav} today={today} />
          <p class="hint">Tap a box for the room, class and teacher.</p>
        </>
      ) : (
        <>
          <Chips
            options={week.map((d) => ({ value: String(d.day), label: SHORT_DAYS[d.day], count: d.lectures }))}
            value={String(week[at].day)}
            onChange={(v) => setIndex(days.indexOf(Number(v)))}
          />
          <Pager index={at} onIndex={(i) => (haptic(), setIndex(i))}>
            {week.map((d) => (
              <div key={d.day}>
                <p class="dayline">
                  <strong>{DAYS[d.day]}</strong>
                  <span>
                    {d.lectures
                      ? `${d.lectures} lecture${d.lectures === 1 ? '' : 's'}, ${clock(d.start)} to ${clock(d.end)}`
                      : 'Free'}
                  </span>
                </p>
                {/* Only nearby days are drawn, which keeps swiping quick. */}
                {Math.abs(week.indexOf(d) - at) <= 1 && <DayList t={t} sessions={d.sessions} who={who} nav={nav} />}
              </div>
            ))}
          </Pager>
        </>
      )}
    </>
  );
}

export function Week() {
  const nav = useNav();
  const t = db.timetable;
  const who = me(t);
  if (!t || !who)
    return (
      <Screen root title="My week">
        <Empty
          icon="calendar"
          title="No timetable yet"
          text={t ? 'Pick your name or class first.' : 'Import a timetable on the Today screen.'}
        >
          <button class="btn primary" onClick={() => (t ? askWho(nav) : nav.tab('today'))}>
            {t ? 'Choose' : 'Go to Today'}
          </button>
        </Empty>
      </Screen>
    );
  return (
    <Screen
      root
      title="My week"
      subtitle={label(who)}
      action={<NavButton icon="share" label="Share my week" onClick={() => shareWeek(t, who)} />}
    >
      <WeekView key={who.kind + who.name} t={t} who={who} own />
      <button class="btn plain" onClick={() => (haptic(), shareWeek(t, who))}>
        <Icon name="share" size={19} />
        Share or add to calendar
      </button>
    </Screen>
  );
}
