/** The first timetable screen: what is on now, what is next, and the rest of the day. */
import { useState } from 'preact/hooks';
import {
  DAYS,
  LEADS,
  clock,
  duration,
  momentOf,
  parseSubject,
  periodsOf,
  status,
  teacherNames,
  weekLoad,
  type Session,
  type Status,
  type Timetable,
  type Who,
} from '../../core/timetable';
import { haptic } from '../../device';
import { db } from '../../store';
import { me, setMe, setRemind, loadSampleTimetable } from '../../tt/actions';
import { useNow } from '../../tt/clock';
import { permission } from '../../tt/reminders';
import { Icon } from '../icons';
import { useNav } from '../nav';
import { showToast } from '../overlay';
import { Chips, Empty, Screen, Toggle } from '../parts';
import { askWho, ImportButton } from './importFlow';
import { DayList, groupsText, label, openPicker, openSession } from './shared';
import { showDay } from './Week';

/** Minutes and seconds when it is close, words when it is not. */
export function countdown(minutes: number): string {
  if (minutes >= 60) return duration(Math.ceil(minutes));
  const seconds = Math.max(0, Math.ceil(minutes * 60));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function whenWords(daysAhead: number, day: number) {
  return daysAhead === 0 ? 'today' : daysAhead === 1 ? 'tomorrow' : `on ${DAYS[day]}`;
}

/** The whole day as a strip: lessons as blocks, and a red line for this moment. */
function Ribbon({ t, sessions, at }: { t: Timetable; sessions: Session[]; at: number | null }) {
  const periods = periodsOf(t);
  const from = Math.min(periods[0].start, ...sessions.map((s) => s.start));
  const to = Math.max(periods[periods.length - 1].end, ...sessions.map((s) => s.end));
  const x = (m: number) => `${((m - from) / (to - from)) * 100}%`;
  const w = (a: number, b: number) => `${((b - a) / (to - from)) * 100}%`;
  return (
    <div class="ribbon" aria-hidden="true">
      <div class="ribbon-track">
        {periods
          .filter((p) => p.break)
          .map((p) => (
            <i key={p.start} class="rest" style={{ left: x(p.start), width: w(p.start, p.end) }} />
          ))}
        {sessions.map((s) => (
          <b
            key={s.ids[0]}
            class={at !== null && s.end <= at ? 'done' : ''}
            style={{ left: x(s.start), width: w(s.start, s.end) }}
          />
        ))}
        {at !== null && at >= from && at <= to && <span class="ribbon-now" style={{ left: x(at) }} />}
      </div>
      <div class="ribbon-ends">
        <small>{clock(from)}</small>
        <small>{clock(to)}</small>
      </div>
    </div>
  );
}

function NowCard({ t, who, state, at }: { t: Timetable; who: Who; state: Status; at: number }) {
  const nav = useNav();
  const current = state.current[0];
  const next = state.next;
  const later = next && next.daysAhead === 0 ? next : null;
  const focus = current ?? later?.session;
  const sub = (s: Session) =>
    [s.room, who.kind === 'teacher' ? groupsText(s.groups) : teacherNames(s)].filter(Boolean).join(', ');

  if (!focus) {
    const worked = state.today.length > 0;
    return (
      <section class="nowcard calm">
        <div class="now-head">
          <span class="now-mark">
            <Icon name={worked ? 'check' : 'sun'} size={30} />
          </span>
          <div>
            <h2>{worked ? 'Done for today' : 'No classes today'}</h2>
            <p>
              {next
                ? `Next is ${whenWords(next.daysAhead, next.session.day)} at ${clock(next.session.start)}, in ${duration(next.inMinutes)}.`
                : 'There are no lessons in this timetable.'}
            </p>
          </div>
        </div>
        {next && (
          <button class="now-next" onClick={() => (haptic(), openSession(nav, next.session))}>
            <span>
              <strong>{parseSubject(next.session.subject).title}</strong>
              <small>{sub(next.session)}</small>
            </span>
            <Icon name="next" size={16} />
          </button>
        )}
      </section>
    );
  }

  const remaining = current ? current.end - at : later!.inMinutes;
  const after = current && later ? later : null;
  return (
    <section class={`nowcard ${current ? 'live' : ''} ${!current && remaining <= 10 ? 'soon' : ''}`}>
      <button class="now-main" onClick={() => (haptic(), openSession(nav, focus))}>
        <span class="now-label">{current ? 'In class, ends in' : 'Next class starts in'}</span>
        <span class="now-count" role="timer">
          {countdown(remaining)}
        </span>
        <strong>
          {parseSubject(focus.subject).title}
          {parseSubject(focus.subject).lab && !/lab/i.test(parseSubject(focus.subject).title) ? ' (Lab)' : ''}
        </strong>
        <span class="now-detail">{sub(focus)}</span>
        <span class="now-detail">
          {clock(focus.start)} to {clock(focus.end)}
        </span>
      </button>
      <Ribbon t={t} sessions={state.today} at={at} />
      {after && (
        <button class="now-next" onClick={() => (haptic(), openSession(nav, after.session))}>
          <span>
            <strong>Then {parseSubject(after.session.subject).title}</strong>
            <small>
              {clock(after.session.start)}
              {after.session.room ? ` in ${after.session.room}` : ''}
            </small>
          </span>
          <Icon name="next" size={16} />
        </button>
      )}
    </section>
  );
}

export function RemindPanel({ t }: { t: Timetable }) {
  const [blocked, setBlocked] = useState(false);
  const toggle = async (on: boolean) => {
    // Ask iPhone first, so reminders are only switched on once they can arrive.
    const state = on ? await permission(true).catch(() => 'denied' as const) : 'granted';
    setBlocked(state === 'denied');
    if (state === 'denied' || state === 'ask') return;
    await setRemind({ on });
    if (state === 'unavailable') showToast('Notifications arrive in the installed iPhone app.');
  };
  return (
    <div class="panel remind">
      <div class="remind-head">
        <span class="row-main">
          <span>Remind me before class</span>
          <small>{t.remind.on ? `${t.remind.lead} minutes before each class` : 'Notifications are off'}</small>
        </span>
        <Toggle label="Remind me before class" checked={t.remind.on} onChange={toggle} />
      </div>
      {t.remind.on && (
        <Chips
          options={LEADS.map((n) => ({ value: String(n), label: `${n} min` }))}
          value={String(t.remind.lead)}
          onChange={(v) => setRemind({ lead: Number(v) })}
        />
      )}
      {blocked && <p class="error">iPhone is blocking them. Allow notifications in Settings, under Quiz Checker.</p>}
    </div>
  );
}

function Welcome() {
  const nav = useNav();
  return (
    <Empty
      icon="calendar"
      title="Add your timetable"
      text="Import the teachers’ timetable PDF to see your classes, countdowns and who is free."
    >
      <ImportButton nav={nav} class="btn primary">
        <Icon name="file" size={20} />
        Import a PDF
      </ImportButton>
      <button
        class="btn plain"
        onClick={async () => {
          haptic('success');
          await loadSampleTimetable();
        }}
      >
        Try a sample timetable
      </button>
    </Empty>
  );
}

export function Today() {
  const nav = useNav();
  const date = useNow(1000);
  const t = db.timetable;
  const who = me(t);
  const moment = momentOf(date);
  const subtitle = date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

  if (!t || !t.lessons.length)
    return (
      <Screen root title="Today" subtitle={subtitle}>
        <Welcome />
      </Screen>
    );
  if (!who)
    return (
      <Screen root title="Today" subtitle={subtitle}>
        <Empty icon="user" title="Whose timetable is this?" text="Pick your name or your class to see your own days.">
          <button class="btn primary" onClick={() => askWho(nav)}>
            Choose
          </button>
        </Empty>
      </Screen>
    );

  const state = status(t, who, moment);
  // With nothing today, show the next day that has something.
  const showing = state.today.length
    ? state.today
    : state.next
      ? status(t, who, { day: state.next.session.day, minutes: 0 }).today
      : [];
  const isToday = state.today.length > 0;
  const week = weekLoad(t, who);
  const most = Math.max(1, ...week.map((d) => d.lectures));

  return (
    <Screen root title="Today" subtitle={subtitle} class="today">
      <button
        class="person"
        onClick={() => (haptic(), openPicker('Show timetable for', ['teacher', 'class'], setMe, { selected: who }))}
      >
        <Icon name={who.kind === 'teacher' ? 'user' : 'classes'} size={17} />
        <span>{label(who)}</span>
        <Icon name="down" size={14} />
      </button>
      <NowCard t={t} who={who} state={state} at={moment.minutes} />

      {showing.length > 0 && (
        <>
          <h2 class="heading">{isToday ? 'Today’s classes' : `${DAYS[showing[0].day]}’s classes`}</h2>
          <DayList
            t={t}
            sessions={showing}
            who={who}
            nav={nav}
            now={isToday ? moment.minutes : undefined}
            next={state.next?.daysAhead === 0 ? state.next.session : undefined}
          />
        </>
      )}

      <h2 class="heading">This week</h2>
      <div class="weekstrip">
        {week.map((d) => (
          <button
            key={d.day}
            class={d.day === moment.day ? 'today' : ''}
            aria-label={`${DAYS[d.day]}, ${d.lectures} lectures`}
            onClick={() => (haptic(), showDay(d.day), nav.tab('week'))}
          >
            <b>{d.lectures}</b>
            <span>
              <i style={{ height: `${(d.lectures / most) * 100}%` }} />
            </span>
            <small>{DAYS[d.day].slice(0, 3)}</small>
          </button>
        ))}
      </div>
      <RemindPanel t={t} />
    </Screen>
  );
}
