/** The first screen of attendance: sign in, choose a class, then its calendar. */
import { useEffect, useState } from 'preact/hooks';
import { attendanceAvailable } from '../../att/native';
import { att, connect, explain, keepClass, loadMonth, openCourse, signOut } from '../../att/session';
import type { PortalError } from '../../att/portal';
import { inSap } from '../../core/qr';
import { haptic } from '../../device';
import { db, setSetting, settings } from '../../store';
import { Icon } from '../icons';
import { useNav } from '../nav';
import { confirmSheet, showToast } from '../overlay';
import { Empty, Field, Screen, Toggle } from '../parts';
import { plural } from '../queries';
import { today } from '../theme';
import { dayName, longDay, lookAtSap, pickClass, pickOnSap, shareReport, signIn, startAgainFor } from './common';
import { ImportRow, LinkRow } from './Qr';

/** The way into QR attendance, which works whether or not SAP is signed in. */
function QrEntry() {
  const nav = useNav();
  const waiting = db.qr?.records.filter((r) => !inSap(r)).length ?? 0;
  return (
    <div class="group">
      <LinkRow
        icon="scan"
        label="QR attendance"
        detail={waiting ? `${plural(waiting, 'result')} not yet in SAP` : 'Students scan, you collect the result'}
        run={() => nav.open({ name: 'qr' })}
      />
    </div>
  );
}

export function Attendance() {
  if (!attendanceAvailable)
    return (
      <Screen root title="Attendance">
        <Empty
          icon="calendar"
          title="Open this on your iPhone"
          text="Marking SAP works in the installed app, which can hold your university’s page."
        />
        <ImportRow />
        <QrEntry />
      </Screen>
    );
  if (!settings().portalUrl) return <Address />;
  if (!att.connected || att.stale) return <SignIn />;
  if (att.choosing || !att.course) return <CourseList />;
  return <Classes />;
}

/** Accepts the address as copied, with stray spaces or line breaks. */
function cleanAddress(text: string): string | null {
  const address = text.replace(/\s+/g, '');
  try {
    const url = new URL(address);
    return url.protocol === 'https:' && url.hostname.includes('.') ? address : null;
  } catch {
    return null;
  }
}

function Address() {
  const [text, setText] = useState('');
  const [wrong, setWrong] = useState(false);
  const save = () => {
    const address = cleanAddress(text);
    if (!address) return setWrong(true);
    haptic('success');
    setSetting({ portalUrl: address });
  };
  return (
    <Screen root title="Attendance">
      <Empty
        icon="calendar"
        title="Add your attendance page"
        text="Copy the address of the page where you mark attendance and paste it here. You only do this once."
      />
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Field label="Page address">
          <input
            type="url"
            value={text}
            placeholder="https://"
            autocapitalize="off"
            autocorrect="off"
            spellcheck={false}
            onInput={(e) => {
              setText(e.currentTarget.value);
              setWrong(false);
            }}
          />
        </Field>
        {wrong && <p class="error">Paste the full address, starting with https://</p>}
        <button class="btn primary" type="submit" disabled={!text.trim()}>
          Continue
        </button>
      </form>
      <ImportRow />
      <QrEntry />
    </Screen>
  );
}

function SignIn() {
  const [busy, setBusy] = useState(false);
  const [missed, setMissed] = useState<{ error?: PortalError } | null>(null);
  const again = att.stale;
  const open = async () => {
    haptic('bump');
    setBusy(true);
    setMissed(null);
    try {
      if (!(await connect())) setMissed({});
    } catch (e) {
      if ((e as PortalError).trouble !== 'cancelled') setMissed({ error: e as PortalError });
    }
    setBusy(false);
  };
  return (
    <Screen root title="Attendance">
      <Empty
        icon="calendar"
        title={again ? 'Start SAP again' : 'Sign in to your university'}
        text={
          again
            ? 'SAP’s page may hold marks that were never saved. Starting it again shows only what SAP really saved.'
            : 'The university’s own page opens inside the app. Your password goes only to the university, and the app does not store it.'
        }
      >
        <button class="btn primary" disabled={busy} onClick={open}>
          {busy ? 'Opening' : again ? 'Start SAP again' : 'Open sign-in page'}
        </button>
      </Empty>
      {missed && (
        <div class="notice trouble" role="alert">
          {missed.error ? explain(missed.error) : 'The app did not reach your class list. If it was on screen, send a report.'}
          <div>
            <button onClick={() => shareReport(missed.error)}>Share a report</button>
          </div>
        </div>
      )}
      <button
        class="btn plain"
        onClick={async () => {
          await signOut();
          setSetting({ portalUrl: '' });
        }}
      >
        Change the page address
      </button>
      <ImportRow />
      <QrEntry />
    </Screen>
  );
}

function ago(then: number) {
  const minutes = Math.floor((Date.now() - then) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${plural(minutes, 'minute')} ago`;
  return `at ${new Date(then).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}

function SignOut() {
  return (
    <>
      <button
        class="btn plain"
        disabled={att.busy === 'Signing out'}
        onClick={async () => {
          if (await confirmSheet('Sign out?', 'You will sign in again the next time you open attendance.', 'Sign out')) {
            await signOut();
            showToast('Signed out');
          }
        }}
      >
        {att.busy === 'Signing out' ? 'Signing out' : 'Sign out of the university'}
      </button>
      <p class="hint center">
        Student names are saved on this phone only when you add your classes or use a list for QR attendance.
      </p>
    </>
  );
}

/** SAP's list of classes. Choosing one selects it there and presses Continue. */
function CourseList() {
  const [failed, setFailed] = useState<{ key: string; error: PortalError } | null>(null);
  const open = async (key: string) => {
    haptic('bump');
    // Choosing the class that is already open needs nothing from SAP.
    if (key === att.course?.key && !failed && !att.problem) return keepClass();
    setFailed(null);
    try {
      await openCourse(key);
      haptic('success');
    } catch (e) {
      const error = e as PortalError;
      if (error.trouble === 'cancelled') return;
      haptic('warning');
      setFailed({ key, error });
    }
  };
  const problem = failed ? explain(failed.error) : att.problem;

  return (
    <Screen root title="Attendance">
      <ImportRow />
      <h2 class="heading">Choose a class</h2>
      {att.term && <p class="term">{att.term}</p>}
      {problem && !att.opening && (
        <div class="notice trouble" role="alert">
          {problem}
          <div>
            {failed && <button onClick={() => open(failed.key)}>Try again</button>}
            <button onClick={pickOnSap}>Choose on SAP</button>
            <button onClick={() => startAgainFor(failed?.key)}>Start SAP again</button>
            <button onClick={() => shareReport(failed?.error)}>Share a report</button>
          </div>
        </div>
      )}
      {att.events.length ? (
        <div class="group courses">
          {att.events.map((event) => (
            <button
              key={event.key}
              class={`row ${att.opening === event.key ? 'busy' : ''}`}
              disabled={!!att.opening || !!att.busy}
              aria-busy={att.opening === event.key}
              onClick={() => open(event.key)}
            >
              <span class="row-main">
                <span class="wrap">{event.title}</span>
                <small>{event.code}</small>
              </span>
              {att.opening === event.key ? <i class="spinner" /> : <Icon name="next" size={16} />}
            </button>
          ))}
        </div>
      ) : (
        <div class="opening" role="status">
          {att.busy ? <i /> : null}
          <p>{att.busy || 'The class list has not been read from SAP.'}</p>
        </div>
      )}
      <p class="hint center" role="status">
        {att.opening
          ? 'Opening the class in SAP. This can take a while.'
          : att.moreEvents
            ? 'SAP has more classes than are shown here. Use the SAP page for the others.'
            : ''}
      </p>
      {att.course && !att.opening && (
        <button class="btn" onClick={() => (haptic(), keepClass())}>
          Back to {att.course.title}
        </button>
      )}
      <div class="group">
        <LinkRow icon="file" label="Choose on the SAP page" detail="For another year or session" run={pickOnSap} />
        <LinkRow icon="help" label="Share a report" run={() => shareReport(failed?.error)} />
      </div>
      <QrEntry />
      <SignOut />
    </Screen>
  );
}

function Classes() {
  const nav = useNav();
  const course = att.course!;
  // Keeps "just now" honest.
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 30000);
    return () => clearInterval(timer);
  }, []);
  const now = today();
  const todo = Object.keys(att.days)
    .filter((d) => att.days[d] === 'incomplete' && d <= now)
    .sort();
  const open = (date: string) => {
    haptic();
    nav.open({ name: 'class', date });
  };
  return (
    <Screen root title="Attendance">
      <button class="row course" aria-label={`${course.title}. Choose another class`} onClick={() => (haptic(), pickClass())}>
        <span class="row-main">
          <span>{course.title}</span>
          <small>{[course.detail, course.students ? plural(course.students, 'student') : ''].filter(Boolean).join(', ')}</small>
        </span>
        <Icon name="down" size={18} />
      </button>
      <p class="sync" role="status">
        <span>{att.busy || `Read from SAP ${ago(att.readAt)}`}</span>
        <button disabled={!!att.busy} onClick={() => (haptic(), signIn())}>
          Reload SAP
        </button>
      </p>
      {att.problem && (
        <div class="notice trouble" role="alert">
          {att.problem}
          <div>
            <button onClick={lookAtSap}>Look at the SAP page</button>
            <button onClick={signIn}>Start SAP again</button>
          </div>
        </div>
      )}
      {todo.length > 0 ? (
        <>
          <h2 class="heading counted">
            To mark <em class="tag bad">{todo.length}</em>
          </h2>
          <div class="group">
            {todo.map((date) => (
              <button key={date} class="row" onClick={() => open(date)}>
                <span class="row-main">
                  <span>{longDay(date)}</span>
                </span>
                <span class="mark-pill">Mark</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        !att.busy && (
          <p class="allset">
            <Icon name="check" size={18} /> No classes waiting to be marked.
          </p>
        )
      )}
      <Calendar key={course.key} course={course.key} open={open} />
      <ImportRow />
      <div class="group">
        <LinkRow icon="file" label="Look at the SAP page" run={lookAtSap} />
        <div class="row static">
          <span class="row-main">
            <span>Check on SAP before saving</span>
            <small>Shows SAP’s page for a last look</small>
          </span>
          <Toggle
            label="Check on SAP before saving"
            checked={settings().checkOnSap}
            onChange={(checkOnSap) => setSetting({ checkOnSap })}
          />
        </div>
        <LinkRow icon="help" label="Share a report" run={() => shareReport()} />
      </div>
      <QrEntry />
      <SignOut />
    </Screen>
  );
}

const monthName = (year: number, month: number) => `${year}-${String(month + 1).padStart(2, '0')}`;
/** The month last looked at, so that coming back from a class stays on it. */
let lastShown = { course: '', month: '' };

function Calendar({ course, open }: { course: string; open: (date: string) => void }) {
  const now = today();
  const [month, setMonth] = useState(() => (lastShown.course === course ? lastShown.month : now.slice(0, 7)));
  lastShown = { course, month };
  const year = +month.slice(0, 4);
  const index = +month.slice(5, 7) - 1;
  const first = new Date(year, index, 1);
  const lead = (first.getDay() + 6) % 7;
  const length = new Date(year, index + 1, 0).getDate();
  const loaded = att.months.includes(month);
  const away = (year - +now.slice(0, 4)) * 12 + index - (+now.slice(5, 7) - 1);
  const go = (by: number) => {
    haptic();
    const next = new Date(year, index + by, 1);
    const name = monthName(next.getFullYear(), next.getMonth());
    setMonth(name);
    if (!att.months.includes(name)) loadMonth(name);
  };
  return (
    <div class={`cal ${loaded ? '' : 'waiting'}`}>
      <div class="cal-head">
        <button class="round" aria-label="Previous month" disabled={!!att.busy || away <= -12} onClick={() => go(-1)}>
          <Icon name="back" size={18} />
        </button>
        <strong>{first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</strong>
        <button class="round" aria-label="Next month" disabled={!!att.busy || away >= 12} onClick={() => go(1)}>
          <Icon name="next" size={18} />
        </button>
      </div>
      <div class="cal-grid">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
          <b key={d}>{d}</b>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`lead${i}`} />
        ))}
        {Array.from({ length }, (_, i) => {
          const date = `${month}-${String(i + 1).padStart(2, '0')}`;
          const status = loaded ? att.days[date] : undefined;
          const style = `${status ?? ''} ${date === now ? 'today' : ''}`;
          if (!status)
            return (
              <span key={date} class={style}>
                {i + 1}
              </span>
            );
          const label = status === 'done' ? 'complete' : status === 'incomplete' ? 'not marked' : 'upcoming';
          return (
            <button key={date} class={style} aria-label={`${longDay(date)}, ${label}`} onClick={() => open(date)}>
              {i + 1}
              {status === 'done' && <Icon name="check" size={11} />}
              {status === 'incomplete' && <i />}
            </button>
          );
        })}
      </div>
      {loaded ? (
        <p class="cal-key">
          <span class="done">Complete</span>
          <span class="incomplete">Not marked</span>
          <span class="upcoming">Upcoming</span>
        </p>
      ) : (
        <p class="cal-note" role="status">
          {att.busy ? (
            `Getting ${dayName(`${month}-01`, { month: 'long' })} from SAP`
          ) : (
            <button onClick={() => loadMonth(month)}>Get {dayName(`${month}-01`, { month: 'long' })} from SAP</button>
          )}
        </p>
      )}
    </div>
  );
}
