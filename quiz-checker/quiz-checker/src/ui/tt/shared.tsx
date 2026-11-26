/** Pieces the timetable screens have in common. */
import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import {
  DAYS,
  clock,
  duration,
  namesOf,
  parseSubject,
  periodsOf,
  sessionsFor,
  shortGroup,
  span,
  teacherNames,
  type Session,
  type Timetable,
  type Who,
  type WhoKind,
} from '../../core/timetable';
import { haptic } from '../../device';
import { db } from '../../store';
import { removeLessons } from '../../tt/actions';
import { Icon, type IconName } from '../icons';
import type { Nav } from '../nav';
import { openSheet, showToast } from '../overlay';
import { Avatar, Empty, Search, Segmented } from '../parts';
import { openLessonForm } from './LessonForm';

export const KINDS: Record<WhoKind, { one: string; many: string; icon: IconName }> = {
  teacher: { one: 'Teacher', many: 'Teachers', icon: 'user' },
  class: { one: 'Class', many: 'Classes', icon: 'classes' },
  room: { one: 'Room', many: 'Rooms', icon: 'door' },
  subject: { one: 'Subject', many: 'Subjects', icon: 'book' },
};

export const label = (who: Who) =>
  who.kind === 'class' ? shortGroup(who.name) : who.kind === 'subject' ? parseSubject(who.name).title : who.name;

export const groupsText = (groups: string[]) => groups.map(shortGroup).join(', ');

const HUES = [228, 168, 268, 24, 198, 330, 130, 45, 0, 290];

/** Each subject keeps one colour; a lab shares the colour of its lectures. */
export function subjectHue(subject: string): number {
  const name = parseSubject(subject)
    .title.replace(/\(.*?\)/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
  const sum = [...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 11);
  return HUES[sum % HUES.length];
}

export const hue = (subject: string) => ({ '--hue': subjectHue(subject) }) as JSX.CSSProperties;

export function shortSubject(subject: string): string {
  const { title, lab } = parseSubject(subject);
  const plain = title.replace(/\(.*?\)/g, '').trim();
  const words = plain.split(/[\s/&-]+/).filter((w) => w && !/^(and|of|the|to|for|an|a)$/i.test(w));
  const short =
    words.length > 1 ? words.map((w) => (w === w.toUpperCase() ? w : w[0].toUpperCase())).join('') : plain.slice(0, 6);
  return lab ? `${short} lab` : short;
}

export function shortRoom(room: string): string {
  const rest = room.replace(/^\s*[A-Z]\d+\s*-\s*/, '');
  if (/^LR\b/i.test(rest)) {
    const building = room.match(/^\s*([A-Z]\d+)\s*-/)?.[1];
    return `${building ? `${building} ` : ''}${rest.replace(/^LR\s*/i, '')}`;
  }
  return rest.replace(/^Computer\s+/i, '');
}

/** What a card says under the subject, leaving out what the screen is already about. */
export function detailOf(s: Session, who: Who | null): string[] {
  const parts: string[] = [];
  if (who?.kind !== 'room') parts.push(s.room || 'No room given');
  if (who?.kind !== 'teacher') parts.push(teacherNames(s));
  if (who?.kind !== 'class' && s.groups.length) parts.push(groupsText(s.groups));
  return parts;
}

export function openSession(nav: Nav, s: Session) {
  openSheet(parseSubject(s.subject).title, (close) => {
    const subject = parseSubject(s.subject);
    const go = (who: Who) => () => {
      haptic();
      close();
      nav.open({ name: 'who', who });
    };
    const link = (who: Who, detail?: string) => (
      <button class="row" key={who.kind + who.name} onClick={go(who)}>
        <Icon name={KINDS[who.kind].icon} />
        <span class="row-main">
          <span class="wrap">{who.kind === 'subject' ? 'All sittings of this subject' : who.name}</span>
          <small>{detail ?? KINDS[who.kind].one}</small>
        </span>
        <Icon name="next" size={16} />
      </button>
    );
    return (
      <>
        <div class="when" style={hue(s.subject)}>
          <strong>
            {DAYS[s.day]}, {span(s.start, s.end)}
          </strong>
          <span>
            {[
              subject.code,
              subject.note && (/\+/.test(subject.note) ? `credit ${subject.note}` : subject.note),
              `${s.lectures} lecture${s.lectures === 1 ? '' : 's'}`,
              duration(s.end - s.start),
              s.manual ? 'added by you' : '',
            ]
              .filter(Boolean)
              .join(', ')}
          </span>
        </div>
        <div class="group">
          {s.room && link({ kind: 'room', name: s.room })}
          {s.teachers.map((name) => link({ kind: 'teacher', name }))}
          {s.groups.map((g) => link({ kind: 'class', name: g }))}
          {link({ kind: 'subject', name: s.subject }, 'Subject')}
        </div>
        {s.teachers.length > 1 ? (
          <p class="hint center">Two or more teachers share this lesson. To change it, open one teacher’s week.</p>
        ) : (
          <div class="pair">
            <button
              class="btn plain"
              onClick={() => {
                close();
                setTimeout(() => {
                  const undo = removeLessons(s.ids);
                  haptic('bump');
                  showToast('Lesson removed', { label: 'Undo', run: undo });
                }, 60);
              }}
            >
              Remove
            </button>
            <button
              class="btn primary"
              onClick={() => {
                close();
                setTimeout(() => openLessonForm(s), 60);
              }}
            >
              Edit lesson
            </button>
          </div>
        )}
      </>
    );
  });
}

export function SessionCard(props: { s: Session; who: Who | null; nav: Nav; state?: 'done' | 'now' | 'next'; left?: number }) {
  const { s } = props;
  const subject = parseSubject(s.subject);
  return (
    <button class={`lesson ${props.state ?? ''}`} style={hue(s.subject)} onClick={() => (haptic(), openSession(props.nav, s))}>
      <span class="lesson-time">
        <b>{clock(s.start, false)}</b>
        <small>{clock(s.end, false)}</small>
      </span>
      <span class="lesson-body">
        <strong>{subject.title}</strong>
        {detailOf(s, props.who).map((d, i) => (
          <span key={i}>{d}</span>
        ))}
        <span class="lesson-tags">
          {props.state === 'now' && <em class="tag live">Now, {duration(Math.ceil(props.left ?? 0))} left</em>}
          {props.state === 'next' && <em class="tag live">Next</em>}
          {subject.lab && <em class="tag">Lab</em>}
          {s.lectures > 1 && <em class="tag">{s.lectures} lectures</em>}
        </span>
      </span>
    </button>
  );
}

/** One day's sessions in order, with the gaps between them spelled out. */
export function DayList(props: { t: Timetable; sessions: Session[]; who: Who | null; nav: Nav; now?: number; next?: Session }) {
  const { sessions, now } = props;
  if (!sessions.length)
    return (
      <div class="free-day">
        <Icon name="sun" size={26} />
        <span>No classes this day.</span>
      </div>
    );
  const breaks = periodsOf(props.t).filter((p) => p.break);
  const gap = (from: number, to: number) => {
    const resting = breaks.filter((p) => p.start >= from && p.end <= to).reduce((n, p) => n + p.end - p.start, 0);
    const free = to - from;
    if (free <= 0) return null;
    const onlyBreak = free - resting < 5;
    return (
      <div class={`gap ${now !== undefined && now >= from && now < to ? 'now' : ''}`} key={`gap${from}`}>
        <span>
          {onlyBreak ? 'Break' : 'Free'} for {duration(free)}
        </span>
      </div>
    );
  };
  return (
    <div class="daylist">
      {sessions.flatMap((s, i) => {
        const before = i ? gap(Math.max(...sessions.slice(0, i).map((x) => x.end)), s.start) : null;
        const state =
          now === undefined ? undefined : now >= s.end ? 'done' : now >= s.start ? 'now' : s === props.next ? 'next' : undefined;
        return [
          before,
          <SessionCard key={s.ids[0]} s={s} who={props.who} nav={props.nav} state={state} left={s.end - (now ?? 0)} />,
        ];
      })}
    </div>
  );
}

/** The week as a wall chart: days across, lectures down. */
export function WeekGrid(props: { t: Timetable; who: Who; days: number[]; nav: Nav; today?: number }) {
  const periods = periodsOf(props.t);
  const all = sessionsFor(props.t, props.who);
  const rows = periods.map((p) => (p.break ? '14px' : '58px')).join(' ');
  const place = (s: Session) => {
    const covered = periods.map((p, i) => ({ p, i })).filter(({ p }) => Math.min(p.end, s.end) > Math.max(p.start, s.start));
    return covered.length ? [covered[0].i, covered[covered.length - 1].i] : null;
  };
  return (
    <div
      class="weekgrid"
      style={{ gridTemplateColumns: `34px repeat(${props.days.length}, minmax(0, 1fr))`, gridTemplateRows: `24px ${rows}` }}
    >
      {props.days.map((d, x) => (
        <b key={d} class={`wg-day ${d === props.today ? 'today' : ''}`} style={{ gridColumn: x + 2, gridRow: 1 }}>
          {DAYS[d].slice(0, 3)}
        </b>
      ))}
      {periods.map((p, y) =>
        p.break ? (
          <i key={`b${y}`} class="wg-break" style={{ gridColumn: '1 / -1', gridRow: y + 2 }} />
        ) : (
          [
            <small key={`t${y}`} class="wg-time" style={{ gridColumn: 1, gridRow: y + 2 }}>
              {clock(p.start, false)}
            </small>,
            ...props.days.map((d, x) => <i key={`c${y}-${d}`} class="wg-empty" style={{ gridColumn: x + 2, gridRow: y + 2 }} />),
          ]
        ),
      )}
      {props.days.flatMap((d, x) => {
        const today = all.filter((s) => s.day === d);
        return today.flatMap((s) => {
          const at = place(s);
          if (!at) return [];
          // Two lessons at the same time share the column.
          const rivals = today.filter((o) => o.start < s.end && s.start < o.end);
          const n = rivals.length;
          const k = rivals.indexOf(s);
          return [
            <button
              key={s.ids[0]}
              class={`wg-lesson ${n > 1 ? 'split' : ''}`}
              style={{
                ...(hue(s.subject) as object),
                gridColumn: x + 2,
                gridRow: `${at[0] + 2} / ${at[1] + 3}`,
                width: n > 1 ? `calc(${100 / n}% - 1px)` : undefined,
                marginLeft: n > 1 ? `${(100 / n) * k}%` : undefined,
              }}
              aria-label={`${DAYS[d]} ${span(s.start, s.end)}, ${s.subject}`}
              onClick={() => (haptic(), openSession(props.nav, s))}
            >
              <b>{shortSubject(s.subject)}</b>
              <span>
                {props.who.kind === 'room' ? s.teachers.map((n) => n.replace(/^\S+\.\s*/, '')).join(', ') : shortRoom(s.room)}
              </span>
              {props.who.kind === 'teacher' && s.groups[0] && (
                <small>{shortGroup(s.groups[0]).split(' ').slice(-2).join(' ')}</small>
              )}
            </button>,
          ];
        });
      })}
    </div>
  );
}

export function WhoIcon({ who }: { who: Who }) {
  if (who.kind === 'teacher') return <Avatar name={who.name.replace(/^(?:\S+\.\s*)+/, '')} size={38} />;
  return (
    <span class="who-icon" style={who.kind === 'subject' ? hue(who.name) : undefined}>
      <Icon name={KINDS[who.kind].icon} size={19} />
    </span>
  );
}

const matches = (text: string, query: string) => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = text.toLowerCase();
  return words.every((w) => hay.includes(w));
};

export const matchesWho = (who: Who, query: string) => matches(`${who.name} ${label(who)}`, query);

function Picker(props: { kinds: WhoKind[]; selected?: Who | null; onPick: (who: Who) => void; hint?: string }) {
  const t = db.timetable;
  const [kind, setKind] = useState<WhoKind>(
    props.selected && props.kinds.includes(props.selected.kind) ? props.selected.kind : props.kinds[0],
  );
  const [query, setQuery] = useState('');
  if (!t) return <Empty icon="calendar" title="No timetable" text="Import a timetable first." />;
  const list = namesOf(t, kind)
    .map((name) => ({ kind, name }) as Who)
    .filter((w) => matchesWho(w, query));
  return (
    <>
      {props.hint && <p class="muted">{props.hint}</p>}
      {props.kinds.length > 1 && (
        <Segmented options={props.kinds.map((k) => ({ value: k, label: KINDS[k].one }))} value={kind} onChange={setKind} />
      )}
      <Search value={query} placeholder={`Search ${KINDS[kind].many.toLowerCase()}`} onChange={setQuery} />
      <div class="group picklist tall">
        {list.map((w) => {
          const chosen = props.selected?.kind === w.kind && props.selected.name === w.name;
          return (
            <button key={w.name} class="row" onClick={() => (haptic('bump'), props.onPick(w))}>
              <WhoIcon who={w} />
              <span class="row-main">
                <span>{label(w)}</span>
                {w.kind === 'class' && <small>{w.name}</small>}
              </span>
              {chosen && <Icon name="check" />}
            </button>
          );
        })}
        {!list.length && <p class="row static muted">Nothing matches “{query}”.</p>}
      </div>
    </>
  );
}

export function openPicker(
  title: string,
  kinds: WhoKind[],
  onPick: (who: Who) => void,
  more: { selected?: Who | null; hint?: string } = {},
) {
  openSheet(title, (close) => (
    <Picker
      kinds={kinds}
      {...more}
      onPick={(who) => {
        close();
        onPick(who);
      }}
    />
  ));
}
