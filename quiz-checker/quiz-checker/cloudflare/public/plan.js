// What happened to each class in the timetable. No DOM, so the project's tests
// run it with plain Node. All days and times are the browser's own.

/** A class counts as "starting soon" this many minutes before its time. */
export const SOON = 15;
/** How far back classes without attendance are listed. */
export const LOOK_BACK = 30;

const pad = (n) => String(n).padStart(2, '0');
export const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const atNoon = (iso) => new Date(`${iso}T12:00:00`);
export const addDays = (iso, n) => {
  const d = atNoon(iso);
  d.setDate(d.getDate() + n);
  return isoDate(d);
};
/** 0 = Monday. */
export const weekday = (iso) => (atNoon(iso).getDay() + 6) % 7;
export const mondayOf = (iso) => addDays(iso, -weekday(iso));
export const minuteOf = (time) => {
  const d = new Date(time);
  return d.getHours() * 60 + d.getMinutes();
};

/** The day of the first attendance taken. Classes before it are not called missed. */
export const trackingSince = (sessions) => sessions.reduce((first, s) => (!first || s.date < first ? s.date : first), '');

/**
 * Every sitting of one day, in time order, then any attendance taken outside the
 * timetable that day.
 *
 * status: upcoming, soon (starts within SOON minutes), now (on, not started),
 * open, taken, missed, skipped (not held), nolist (over, but the class has no
 * students), past (before attendance was ever taken).
 */
export function dayPlan({ classes, sessions, skipped = [] }, date, now = new Date()) {
  const today = isoDate(now);
  const minute = minuteOf(now);
  const since = trackingSince(sessions);
  const day = weekday(date);
  const sittings = classes
    .flatMap((c) => c.slots.filter((slot) => slot.day === day).map((slot) => ({ class: c, date, slot, session: null })))
    .sort((a, b) => a.slot.start - b.slot.start || a.class.name.localeCompare(b.class.name));
  const extra = [];
  // Newest first: each attendance belongs to the free sitting that starts nearest to it.
  for (const s of sessions.filter((s) => s.date === date).sort((a, b) => b.started - a.started)) {
    const began = minuteOf(s.started);
    const nearest = sittings
      .filter((t) => t.class.id === s.class && !t.session)
      .sort((a, b) => Math.abs(a.slot.start - began) - Math.abs(b.slot.start - began))[0];
    if (nearest) nearest.session = s;
    else {
      const c = classes.find((c) => c.id === s.class);
      if (c) extra.push({ class: c, date, slot: null, session: s });
    }
  }

  const status = ({ class: c, slot, session }) => {
    if (session) return session.ended ? 'taken' : 'open';
    if (skipped.some((x) => x.class === c.id && x.date === date && x.start === slot.start)) return 'skipped';
    if (date > today) return 'upcoming';
    if (date === today) {
      if (minute < slot.start - SOON) return 'upcoming';
      if (minute < slot.start) return 'soon';
      if (minute < slot.end) return 'now';
      return c.count ? 'missed' : 'nolist';
    }
    return since && date >= since && c.count ? 'missed' : 'past';
  };
  return [...sittings, ...extra.reverse()].map((entry) => ({ ...entry, status: status(entry) }));
}

/** Classes that came and went without attendance, newest first. */
export function missed(data, now = new Date(), days = LOOK_BACK) {
  const out = [];
  const today = isoDate(now);
  const since = trackingSince(data.sessions) || today;
  for (let i = 0; i < days; i++) {
    const date = addDays(today, -i);
    if (date < since) break;
    out.push(...dayPlan(data, date, now).filter((e) => e.status === 'missed').reverse());
  }
  return out;
}

/**
 * What the teacher should look at first: attendance that is open, a class that
 * is on, or the next one in the coming two weeks.
 */
export function focus(data, now = new Date()) {
  const open = data.sessions.find((s) => !s.ended);
  if (open) return { kind: 'open', session: open, class: data.classes.find((c) => c.id === open.class) };
  const today = isoDate(now);
  const todays = dayPlan(data, today, now);
  // When two classes overlap, the one that began last is the one in front of the teacher.
  const on = todays.filter((e) => e.status === 'now').pop();
  if (on) return { kind: 'now', entry: on };
  for (let i = 0; i <= 14; i++) {
    const date = addDays(today, i);
    const next = (i ? dayPlan(data, date, now) : todays).find((e) => e.status === 'soon' || e.status === 'upcoming');
    if (next) return { kind: next.status === 'soon' ? 'soon' : 'next', entry: next };
  }
  return { kind: 'none' };
}

/** The totals across all attendance kept. */
export function totals(data, now = new Date()) {
  const ended = data.sessions.filter((s) => s.ended);
  const week = mondayOf(isoDate(now));
  const seats = ended.reduce((n, s) => n + s.total, 0);
  return {
    taken: ended.length,
    thisWeek: ended.filter((s) => s.date >= week).length,
    notInSap: ended.filter((s) => !s.sap).length,
    missed: missed(data, now).length,
    average: seats ? Math.round((100 * ended.reduce((n, s) => n + s.present, 0)) / seats) : null,
  };
}
