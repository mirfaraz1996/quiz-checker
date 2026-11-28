/** One class: tap the absent students, check, and save to SAP. */
import { useEffect, useState } from 'preact/hooks';
import { fillFrom, inSap, numberFor, presentNow, type Fill } from '../../core/qr';
import { markSaved, qr, record, setMark } from '../../qr/actions';
import { att, explain, loadClass, reviewOnSap, saveClass } from '../../att/session';
import type { ClassView, PortalError, Row, SaveHooks, SaveRequest } from '../../att/portal';
import { haptic } from '../../device';
import { settings } from '../../store';
import { Icon } from '../icons';
import { useNav } from '../nav';
import { confirmSheet, openSheet, setCover, showToast } from '../overlay';
import { Avatar, Empty, Screen, Search, Segmented, Toggle } from '../parts';
import { plural } from '../queries';
import { today } from '../theme';
import { dayName, longDay, lookAtSap, shareReport, signIn } from './common';
import { sendList } from './sendList';

type Step = Parameters<NonNullable<SaveHooks['step']>>[0];
const STEPS: Step[] = ['open', 'mark', 'check', 'save', 'verify'];

function Saving({ at, done, total }: { at: Step; done: number; total: number }) {
  const labels: Record<Step, string> = {
    open: 'Opening the class in SAP',
    mark: at === 'mark' && total ? `Changing mark ${done + 1} of ${total}` : 'Entering your marks',
    check: 'Checking the marks',
    save: 'Saving',
    verify: 'Reading it back',
  };
  const now = STEPS.indexOf(at);
  return (
    <div class="layer scanning saving" role="status">
      <h2>Saving to SAP</h2>
      <ol>
        {STEPS.map((step, i) => (
          <li key={step} class={i < now ? 'done' : i === now ? 'now' : ''}>
            <span>{i < now && <Icon name="check" size={14} />}</span>
            {labels[step]}
          </li>
        ))}
      </ol>
      <p>Keep the app open. SAP can be slow.</p>
    </div>
  );
}

function StudentRow({ row, absent, onTap }: { row: Row; absent: boolean; onTap?: () => void }) {
  const total = /^\d+$/.test(row.total) ? `, ${plural(+row.total, 'absence')}` : '';
  return (
    <button
      class={`row ${absent ? 'off' : ''}`}
      role="switch"
      aria-checked={absent}
      aria-label={`${row.name} absent`}
      disabled={!onTap}
      onClick={onTap}
    >
      <Avatar name={row.name} size={38} />
      <span class="row-main">
        <span>{row.name}</span>
        <small>
          {row.reg || row.no}
          {total}
        </small>
      </span>
      <span class="att-state">{absent ? 'Absent' : 'Present'}</span>
    </button>
  );
}

function Review(props: { date: string; klass: ClassView; absent: Row[]; returning: Row[]; save: (complete: boolean) => void }) {
  const [complete, setComplete] = useState(true);
  const person = (r: Row, tag: 'Absent' | 'Present') => (
    <div key={r.no} class="row static">
      <Avatar name={r.name} size={34} />
      <span class="row-main">
        <span>{r.name}</span>
        <small>{r.reg || r.no}</small>
      </span>
      <em class={`tag ${tag === 'Absent' ? 'bad' : 'good'}`}>{tag}</em>
    </div>
  );
  return (
    <>
      <p class="muted">
        {longDay(props.date)}. {props.klass.rows.length - props.absent.length} present, {props.absent.length} absent.
      </p>
      {props.absent.length ? (
        <div class="group">{props.absent.map((r) => person(r, 'Absent'))}</div>
      ) : (
        <p class="allset">
          <Icon name="check" size={18} /> Everyone is present.
        </p>
      )}
      {props.returning.length > 0 && (
        <>
          <h2 class="heading">Changed back to present</h2>
          <div class="group">{props.returning.map((r) => person(r, 'Present'))}</div>
        </>
      )}
      <div class="group">
        <div class="row static">
          <span class="row-main">
            <span>Attendance completed</span>
            <small>The same tick box as in SAP</small>
          </span>
          <Toggle checked={complete} label="Attendance completed" onChange={setComplete} />
        </div>
      </div>
      <button class="btn primary" onClick={() => props.save(complete)}>
        Save to SAP
      </button>
    </>
  );
}

/** What was filled in from QR attendance, and who needs a second look. */
function Filled({ fill, locked }: { fill: Fill; locked: boolean }) {
  const some = (names: string[]) => `${names.slice(0, 5).join(', ')}${names.length > 5 ? ` and ${names.length - 5} more` : ''}`;
  if (!fill.same)
    return (
      <div class="notice trouble" role="alert">
        This QR attendance does not look like this class: {fill.present ? `only ${fill.present}` : 'none'} of the students marked
        present {fill.present === 1 ? 'is' : 'are'} on SAP’s list. Nothing was filled in. Check the SAP class and date.
      </div>
    );
  return (
    <div class="notice filled" role="status">
      <span class="line">
        {locked
          ? `QR attendance had ${fill.present} of these students present.`
          : `Filled in from QR attendance: ${fill.present} present, ${fill.absent.length} absent. Check, then save.`}
      </span>
      {fill.unlisted.length > 0 && (
        <span class="line">
          Not on the class page list, so they could not check in: {some(fill.unlisted.map((s) => s.name))}.
        </span>
      )}
      {fill.strangers.length > 0 && (
        <span class="line">Present but not in this SAP class: {some(fill.strangers)}.</span>
      )}
    </div>
  );
}

export function ClassScreen({ date, result }: { date: string; result?: string }) {
  const nav = useNav();
  const [course] = useState(() => att.course?.key ?? '');
  const [title] = useState(() => att.course?.title ?? '');
  const [klass, setKlass] = useState<ClassView | null>(null);
  const [error, setError] = useState<PortalError | null>(null);
  /** Only the students whose mark the teacher has changed here. */
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState('');
  const [show, setShow] = useState<'all' | 'absent'>('all');
  const [attempt, setAttempt] = useState(0);
  const [fill, setFill] = useState<Fill | null>(null);
  const future = date > today();
  const offline = !att.connected || att.stale;

  // Read the class from SAP, and again whenever SAP is started afresh.
  useEffect(() => {
    setKlass(null);
    setError(null);
    if (future || offline) return;
    let wanted = true;
    loadClass(date, course).then(
      (k) => wanted && setKlass(k),
      (e: PortalError) => wanted && e.trouble !== 'cancelled' && setError(e),
    );
    return () => void (wanted = false);
  }, [attempt, att.generation, offline]);

  const rows = klass?.rows ?? [];
  const wasAbsent = (r: Row) => r.value === 'Absent';
  const isAbsent = (r: Row) => choices[r.no] ?? wasAbsent(r);
  const changed = rows.filter((r) => isAbsent(r) !== wasAbsent(r));
  const absent = rows.filter(isAbsent);
  // SAP locks a finished class. Saving a correction unlocks it first.
  const locked = !!klass && !klass.completed && rows.some((r) => r.locked);
  const wanted = query.trim().toLowerCase();
  const list = rows.filter(
    (r) => (show === 'all' || isAbsent(r)) && (!wanted || `${r.name} ${r.no} ${r.reg}`.toLowerCase().includes(wanted)),
  );

  const sentFor = (scanned: NonNullable<ReturnType<typeof record>>) =>
    scanned.list ?? qr().classes[scanned.classId]?.students;

  /** Marks changed on this screen go back into the QR result, so that it matches SAP. */
  const keepResultInStep = async (session: string, filled: Fill) => {
    const scanned = record(session);
    if (!scanned) return;
    const known = [...scanned.present, ...(scanned.absent ?? []), ...Object.keys(scanned.changes ?? {})];
    for (const r of rows) {
      if (isAbsent(r) === filled.absent.includes(r.no)) continue;
      const no = numberFor(r, sentFor(scanned), known);
      if (no) await setMark(session, no, !isAbsent(r));
    }
    await markSaved(session);
  };

  // Fill in the marks from QR attendance, once. The teacher's own changes stay after that.
  useEffect(() => {
    const scanned = result ? record(result) : undefined;
    if (!klass || fill || !scanned) return;
    const found = fillFrom(presentNow(scanned), sentFor(scanned), klass.rows);
    setFill(found);
    if (found.same && !locked)
      setChoices(Object.fromEntries(klass.rows.map((r) => [r.no, found.absent.includes(r.no)])));
  }, [klass]);

  // SAP may already hold exactly these marks.
  useEffect(() => {
    const scanned = result ? record(result) : undefined;
    if (scanned && fill?.same && klass?.completed && !changed.length && !inSap(scanned)) markSaved(result!);
  }, [fill, klass, changed.length]);

  const toggle = (r: Row) => {
    haptic();
    setChoices((old) => ({ ...old, [r.no]: !(old[r.no] ?? wasAbsent(r)) }));
  };

  const failedSheet = (e: PortalError) => {
    haptic('warning');
    const unknown = e.saved === 'unknown';
    const restart = att.stale || !att.connected;
    openSheet(unknown ? 'Not confirmed by SAP' : 'Not saved', (close) => (
      <>
        <p class="muted">{explain(e)}</p>
        <p class="muted">
          {unknown
            ? 'Save was pressed, but SAP did not confirm it. Start SAP again and open this class to see what was saved.'
            : att.stale
              ? 'Nothing was saved, but SAP’s page still shows unsaved marks. Start SAP again before going on.'
              : 'Nothing was changed in SAP’s records. Your marks are still here.'}
        </p>
        {restart ? (
          <button class="btn primary" onClick={() => (close(), signIn())}>
            {att.stale ? 'Start SAP again' : 'Sign in again'}
          </button>
        ) : (
          <button class="btn primary" onClick={close}>
            Back to the class
          </button>
        )}
        <button class="btn plain" onClick={() => (close(), lookAtSap())}>
          Look at the SAP page
        </button>
        <button class="btn plain" onClick={() => shareReport(e)}>
          Share a report
        </button>
      </>
    ));
  };

  const save = async (complete: boolean) => {
    if (!klass) return;
    const request: SaveRequest = {
      date,
      course,
      seen: { values: Object.fromEntries(rows.map((r) => [r.no, r.value])), completed: klass.completed },
      absent: absent.map((r) => r.no),
      complete,
    };
    let progress = { at: 'open' as Step, done: 0, total: 0 };
    const draw = () => {
      const now = progress;
      setCover(() => <Saving {...now} />);
    };
    draw();
    try {
      await saveClass(request, {
        step: (at, done = 0, total = 0) => {
          progress = { at, done, total };
          draw();
        },
        approve: settings().checkOnSap
          ? async () => {
              setCover(null);
              const yes = await reviewOnSap();
              draw();
              return yes;
            }
          : undefined,
      });
      setCover(null);
      if (result && fill?.same) void keepResultInStep(result, fill);
      haptic('success');
      showToast('Saved and checked in SAP');
      nav.back();
    } catch (e) {
      setCover(null);
      const failure = e as PortalError;
      if (failure.trouble === 'cancelled' && failure.saved === 'no' && !att.stale) showToast('Not saved');
      else failedSheet(failure);
      // Read the class again, so that what is shown is what SAP holds now.
      setAttempt((n) => n + 1);
    }
  };

  const review = () => {
    haptic('bump');
    openSheet('Check before saving', (close) => (
      <Review
        date={date}
        klass={klass!}
        absent={absent}
        returning={changed.filter((r) => !isAbsent(r))}
        save={(complete) => {
          close();
          // Let the sheet leave before the progress screen covers it.
          setTimeout(() => save(complete), 280);
        }}
      />
    ));
  };

  const leave = async () => {
    const unsaved = klass ? changed.length : Object.keys(choices).length;
    if (
      !unsaved ||
      (await confirmSheet('Leave without saving?', 'Your changes to this class have not been saved to SAP.', 'Discard changes'))
    )
      nav.back();
  };

  const saved = !!klass?.completed && !changed.length;
  const status = klass?.completed ? 'Complete' : 'Not marked';

  return (
    <Screen
      title={dayName(date, { weekday: 'short', day: 'numeric', month: 'long' })}
      subtitle={[title, klass?.start && klass.end ? `${klass.start} to ${klass.end}` : ''].filter(Boolean).join(', ')}
      onBack={leave}
      footer={
        klass && !locked ? (
          <button class="btn primary" disabled={saved} onClick={review}>
            {saved ? 'Already saved in SAP' : absent.length ? `Save, ${absent.length} absent` : 'Save, everyone present'}
          </button>
        ) : undefined
      }
    >
      {future ? (
        <Empty icon="calendar" title="Not held yet" text="You can mark this class on the day it takes place." />
      ) : offline ? (
        <Empty
          icon="calendar"
          title={att.stale ? 'Start SAP again' : 'Sign in again'}
          text={
            Object.keys(choices).length
              ? 'The marks you chose here are kept while this screen is open.'
              : 'SAP is needed to read this class.'
          }
        >
          <button class="btn primary" onClick={signIn}>
            {att.stale ? 'Start SAP again' : 'Open sign-in page'}
          </button>
          <button class="btn plain" onClick={lookAtSap}>
            Look at the SAP page
          </button>
        </Empty>
      ) : error ? (
        <Empty icon="alert" title="Could not open this class" text={explain(error)}>
          <button class="btn primary" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
          <button class="btn plain" onClick={lookAtSap}>
            Look at the SAP page
          </button>
          <button class="btn plain" onClick={signIn}>
            Start SAP again
          </button>
          <button class="btn plain" onClick={() => shareReport(error)}>
            Share a report
          </button>
        </Empty>
      ) : !klass ? (
        <div class="opening" role="status">
          <i />
          <p>Opening {dayName(date, { day: 'numeric', month: 'long' })} in SAP</p>
        </div>
      ) : (
        <>
          <p>
            <em class={`tag ${klass.completed ? 'good' : 'bad'}`}>{status}</em>
          </p>
          <div class="stats two-stats">
            <div class="stat">
              <b>{rows.length - absent.length}</b>
              <span>Present</span>
            </div>
            <div class="stat bad">
              <b>{absent.length}</b>
              <span>Absent</span>
            </div>
          </div>
          {fill && <Filled fill={fill} locked={locked} />}
          <p class="hint">
            {locked
              ? 'SAP has locked these marks, so they can only be read.'
              : klass.completed
                ? 'Tap a student to change a mark.'
                : 'Tap the students who are absent.'}
          </p>
          <Search value={query} placeholder="Search by name or number" onChange={setQuery} />
          <Segmented
            options={[
              { value: 'all', label: 'Everyone' },
              { value: 'absent', label: 'Absent only' },
            ]}
            value={show}
            onChange={setShow}
          />
          {list.length ? (
            <div class="group roll">
              {list.map((r) => (
                <StudentRow key={r.no} row={r} absent={isAbsent(r)} onTap={locked ? undefined : () => toggle(r)} />
              ))}
            </div>
          ) : (
            <p class="muted">{wanted ? `Nobody matches “${query.trim()}”.` : 'Nobody is marked absent.'}</p>
          )}
          {rows.length > 0 && att.course?.key === course && (
            <button
              class="btn plain"
              onClick={() => {
                haptic();
                sendList(
                  att.course!,
                  rows.map(({ no, reg, name }) => ({ no, reg, name })),
                );
              }}
            >
              Use this list for QR attendance
            </button>
          )}
        </>
      )}
    </Screen>
  );
}
