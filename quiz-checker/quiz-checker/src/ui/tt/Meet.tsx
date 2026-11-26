/** The times when several people, classes or rooms are all free. */
import { useState } from 'preact/hooks';
import {
  DAYS,
  clock,
  commonFree,
  freeRooms,
  teaching,
  weekDays,
  type Slot,
  type Timetable,
  type Who,
} from '../../core/timetable';
import { haptic } from '../../device';
import { shareText } from '../../share';
import { db } from '../../store';
import { Icon } from '../icons';
import { useNav, type Nav } from '../nav';
import { openSheet, showToast } from '../overlay';
import { Empty, Screen } from '../parts';
import { plural } from '../queries';
import { KINDS, label, openPicker, WhoIcon } from './shared';

const same = (a: Who, b: Who) => a.kind === b.kind && a.name === b.name;

function openSlot(t: Timetable, slot: Slot, whos: Who[], nav: Nav) {
  openSheet(`${DAYS[slot.day]}, ${clock(slot.start)}`, (close) => {
    const rooms = freeRooms(t, slot);
    const text = [
      `${DAYS[slot.day]}, ${clock(slot.start)} to ${clock(slot.end)}`,
      `Free: ${whos.map(label).join(', ')}`,
      rooms.length ? `Empty rooms: ${rooms.join(', ')}` : 'No room is empty then.',
    ].join('\n');
    return (
      <>
        <p class="muted">
          Everyone is free until {clock(slot.end)}.{' '}
          {rooms.length ? `${plural(rooms.length, 'room')} empty:` : 'No room is empty then.'}
        </p>
        <div class="group">
          {rooms.map((r) => (
            <button
              key={r}
              class="row"
              onClick={() => {
                haptic();
                close();
                nav.open({ name: 'who', who: { kind: 'room', name: r } });
              }}
            >
              <Icon name="door" />
              <span class="row-main">
                <span>{r}</span>
              </span>
              <Icon name="next" size={16} />
            </button>
          ))}
        </div>
        <button
          class="btn primary"
          onClick={async () => {
            try {
              showToast(await shareText(text));
            } catch (e) {
              showToast(`Could not share: ${(e as Error).message}`);
            }
          }}
        >
          <Icon name="share" size={19} />
          Send this time
        </button>
      </>
    );
  });
}

export function Meet({ initial }: { initial: Who[] }) {
  const nav = useNav();
  const t = db.timetable;
  const [whos, setWhos] = useState(initial);
  if (!t) return null;
  const days = weekDays(t);
  const periods = teaching(t);
  const free = whos.length ? commonFree(t, whos) : [];
  const isFree = (day: number, start: number) => free.find((s) => s.day === day && s.start === start);
  const add = () =>
    openPicker(
      'Who needs to be free?',
      ['teacher', 'class', 'room'],
      (who) => setWhos((list) => (list.some((x) => same(x, who)) ? list : [...list, who])),
      {
        hint: 'Add teachers, classes or a room. For a make-up class, add yourself and the class.',
      },
    );

  return (
    <Screen title="Free for all" subtitle="Times when nobody listed has a lesson">
      <div class="group">
        {whos.map((w) => (
          <div class="row static" key={w.kind + w.name}>
            <WhoIcon who={w} />
            <span class="row-main">
              <span>{label(w)}</span>
              <small>{KINDS[w.kind].one}</small>
            </span>
            <button
              class="round"
              aria-label={`Remove ${label(w)}`}
              onClick={() => (haptic(), setWhos(whos.filter((x) => !same(x, w))))}
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        ))}
        <button class="row add" onClick={() => (haptic(), add())}>
          <Icon name="plus" />
          <span class="row-main">
            <span>Add a teacher, class or room</span>
          </span>
        </button>
      </div>

      {whos.length < 1 ? (
        <Empty icon="classes" title="Add someone" text="Free times appear here." />
      ) : (
        <>
          <h2 class="heading counted">
            Free times <em class={`tag ${free.length ? 'good' : 'bad'}`}>{free.length}</em>
          </h2>
          <div class="heat" style={{ gridTemplateColumns: `46px repeat(${days.length}, minmax(0, 1fr))` }}>
            <span />
            {days.map((d) => (
              <b key={d}>{DAYS[d].slice(0, 3)}</b>
            ))}
            {periods.map((p) => [
              <small key={p.start}>{clock(p.start, false)}</small>,
              ...days.map((d) => {
                const slot = isFree(d, p.start);
                return slot ? (
                  <button
                    key={`${d}-${p.start}`}
                    class="open"
                    aria-label={`Free ${DAYS[d]} ${clock(p.start)}`}
                    onClick={() => (haptic(), openSlot(t, slot, whos, nav))}
                  >
                    <Icon name="check" size={16} />
                  </button>
                ) : (
                  <i key={`${d}-${p.start}`} />
                );
              }),
            ])}
          </div>
          <p class="hint">
            {free.length
              ? 'Tap a green box to see which rooms are empty then.'
              : 'There is no lecture slot when all of them are free. Try removing one.'}
          </p>
        </>
      )}
    </Screen>
  );
}
