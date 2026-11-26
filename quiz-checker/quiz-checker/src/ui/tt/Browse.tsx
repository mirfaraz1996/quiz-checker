/** Everything in the timetable, searchable, and the week of any one of them. */
import { useState } from 'preact/hooks';
import {
  availability,
  clock,
  compareGroups,
  momentOf,
  namesOf,
  parseGroup,
  parseSubject,
  sessionsFor,
  status,
  weekDays,
  type Timetable,
  type Who,
  type WhoKind,
} from '../../core/timetable';
import { haptic } from '../../device';
import { db } from '../../store';
import { me, setMe } from '../../tt/actions';
import { useNow } from '../../tt/clock';
import { Icon } from '../icons';
import { useNav, type Nav } from '../nav';
import { showToast } from '../overlay';
import { Chips, Empty, NavButton, Screen, Search, Segmented } from '../parts';
import { plural } from '../queries';
import { KINDS, label, matchesWho, WhoIcon } from './shared';
import { shareWeek, WeekView } from './Week';

const state = { kind: 'teacher' as WhoKind, program: '' };

const load = (t: Timetable, who: Who) => sessionsFor(t, who).reduce((n, s) => n + s.lectures, 0);

function summary(t: Timetable, who: Who, free: boolean | undefined) {
  const parts = [`${plural(load(t, who), 'lecture')} a week`];
  if (free !== undefined) parts.unshift(free ? 'Free now' : 'Busy now');
  return parts.join(', ');
}

function List({ t, who, nav, free }: { t: Timetable; who: Who; nav: Nav; free?: boolean }) {
  const subject = who.kind === 'subject' ? parseSubject(who.name) : null;
  const group = who.kind === 'class' ? parseGroup(who.name) : null;
  const title = group
    ? [group.semester ? `Semester ${group.semester}` : group.program, group.section ? `section ${group.section}` : '']
        .filter(Boolean)
        .join(', ')
    : label(who);
  const detail = group
    ? `${group.batch ? `${group.batch}, ` : ''}${plural(load(t, who), 'lecture')} a week`
    : subject
      ? [subject.code, subject.lab ? 'Lab' : '', plural(load(t, who), 'lecture')].filter(Boolean).join(', ')
      : summary(t, who, free);
  return (
    <button class="row person-row" onClick={() => (haptic(), nav.open({ name: 'who', who }))}>
      <WhoIcon who={who} />
      <span class="row-main">
        <span>{title}</span>
        <small>{detail}</small>
      </span>
      {free !== undefined && <i class={`status-dot ${free ? 'free' : ''}`} />}
      <Icon name="next" size={16} />
    </button>
  );
}

export function Browse() {
  const nav = useNav();
  const date = useNow(60000);
  const t = db.timetable;
  const [kind, setKind] = useState(state.kind);
  const [program, setProgram] = useState(state.program);
  const [query, setQuery] = useState('');
  if (!t || !t.lessons.length)
    return (
      <Screen root title="Browse">
        <Empty icon="classes" title="Import a timetable first" text="Then look up any teacher, class, room or subject.">
          <button class="btn primary" onClick={() => nav.tab('today')}>
            Go to Today
          </button>
        </Empty>
      </Screen>
    );

  const names = namesOf(t, kind).filter((name) => matchesWho({ kind, name }, query));
  // Who is busy this very minute, during teaching hours on a teaching day.
  const at = momentOf(date);
  const minute = Math.floor(at.minutes);
  const open = weekDays(t).includes(at.day) && t.periods.some((p) => !p.break && p.start <= minute && minute < p.end);
  const busy =
    open && (kind === 'teacher' || kind === 'room')
      ? new Set(
          availability(t, kind, at.day, minute, minute + 1)
            .filter((a) => !a.free)
            .map((a) => a.name),
        )
      : null;
  const programs = kind === 'class' ? [...new Set(namesOf(t, 'class').map((n) => parseGroup(n).program))] : [];
  const picked = programs.includes(program) ? program : '';

  const rows = (list: string[]) => (
    <div class="group">
      {list.map((name) => (
        <List key={name} t={t} who={{ kind, name }} nav={nav} free={busy ? !busy.has(name) : undefined} />
      ))}
    </div>
  );

  return (
    <Screen root title="Browse" subtitle={t.title || undefined}>
      <Segmented
        options={(['teacher', 'class', 'room', 'subject'] as const).map((k) => ({ value: k, label: KINDS[k].many }))}
        value={kind}
        onChange={(k) => {
          setKind((state.kind = k));
          setQuery('');
        }}
      />
      <Search value={query} placeholder={`Search ${KINDS[kind].many.toLowerCase()}`} onChange={setQuery} />
      {kind === 'class' ? (
        <>
          <Chips
            options={[{ value: '', label: 'All programs' }, ...programs.map((p) => ({ value: p, label: p }))]}
            value={picked}
            onChange={(p) => setProgram((state.program = p))}
          />
          {programs
            .filter((p) => !picked || p === picked)
            .map((p) => {
              const mine = names.filter((n) => parseGroup(n).program === p).sort(compareGroups);
              return mine.length ? (
                <div key={p}>
                  <h2 class="heading">{p}</h2>
                  {rows(mine)}
                </div>
              ) : null;
            })}
        </>
      ) : (
        names.length > 0 && rows(names)
      )}
      {!names.length && <p class="muted">Nothing matches “{query}”.</p>}
    </Screen>
  );
}

/** The week of one teacher, class, room or subject. */
export function WhoScreen({ who }: { who: Who }) {
  const nav = useNav();
  const date = useNow(30000);
  const t = db.timetable;
  if (!t) return null;
  const mine = me(t);
  const isMe = mine?.kind === who.kind && mine.name === who.name;
  const moment = momentOf(date);
  const s = status(t, who, moment);
  const current = s.current[0];
  const next = s.next;
  const nowLine =
    who.kind === 'subject'
      ? null
      : current
        ? `Busy until ${clock(current.end)}${who.kind !== 'room' && current.room ? ` in ${current.room}` : ''}`
        : next && next.daysAhead === 0
          ? `Free until ${clock(next.session.start)}`
          : 'Free for the rest of today';
  const person = who.kind === 'teacher' || who.kind === 'class';

  return (
    <Screen
      title={label(who)}
      subtitle={who.kind === 'class' ? who.name : KINDS[who.kind].one}
      action={<NavButton icon="share" label="Share this week" onClick={() => shareWeek(t, who)} />}
      class="whoview"
    >
      {nowLine && (
        <p class={`now-line ${current ? 'busy' : 'free'}`}>
          <i class={`status-dot ${current ? '' : 'free'}`} />
          {nowLine}
        </p>
      )}
      <WeekView t={t} who={who} />
      {who.kind !== 'subject' && (
        <button
          class="btn primary"
          onClick={() => (haptic(), nav.open({ name: 'meet', whos: mine && !isMe ? [mine, who] : [who] }))}
        >
          <Icon name="classes" size={20} />
          {mine && !isMe ? 'Find a time free for both of us' : 'Find free times with others'}
        </button>
      )}
      {person && !isMe && (
        <button
          class="btn plain"
          onClick={async () => {
            haptic('success');
            await setMe(who);
            showToast('This is now your timetable');
          }}
        >
          Make this my timetable
        </button>
      )}
    </Screen>
  );
}
