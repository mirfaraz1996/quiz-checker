// Changes to the saved timetable.
import { addImport, exists, sortTeachers, type Imported, type Lesson, type Timetable, type Who } from '../core/timetable';
import { db, newId, update } from '../store';
import { sampleTimetable } from './sample';

const edit = (change: (t: Timetable) => void) =>
  update((d) => {
    if (d.timetable) change(d.timetable);
  });

export const saveImport = (file: Imported, mode: 'replace' | 'add') =>
  update((d) => (d.timetable = addImport(d.timetable, file, mode, newId, Date.now())));

export const loadSampleTimetable = () => update((d) => (d.timetable = sampleTimetable()));

export const setMe = (me: Who) => edit((t) => (t.me = me));

export const setRemind = (change: Partial<Timetable['remind']>) => edit((t) => (t.remind = { ...t.remind, ...change }));

export const removeTimetable = () => update((d) => void delete d.timetable);

/** Saves a lesson typed by hand, in place of the ones it was edited from. */
export const saveLesson = (lesson: Omit<Lesson, 'id' | 'manual'>, replaces: string[] = []) =>
  edit((t) => {
    t.lessons = t.lessons.filter((l) => !replaces.includes(l.id));
    t.lessons.push({ ...lesson, id: newId(), manual: true });
    if (!t.teachers.includes(lesson.teacher)) t.teachers = sortTeachers([...t.teachers, lesson.teacher]);
  });

/** Removes lessons and returns a way to put them back. */
export function removeLessons(ids: string[]) {
  const gone = db.timetable?.lessons.filter((l) => ids.includes(l.id)) ?? [];
  edit((t) => (t.lessons = t.lessons.filter((l) => !ids.includes(l.id))));
  return () =>
    edit((t) => {
      t.lessons.push(...gone.filter((g) => !t.lessons.some((l) => l.id === g.id)));
    });
}

/** The person the timetable is for, if that name is still in it. */
export function me(t: Timetable | undefined): Who | null {
  return t?.me && exists(t, t.me) ? t.me : null;
}
