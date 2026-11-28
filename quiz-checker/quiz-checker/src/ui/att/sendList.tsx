/** Using an SAP class's student list for QR attendance. */
import { classesFor, classId, courseName, type QrStudent } from '../../core/qr';
import { haptic } from '../../device';
import { keepList, page, qr } from '../../qr/actions';
import { db } from '../../store';
import { me } from '../../tt/actions';
import { openSheet, showToast } from '../overlay';
import { plural } from '../queries';

export interface Target {
  id: string;
  name: string;
  detail: string;
  /** The class page already has it. */
  known: boolean;
  /** The SAP class it was last used for. */
  course?: string;
}

/** Classes on the class page, in the timetable, and made on this phone. */
export async function targets(): Promise<{ list: Target[]; offline: string }> {
  const found = new Map<string, Target>();
  let offline = '';
  const server = page();
  if (server)
    try {
      for (const c of (await server.state()).classes)
        found.set(c.id, { id: c.id, name: c.name, detail: c.detail, known: true, course: c.course });
    } catch (e) {
      offline = (e as Error).message;
    }
  const who = me(db.timetable);
  if (db.timetable && who?.kind === 'teacher')
    for (const c of classesFor(db.timetable, who))
      if (!found.has(c.id)) found.set(c.id, { id: c.id, name: c.name, detail: c.detail, known: false });
  for (const [id, c] of Object.entries(qr().classes))
    if (c.name && !found.has(id)) found.set(id, { id, name: c.name, detail: c.detail ?? '', known: false });
  // What was chosen on this phone is newer than what the page remembers.
  const list = [...found.values()].map((t) => ({ ...t, course: qr().classes[t.id]?.course || t.course }));
  return { list, offline };
}

const words = (text: string): string[] => text.toLowerCase().match(/[a-z]{2,}|\d+/g) ?? [];

/** @param course the SAP class the students were read from */
export async function sendList(course: { key: string; title: string; detail: string }, students: QrStudent[]) {
  // Said only when the class page takes a moment.
  const slow = setTimeout(() => showToast('Getting your classes'), 900);
  const { list, offline } = await targets();
  clearTimeout(slow);
  const wanted = words(`${course.title} ${course.detail}`);
  const score = (t: Target) => {
    // The class this SAP class was used for before comes first.
    if (t.course === course.key) return 1000;
    const has = words(`${t.name} ${t.detail}`);
    return wanted.filter((w) => has.includes(w)).length;
  };
  list.sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name) || a.detail.localeCompare(b.detail));

  const send = async (t: Target) => {
    try {
      const sent = await keepList(t.id, { name: t.name, detail: t.detail }, students, course.key, t.known);
      haptic('success');
      showToast(sent ? `${plural(students.length, 'student')} sent to the class page` : 'Saved. Connect to your class page to send it.');
    } catch (e) {
      haptic('warning');
      showToast(`Saved on this phone, but not sent. ${(e as Error).message}`);
    }
  };

  // A class SAP has and the timetable does not goes by SAP's own names.
  const [code, event] = course.key.split('|');
  const fresh = { id: classId(course.key, []), name: event || course.title, detail: code, known: false };

  openSheet('Which class is this?', (close) => (
    <>
      <p class="muted">
        {plural(students.length, 'student')} with their numbers will be saved on this phone
        {page() ? ' and on your class page.' : '.'}
      </p>
      {offline && <p class="error">{offline}</p>}
      <div class="group courses">
        {list.map((t) => (
          <button key={t.id} class="row" onClick={() => (haptic(), close(), send(t))}>
            <span class="row-main">
              <span class="wrap">{t.name}</span>
              {t.detail && <small>{t.detail}</small>}
            </span>
          </button>
        ))}
        {!list.some((t) => t.id === fresh.id) && (
          <button class="row add" onClick={() => (haptic(), close(), send(fresh))}>
            <span class="row-main">
              <span class="wrap">Add it as a new class</span>
              <small>{courseName(course.key)}</small>
            </span>
          </button>
        )}
      </div>
    </>
  ));
}
