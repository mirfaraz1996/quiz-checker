/** Getting every class and its students from SAP, then choosing where they go. */
import { useEffect, useState } from 'preact/hooks';
import { attendanceAvailable } from '../../att/native';
import { att, connect, explain, forgetImport, importClasses, stopImport, type Imported } from '../../att/session';
import type { PortalError } from '../../att/portal';
import { classId, courseName } from '../../core/qr';
import { matchClasses, type SapList } from '../../core/sapimport';
import { haptic } from '../../device';
import { page, pendingLists, saveImport, sendPending } from '../../qr/actions';
import { db, settings } from '../../store';
import { Icon } from '../icons';
import { useNav, type Nav } from '../nav';
import { openSheet, setCover, showToast } from '../overlay';
import { Avatar, Screen, Toggle } from '../parts';
import { plural } from '../queries';
import { today } from '../theme';
import { settled, shareReport, signedIn } from './common';
import { scanToConnect } from './Connect';
import { targets, type Target } from './sendList';

const classes = (n: number) => plural(n, 'class', 'classes');

function Importing() {
  const at = att.importing;
  return (
    <div class="layer scanning importing" role="status">
      <i class="spinner" />
      <h2>Getting your classes</h2>
      <p>{at?.total ? `Class ${at.done + 1} of ${at.total}` : 'Reading SAP’s class list'}</p>
      <strong>{at?.title}</strong>
      <div class="bar-track">
        <span style={{ width: `${at?.total ? Math.max(6, (100 * at.done) / at.total) : 6}%` }} />
      </div>
      <p class="hint">
        Nothing on SAP is changed. Keep the app open. If the screen locks, unlock it and this carries on.
      </p>
      <button class="btn plain" disabled={!at || at.stopping} onClick={() => (haptic(), stopImport())}>
        {at?.stopping ? 'Stopping after this step' : 'Stop'}
      </button>
    </div>
  );
}

let running = false;

/**
 * Signs in to SAP if need be, reads every class, then shows what was found.
 * @param again start SAP afresh first, after something went wrong with its page
 */
export async function startImport(nav: Nav, again = false) {
  if (running) return;
  if (!attendanceAvailable) return showToast('Getting classes from SAP works in the iPhone app');
  if (!settings().portalUrl) {
    nav.module('attendance');
    return showToast('Add your attendance page first, then try again');
  }
  running = true;
  haptic('bump');
  try {
    if (!(again ? await connect() : await signedIn())) return;
    await settled();
    setCover(() => <Importing />);
    const found = await importClasses(today());
    setCover(null);
    haptic(found.classes.length ? 'success' : 'warning');
    nav.open({ name: 'sapimport' });
  } catch (e) {
    setCover(null);
    const error = e as PortalError;
    if (error.trouble === 'cancelled') return;
    haptic('warning');
    openSheet('The classes were not read', (close) => (
      <>
        <p class="muted">{error.trouble ? explain(error) : error.message}</p>
        <button class="btn primary" onClick={() => (close(), setTimeout(() => startImport(nav, true), 60))}>
          Try again
        </button>
        <button class="btn plain" onClick={() => shareReport(error)}>
          Share a report
        </button>
      </>
    ));
  } finally {
    running = false;
  }
}

/** 'new', 'skip', or the id of one of the teacher's classes. */
type Choice = string;

interface Draft {
  of: Imported;
  own: Target[];
  offline: string;
  picks: Record<string, Choice>;
  marking: boolean;
  /** How many classes were saved, once they have been. */
  saved: number;
}

/** The choices made about the latest import, kept while the screen comes and goes. */
let draft: Draft | null = null;

/** Whether the latest import still waits to be saved. */
export const unsaved = () => !!att.imported?.classes.length && !(draft?.of === att.imported && draft.saved);

/** The class a list would make if it is none of the teacher's. SAP's names do for it. */
const fresh = (list: SapList) => ({ id: classId(list.key, []), name: list.title, detail: list.code });

async function prepare(of: Imported): Promise<Draft> {
  const { list: own, offline } = await targets();
  // Classes linked on this phone come first: that is the teacher's latest word.
  const local = (t: Target) => (db.qr?.classes[t.id]?.course ? 0 : 1);
  const matched = matchClasses(of.classes, [...own].sort((a, b) => local(a) - local(b)));
  const picks: Record<string, Choice> = {};
  const taken = new Set(matched.map((c) => c?.id));
  of.classes.forEach((list, i) => {
    // A class made by an earlier import.
    const same = own.find((t) => t.id === fresh(list).id && !taken.has(t.id));
    picks[list.key] = matched[i]?.id ?? same?.id ?? 'new';
  });
  return { of, own, offline, picks, marking: true, saved: 0 };
}

const named = (t: { name: string; detail: string }) => [t.name, t.detail].filter(Boolean).join(', ');

export function SapImport() {
  const nav = useNav();
  const found = att.imported;
  const [, setTurn] = useState(0);
  const redraw = () => setTurn((n) => n + 1);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const mine = draft && draft.of === found ? draft : null;

  useEffect(() => {
    if (!found || draft?.of === found) return;
    let wanted = true;
    prepare(found).then((next) => {
      if (!wanted) return;
      draft = next;
      redraw();
    });
    return () => void (wanted = false);
  }, [found]);

  if (!found) return null;
  const students = found.classes.reduce((n, c) => n + c.students.length, 0);
  const chosen = mine ? found.classes.filter((c) => mine.picks[c.key] !== 'skip') : [];

  const set = (key: string, pick: Choice) => {
    // One of the teacher's classes takes one list.
    if (pick !== 'new' && pick !== 'skip')
      for (const other of Object.keys(mine!.picks)) if (mine!.picks[other] === pick) mine!.picks[other] = 'new';
    mine!.picks[key] = pick;
    redraw();
  };

  const showStudents = (list: SapList) =>
    openSheet(list.title, () => (
      <div class="group">
        {list.students.map((s) => (
          <div key={s.no} class="row static">
            <Avatar name={s.name} size={34} />
            <span class="row-main">
              <span>{s.name}</span>
              <small>{[s.no, s.reg].filter(Boolean).join(', ')}</small>
            </span>
          </div>
        ))}
      </div>
    ));

  const choose = (list: SapList) => {
    haptic();
    openSheet(list.title, (close) => {
      const option = (pick: Choice, label: string, detail: string) => (
        <button
          key={pick}
          class="row"
          aria-current={mine!.picks[list.key] === pick}
          onClick={() => (haptic(), close(), set(list.key, pick))}
        >
          <span class="row-main">
            <span class="wrap">{label}</span>
            {detail && <small>{detail}</small>}
          </span>
          {mine!.picks[list.key] === pick && <Icon name="check" />}
        </button>
      );
      return (
        <>
          <button class="btn" onClick={() => (haptic(), close(), setTimeout(() => showStudents(list), 60))}>
            See the {plural(list.students.length, 'student')}
          </button>
          <p class="hint">Which class are these students?</p>
          <div class="group courses">
            {mine!.own.map((t) => {
              const holder = found.classes.find((c) => c.key !== list.key && mine!.picks[c.key] === t.id);
              return option(t.id, t.name, [t.detail, holder ? `now has ${holder.title}` : ''].filter(Boolean).join(', '));
            })}
            {/* Once made, the new class is among those above. */}
            {(mine!.picks[list.key] === 'new' || !mine!.own.some((t) => t.id === fresh(list).id)) &&
              option('new', 'A new class', named(fresh(list)))}
            {option('skip', 'Leave it out', '')}
          </div>
        </>
      );
    });
  };

  const send = async () => {
    setBusy(true);
    setProblem('');
    try {
      const sent = await sendPending();
      if (sent) {
        haptic('success');
        showToast(`${plural(sent, 'student list')} sent to the class page`);
      }
    } catch (e) {
      haptic('warning');
      setProblem((e as Error).message);
    }
    setBusy(false);
  };

  const save = async () => {
    haptic('bump');
    setBusy(true);
    const used = new Set(chosen.map((list) => mine!.picks[list.key]));
    const into = chosen.map((list) => {
      const own = mine!.own.find((t) => t.id === mine!.picks[list.key]);
      if (own) return { list, id: own.id, name: own.name, detail: own.detail };
      const made = fresh(list);
      // Its usual place may have been given to another list.
      if (used.has(made.id)) made.id = classId(list.key, [String(Date.now())]);
      return { list, id: made.id, name: made.name, detail: made.detail };
    });
    await saveImport(into, mine!.marking);
    mine!.saved = into.length;
    redraw();
    if (page()) await send();
    else setBusy(false);
  };

  const done = () => {
    haptic();
    nav.back();
    // Let the screen leave before what it shows goes.
    setTimeout(forgetImport, 360);
  };

  if (mine?.saved) {
    const waiting = pendingLists().length;
    return (
      <Screen
        title="From SAP"
        backLabel="Back"
        footer={
          <button class="btn primary" disabled={busy} onClick={done}>
            Done
          </button>
        }
      >
        <div class="imported">
          <span>
            <Icon name="check" size={36} />
          </span>
          <h2>{classes(mine.saved)} saved</h2>
          <p>
            {mine.marking ? 'They are on this phone, in Marking’s classes too.' : 'They are on this phone, ready for QR attendance.'}
          </p>
        </div>
        {busy ? (
          <p class="muted center" role="status">
            Sending to your class page
          </p>
        ) : !db.qr?.server ? (
          <>
            <div class="notice say">To put these lists on your computer, connect this phone to your class page.</div>
            <button class="btn" onClick={scanToConnect}>
              <Icon name="scan" size={20} />
              Scan the computer’s code
            </button>
            <p class="hint center">On your computer, open the class page and choose Connect phone.</p>
          </>
        ) : waiting ? (
          <div class="notice trouble" role="alert">
            {plural(waiting, 'student list')} did not reach your class page. {problem}
            <div>
              <button onClick={send}>Send again</button>
              <button onClick={scanToConnect}>Scan the computer’s code</button>
            </div>
          </div>
        ) : (
          <p class="allset">
            <Icon name="check" size={18} /> Your class page has them.
          </p>
        )}
      </Screen>
    );
  }

  return (
    <Screen
      title="From SAP"
      subtitle={found.classes.length ? `${classes(found.classes.length)}, ${plural(students, 'student')}` : 'No student lists read'}
      backLabel="Back"
      footer={
        found.classes.length ? (
          <button class="btn primary" disabled={!mine || busy || !chosen.length} onClick={save}>
            {mine ? `Save ${classes(chosen.length)}` : 'Getting your classes'}
          </button>
        ) : (
          <button class="btn primary" onClick={() => startImport(nav)}>
            Try again
          </button>
        )
      }
    >
      {found.more && (
        <div class="notice say">SAP has more classes than were on its list, so some are not here.</div>
      )}
      {found.untried > 0 && <div class="notice say">You stopped early. {classes(found.untried)} not read.</div>}
      {mine?.offline && (
        <div class="notice say">
          Your class page could not be read, so only classes on this phone are offered. {mine.offline}
        </div>
      )}
      {found.classes.length > 0 && (
        <>
          <p class="hint">Check which class each list belongs to. Tap one to change it.</p>
          <div class="group courses">
            {found.classes.map((list) => {
              const pick = mine?.picks[list.key];
              const own = mine?.own.find((t) => t.id === pick);
              return (
                <button key={list.key} class={`row ${pick === 'skip' ? 'left-out' : ''}`} disabled={!mine} onClick={() => choose(list)}>
                  <span class="row-main">
                    <span class="wrap">{list.title}</span>
                    <small>
                      {list.code ? `${list.code}, ` : ''}
                      {plural(list.students.length, 'student')}
                    </small>
                    {pick && (
                      <small class="goes">
                        {pick === 'skip' ? 'Left out' : own ? `Into ${named(own)}` : 'Into a new class'}
                      </small>
                    )}
                  </span>
                  <Icon name="next" size={16} />
                </button>
              );
            })}
          </div>
          <div class="group">
            <div class="row static">
              <span class="row-main">
                <span>Add to Marking too</span>
                <small>So quiz sheets match these names</small>
              </span>
              <Toggle
                label="Add to Marking too"
                checked={mine?.marking ?? true}
                onChange={(v) => {
                  if (!mine) return;
                  mine.marking = v;
                  redraw();
                }}
              />
            </div>
          </div>
        </>
      )}
      {found.failed.length > 0 && (
        <>
          <h2 class="heading">Not read</h2>
          <div class="group">
            {found.failed.map((f) => (
              <div key={f.key} class="row static">
                <span class="row-main">
                  <span class="wrap">{f.title || courseName(f.key)}</span>
                  <small>{f.why}</small>
                </span>
              </div>
            ))}
          </div>
        </>
      )}
      <div class="group">
        <button class="row" onClick={() => startImport(nav)}>
          <Icon name="save" />
          <span class="row-main">
            <span>Read SAP again</span>
          </span>
        </button>
        {found.failed.length > 0 && (
          <button class="row" onClick={() => shareReport()}>
            <Icon name="help" />
            <span class="row-main">
              <span>Share a report</span>
            </span>
          </button>
        )}
      </div>
    </Screen>
  );
}
