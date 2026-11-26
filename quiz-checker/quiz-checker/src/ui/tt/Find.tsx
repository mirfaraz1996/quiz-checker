/** Who is free: pick a day and a time, see teachers, rooms or classes. */
import { useState } from 'preact/hooks';
import {
  DAYS,
  SHORT_DAYS,
  availability,
  clock,
  momentOf,
  parseSubject,
  teaching,
  weekDays,
  type Availability,
  type Timetable,
  type Who,
  type WhoKind,
} from '../../core/timetable';
import { haptic } from '../../device';
import { db } from '../../store';
import { me } from '../../tt/actions';
import { now } from '../../tt/clock';
import { Icon } from '../icons';
import { useNav, type Nav } from '../nav';
import { Chips, Empty, NavButton, Screen, Search, Segmented, Stepper } from '../parts';
import { plural } from '../queries';
import { groupsText, KINDS, label, matchesWho, WhoIcon } from './shared';

interface Choice {
  day: number;
  slot: number;
  length: number;
  kind: WhoKind;
}

/** The lecture running now, or the next one coming up. */
export function slotNow(t: Timetable): { day: number; slot: number } {
  const at = momentOf(now());
  const slots = teaching(t);
  const days = weekDays(t);
  const today = slots.findIndex((p) => at.minutes < p.end);
  if (days.includes(at.day) && today >= 0) return { day: at.day, slot: today };
  const next = days.find((d) => d > at.day) ?? days[0];
  return { day: next, slot: 0 };
}

// Kept while the app is open, so going to a result and back does not lose the question.
let kept: Choice | null = null;

function Row({ kind, a, nav }: { kind: WhoKind; a: Availability; nav: Nav }) {
  const who: Who = { kind, name: a.name };
  const doing = a.lessons[0];
  const detail = a.free
    ? a.until === null
      ? 'Free for the rest of the day'
      : `Free until ${clock(a.until)}`
    : [
        parseSubject(doing.subject).title,
        kind === 'room' ? doing.teacher : doing.room,
        kind === 'teacher' ? groupsText(doing.groups) : '',
      ]
        .filter(Boolean)
        .join(', ');
  return (
    <button class={`row person-row ${a.free ? 'free' : 'busy'}`} onClick={() => (haptic(), nav.open({ name: 'who', who }))}>
      <WhoIcon who={who} />
      <span class="row-main">
        <span>{label(who)}</span>
        <small>{detail}</small>
        {!a.free && a.until !== null && <small class="back-at">Free from {clock(a.until)}</small>}
      </span>
      <Icon name="next" size={16} />
    </button>
  );
}

export function Find() {
  const nav = useNav();
  const t = db.timetable;
  const [choice, setChoice] = useState<Choice | null>(kept);
  const [query, setQuery] = useState('');
  const [showBusy, setShowBusy] = useState(false);
  if (!t || !t.lessons.length)
    return (
      <Screen root title="Who’s free">
        <Empty
          icon="search"
          title="Import a timetable first"
          text="Then see which teachers, rooms and classes are free at any time."
        >
          <button class="btn primary" onClick={() => nav.tab('today')}>
            Go to Today
          </button>
        </Empty>
      </Screen>
    );

  const slots = teaching(t);
  const days = weekDays(t);
  const c: Choice = choice ?? { ...slotNow(t), length: 1, kind: 'teacher' };
  const slot = Math.min(c.slot, slots.length - 1);
  const day = days.includes(c.day) ? c.day : days[0];
  const length = Math.min(c.length, slots.length - slot);
  const set = (change: Partial<Choice>) => {
    kept = { ...c, ...change };
    setChoice(kept);
  };
  const start = slots[slot].start;
  const end = slots[slot + length - 1].end;
  const all = availability(t, c.kind, day, start, end).filter((a) => matchesWho({ kind: c.kind, name: a.name }, query));
  // The ones free longest are the most useful, so they come first.
  const free = all.filter((a) => a.free).sort((a, b) => (b.until ?? 1e4) - (a.until ?? 1e4));
  const busy = all.filter((a) => !a.free).sort((a, b) => (a.until ?? 0) - (b.until ?? 0));
  const many = KINDS[c.kind].many.toLowerCase();

  return (
    <Screen
      root
      title="Who’s free"
      action={<NavButton icon="clock" label="Show right now" onClick={() => set({ ...slotNow(t), length: 1 })} />}
    >
      <Segmented
        options={(['teacher', 'room', 'class'] as const).map((k) => ({ value: k, label: KINDS[k].many }))}
        value={c.kind as 'teacher' | 'room' | 'class'}
        onChange={(kind) => set({ kind })}
      />
      <Chips
        options={days.map((d) => ({ value: String(d), label: SHORT_DAYS[d] }))}
        value={String(day)}
        onChange={(v) => set({ day: Number(v) })}
      />
      <div class="slots" role="radiogroup" aria-label="Starting time">
        {slots.map((p, i) => (
          <button
            key={p.start}
            role="radio"
            aria-checked={i === slot}
            class={i === slot ? 'on' : i > slot && i < slot + length ? 'in' : ''}
            onClick={() => (haptic(), set({ slot: i }))}
          >
            {clock(p.start, false)}
          </button>
        ))}
      </div>
      <div class="group">
        <div class="row static">
          <span class="row-main">
            <span>For {plural(length, 'lecture')}</span>
            <small>
              {DAYS[day]}, {clock(start)} to {clock(end)}
            </small>
          </span>
          <Stepper
            label="Number of lectures"
            value={length}
            min={1}
            max={slots.length - slot}
            onChange={(n) => set({ length: n })}
          />
        </div>
      </div>
      <button class="meet-card" onClick={() => (haptic(), nav.open({ name: 'meet', whos: me(t) ? [me(t)!] : [] }))}>
        <span>
          <Icon name="classes" size={22} />
        </span>
        <span>
          <strong>Find a time for everyone</strong>
          <small>Meetings and make-up classes</small>
        </span>
        <Icon name="next" size={16} />
      </button>

      <Search value={query} placeholder={`Search ${many}`} onChange={setQuery} />
      <h2 class="heading counted">
        Free <em class="tag good">{free.length}</em>
      </h2>
      {free.length ? (
        <div class="group">
          {free.map((a) => (
            <Row key={a.name} kind={c.kind} a={a} nav={nav} />
          ))}
        </div>
      ) : (
        <p class="muted">{query ? `No free ${many} match “${query}”.` : `No ${many} are free then.`}</p>
      )}
      <button
        class="heading counted fold-head"
        aria-expanded={showBusy || !!query}
        onClick={() => (haptic(), setShowBusy(!showBusy))}
      >
        Busy <em class="tag">{busy.length}</em>
        <Icon name="down" size={16} />
      </button>
      {(showBusy || query) && busy.length > 0 && (
        <div class="group">
          {busy.map((a) => (
            <Row key={a.name} kind={c.kind} a={a} nav={nav} />
          ))}
        </div>
      )}
      <p class="hint">
        Based only on the {plural(t.teachers.length, 'teacher')} in your imported timetable. Lessons from other departments are
        not included.
      </p>
    </Screen>
  );
}
