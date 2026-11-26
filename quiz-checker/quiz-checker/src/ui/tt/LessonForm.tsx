/** Adding a lesson by hand, or correcting one, with a warning about double bookings. */
import { useState } from 'preact/hooks';
import {
  DAYS,
  classNames,
  clashesWith,
  clock,
  parseSubject,
  roomNames,
  shortGroup,
  subjectNames,
  teaching,
  type Lesson,
  type Session,
} from '../../core/timetable';
import { haptic } from '../../device';
import { db } from '../../store';
import { me, saveLesson } from '../../tt/actions';
import { openSheet, showToast } from '../overlay';
import { Field } from '../parts';

const NEW = '\u0000new';

function Form({ lesson, close }: { lesson?: Session; close: () => void }) {
  const t = db.timetable!;
  const slots = teaching(t);
  const who = me(t);
  const slotAt = (minute: number, end: boolean) => {
    const i = slots.findIndex((p) => (end ? p.end >= minute : p.end > minute));
    return i < 0 ? slots.length - 1 : i;
  };
  const [teacher, setTeacher] = useState(lesson?.teacher ?? (who?.kind === 'teacher' ? who.name : (t.teachers[0] ?? NEW)));
  const [fresh, setFresh] = useState('');
  const [day, setDay] = useState(lesson?.day ?? 0);
  const [from, setFrom] = useState(lesson ? slotAt(lesson.start, false) : 0);
  const [to, setTo] = useState(lesson ? slotAt(lesson.end, true) : 0);
  const [subject, setSubject] = useState(lesson?.subject ?? '');
  const [room, setRoom] = useState(lesson?.room ?? '');
  const [groups, setGroups] = useState<string[]>(lesson?.groups ?? (who?.kind === 'class' ? [who.name] : []));
  const [typed, setTyped] = useState('');

  const name = teacher === NEW ? fresh.trim() : teacher;
  const last = Math.max(from, to);
  const draft: Lesson = {
    id: 'draft',
    teacher: name,
    day,
    start: slots[from].start,
    end: slots[last].end,
    subject: subject.trim(),
    room: room.trim(),
    groups: typed.trim() ? [...groups, typed.trim()] : groups,
  };
  const others = { ...t, lessons: t.lessons.filter((l) => !lesson?.ids.includes(l.id)) };
  const found = name ? clashesWith(others, draft) : [];
  const valid = !!name && !!draft.subject;

  const save = async (e: Event) => {
    e.preventDefault();
    if (!valid) return;
    haptic('success');
    close();
    const { id: _, ...values } = draft;
    await saveLesson(values, lesson?.ids);
    showToast(lesson ? 'Lesson saved' : 'Lesson added');
  };

  return (
    <form onSubmit={save}>
      <Field label="Subject">
        <input
          value={subject}
          list="tt-subjects"
          placeholder="Software Engineering"
          onInput={(e) => setSubject(e.currentTarget.value)}
        />
      </Field>
      <datalist id="tt-subjects">
        {subjectNames(t).map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <Field label="Teacher">
        <select value={teacher} onChange={(e) => setTeacher(e.currentTarget.value)}>
          {t.teachers.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
          <option value={NEW}>Someone new</option>
        </select>
      </Field>
      {teacher === NEW && (
        <Field label="New teacher’s name">
          <input value={fresh} onInput={(e) => setFresh(e.currentTarget.value)} />
        </Field>
      )}
      <Field label="Day">
        <select value={String(day)} onChange={(e) => setDay(Number(e.currentTarget.value))}>
          {DAYS.map((d, i) => (
            <option key={d} value={String(i)}>
              {d}
            </option>
          ))}
        </select>
      </Field>
      <div class="two">
        <Field label="Starts">
          <select
            value={String(from)}
            onChange={(e) => {
              const next = Number(e.currentTarget.value);
              setTo(Math.min(slots.length - 1, next + last - from));
              setFrom(next);
            }}
          >
            {slots.map((p, i) => (
              <option key={p.start} value={String(i)}>
                {clock(p.start)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Ends">
          <select value={String(last)} onChange={(e) => setTo(Number(e.currentTarget.value))}>
            {slots.map((p, i) =>
              i >= from ? (
                <option key={p.end} value={String(i)}>
                  {clock(p.end)}
                </option>
              ) : null,
            )}
          </select>
        </Field>
      </div>
      <Field label="Room">
        <input value={room} list="tt-rooms" placeholder="Room 101" onInput={(e) => setRoom(e.currentTarget.value)} />
      </Field>
      <datalist id="tt-rooms">
        {roomNames(t).map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>
      {groups.length > 0 && (
        <div class="picked" aria-label="Classes attending">
          {groups.map((g) => (
            <button
              type="button"
              key={g}
              aria-label={`Remove ${g}`}
              onClick={() => (haptic(), setGroups(groups.filter((x) => x !== g)))}
            >
              {shortGroup(g)} <span aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      )}
      <Field label="Add a class">
        <select
          value=""
          onChange={(e) => {
            const g = e.currentTarget.value;
            if (g) setGroups(groups.includes(g) ? groups : [...groups, g]);
            e.currentTarget.value = '';
          }}
        >
          <option value="">Choose from the timetable</option>
          {classNames(t).map((g) => (
            <option key={g} value={g}>
              {shortGroup(g)}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Or type a new class">
        <input value={typed} onInput={(e) => setTyped(e.currentTarget.value)} />
      </Field>

      {found.length > 0 && (
        <div class="notice" role="alert">
          <span>
            {found.slice(0, 4).map((c, i) => (
              <span class="line" key={i}>
                {c.kind === 'class' ? shortGroup(c.name) : c.name} already has {parseSubject(c.b.subject).title} at{' '}
                {clock(c.b.start)}.
              </span>
            ))}
          </span>
        </div>
      )}
      <button class="btn primary" disabled={!valid}>
        {found.length ? 'Save anyway' : lesson ? 'Save lesson' : 'Add lesson'}
      </button>
    </form>
  );
}

export const openLessonForm = (lesson?: Session) =>
  openSheet(lesson ? 'Edit lesson' : 'New lesson', (close) => <Form lesson={lesson} close={close} />);
