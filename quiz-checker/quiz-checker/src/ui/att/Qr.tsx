/** QR attendance: scan the closing code, keep the results, and look after the class page. */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { attendanceAvailable } from '../../att/native';
import { att, chooseClass, connect, explain, keepClass, openCourse } from '../../att/session';
import type { PortalError } from '../../att/portal';
import { courseName, inSap, peopleIn, presentNow, readClosingCode, type Person } from '../../core/qr';
import { haptic } from '../../device';
import { link, pageAddress, type ServerClass } from '../../qr/api';
import {
  courseOf,
  fetchNames,
  getResults,
  keepResult,
  linkCourse,
  page,
  qr,
  record,
  removeResult,
  sendTimetable,
  setMark,
  setServer,
  syncResult,
  keepList,
} from '../../qr/actions';
import { loadReader, openCamera, readPhoto, readPicture } from '../../qr/scan';
import { shareFile } from '../../share';
import { db } from '../../store';
import { me } from '../../tt/actions';
import type { QrRecord } from '../../types';
import { Icon, type IconName } from '../icons';
import { useNav } from '../nav';
import { actions, confirmSheet, openSheet, setCover, showToast } from '../overlay';
import { Avatar, Empty, Field, Screen, Search, Segmented } from '../parts';
import { plural } from '../queries';
import { dayName, longDay } from './common';

export function LinkRow(props: { icon: IconName; label: string; detail?: string; disabled?: boolean; run: () => void }) {
  return (
    <button class="row" disabled={props.disabled} onClick={() => (haptic(), props.run())}>
      <Icon name={props.icon} />
      <span class="row-main">
        <span>{props.label}</span>
        {props.detail && <small>{props.detail}</small>}
      </span>
      <Icon name="next" size={16} />
    </button>
  );
}

// ---------- the camera ----------

const wrongCode = (text: string) =>
  text.includes('/s#')
    ? 'That is the students’ code. Stop attendance on the class page, then scan the code it shows.'
    : 'That is not a closing code.';

function Scanner({ done }: { done: (code: string | null) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState<'starting' | 'on' | 'off'>('starting');
  const [hint, setHint] = useState('');
  const finished = useRef(false);
  const finish = (code: string | null) => {
    if (finished.current) return;
    finished.current = true;
    done(code);
  };
  const accept = (code: string) => (readClosingCode(code) ? finish(code) : setHint(wrongCode(code)));

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    let run = 0;
    const stop = () => {
      run++;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
    };
    const start = async () => {
      stop();
      const mine = run;
      try {
        const [read, opened] = await Promise.all([loadReader(), openCamera()]);
        if (mine !== run) return opened.getTracks().forEach((t) => t.stop());
        stream = opened;
        const view = video.current!;
        view.muted = true;
        view.srcObject = opened;
        await view.play();
        if (mine !== run) return;
        setCamera('on');
        const canvas = document.createElement('canvas');
        let turn = 0;
        const look = () => {
          if (mine !== run || finished.current) return;
          // Mostly a quick look; now and then a sharper one for a dense code.
          const found = readPicture(read, canvas, view, view.videoWidth, view.videoHeight, ++turn % 3 ? 760 : 1080, true);
          if (found) accept(found);
          timer = window.setTimeout(look, 120);
        };
        look();
      } catch {
        if (mine === run) setCamera('off');
      }
    };
    // iOS stops the camera when the app is put away.
    const shown = () => (document.visibilityState === 'visible' ? start() : stop());
    document.addEventListener('visibilitychange', shown);
    start();
    return () => {
      document.removeEventListener('visibilitychange', shown);
      stop();
    };
  }, []);

  const photo = async (file: File) => {
    setHint('Reading the photo');
    const found = await readPhoto(file);
    if (found) accept(found);
    else setHint('No code was found in that photo. Fill the picture with the code and try again.');
  };

  return (
    <div class="layer camera" role="dialog" aria-label="Scan the closing code">
      <h2>Scan the closing code</h2>
      <div class={`viewfinder ${camera}`}>
        <video ref={video} playsInline muted autoPlay />
        {camera !== 'on' && (
          <p>
            {camera === 'starting'
              ? 'Starting the camera'
              : 'The camera did not start. Allow it in Settings, or take a photo instead.'}
          </p>
        )}
      </div>
      <p class="camera-hint" role="status">
        {hint || 'Point at the code on the class screen and fill the square with it.'}
      </p>
      <label class="btn">
        Take a photo instead
        <input
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => {
            const input = e.currentTarget;
            if (input.files?.[0]) photo(input.files[0]);
            input.value = '';
          }}
        />
      </label>
      <button class="btn plain" onClick={() => finish(null)}>
        Cancel
      </button>
    </div>
  );
}

// ---------- the first screen ----------

const savedTag = (r: QrRecord) => <em class={`tag ${inSap(r) ? 'good' : 'warn'}`}>{inSap(r) ? 'In SAP' : 'Not in SAP'}</em>;

export function QrHome({ from = 'Attendance' }: { from?: string }) {
  const nav = useNav();
  const data = qr();
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const t = db.timetable;
  const who = me(t);
  const teacher = who?.kind === 'teacher' ? who.name : '';

  const scan = () => {
    haptic('bump');
    setCover(() => (
      <Scanner
        done={async (code) => {
          setCover(null);
          const result = code ? readClosingCode(code) : null;
          if (!result) return;
          haptic('success');
          const what = await keepResult(result);
          showToast(what === 'new' ? `${result.present.length} present` : what === 'updated' ? 'Result updated' : 'Already scanned');
          fetchNames(result.session);
          nav.open({ name: 'qrresult', id: result.session });
        }}
      />
    ));
  };

  const run = async (label: string, job: () => Promise<string>) => {
    setBusy(label);
    setProblem('');
    try {
      showToast(await job());
      haptic('success');
    } catch (e) {
      haptic('warning');
      setProblem((e as Error).message);
    }
    setBusy('');
  };

  return (
    <Screen title="QR attendance" backLabel={from}>
      <button class="btn primary" onClick={scan}>
        <Icon name="scan" size={20} />
        Scan closing code
      </button>

      <h2 class="heading">Results</h2>
      {data.records.length ? (
        <div class="group">
          {data.records.slice(0, 40).map((r) => (
            <button key={r.session} class="row" onClick={() => (haptic(), nav.open({ name: 'qrresult', id: r.session }))}>
              <span class="row-main">
                <span>{r.name}</span>
                <small>
                  {dayName(r.date, { weekday: 'short', day: 'numeric', month: 'short' })}, {presentNow(r).length} of {r.total} present
                </small>
              </span>
              {savedTag(r)}
            </button>
          ))}
        </div>
      ) : (
        <p class="hint">At the end of class, stop attendance on the class page and scan the code it shows.</p>
      )}

      <h2 class="heading">Class page</h2>
      {problem && (
        <div class="notice trouble" role="alert">
          {problem}
        </div>
      )}
      {data.server ? (
        <>
          <div class="group">
            <LinkRow
              icon="save"
              label={busy === 'get' ? 'Getting results' : 'Get results'}
              detail="For attendance you did not scan"
              disabled={!!busy}
              run={() =>
                run('get', async () => {
                  const { added, updated } = await getResults();
                  if (!added && !updated) return 'Nothing new';
                  return [added ? `${plural(added, 'result')} added` : '', updated ? `${updated} updated` : '']
                    .filter(Boolean)
                    .join(', ');
                })
              }
            />
            <LinkRow
              icon="calendar"
              label={busy === 'send' ? 'Sending' : 'Send my timetable'}
              detail={teacher ? `The week of ${teacher}` : 'Choose your name in Timetable first'}
              disabled={!!busy}
              run={() => {
                if (!t || !teacher) return nav.module('timetable');
                run('send', async () => {
                  const n = await sendTimetable(t, teacher);
                  return n ? `${plural(n, 'class', 'classes')} sent` : 'Your timetable has no classes';
                });
              }}
            />
            <LinkRow icon="classes" label="Classes and student lists" run={() => nav.open({ name: 'qrclasses' })} />
          </div>
          <div class="group">
            <a class="row" href={data.server.url} target="_blank" rel="noreferrer">
              <Icon name="share" />
              <span class="row-main">
                <span>Open the class page</span>
                <small>{data.server.url.replace(/^https?:\/\//, '')}</small>
              </span>
              <Icon name="next" size={16} />
            </a>
            <button
              class="row danger"
              onClick={async () => {
                if (await confirmSheet('Disconnect?', 'Results on this phone are kept. Nothing on the class page changes.', 'Disconnect'))
                  setServer(undefined);
              }}
            >
              <span class="row-main">
                <span>Disconnect this phone</span>
              </span>
            </button>
          </div>
        </>
      ) : (
        <Connect />
      )}
    </Screen>
  );
}

function Connect() {
  const [address, setAddress] = useState('');
  const [passcode, setPasscode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const submit = async () => {
    const url = pageAddress(address);
    if (!url) return setProblem('Paste the address of your class page, such as https://qr-attendance.yourname.workers.dev');
    setBusy(true);
    setProblem('');
    try {
      const token = await link(url, passcode);
      haptic('success');
      await setServer({ url, token });
      showToast('Connected');
    } catch (e) {
      haptic('warning');
      setProblem((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <p class="hint">
        Connect to send your timetable and student lists from here. Scanning closing codes works without it.
      </p>
      <Field label="Class page address">
        <input
          type="url"
          value={address}
          placeholder="https://"
          autocapitalize="off"
          autocorrect="off"
          spellcheck={false}
          onInput={(e) => setAddress(e.currentTarget.value)}
        />
      </Field>
      <Field label="Teacher passcode">
        <input type="password" value={passcode} autocomplete="off" onInput={(e) => setPasscode(e.currentTarget.value)} />
      </Field>
      {problem && (
        <p class="error" role="alert">
          {problem}
        </p>
      )}
      <button class="btn primary" type="submit" disabled={busy || !address.trim() || !passcode}>
        {busy ? 'Connecting' : 'Connect'}
      </button>
    </form>
  );
}

// ---------- SAP ----------

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Signing in may already be opening a class; let that finish before asking for another. */
const settled = async () => {
  while (att.opening || att.busy) await pause(300);
};

async function signedIn(course?: string): Promise<boolean> {
  if (att.connected && !att.stale) return true;
  const ok = await connect(course);
  if (ok) await settled();
  return ok;
}

/** Asks which SAP class a QR class is. Null when the teacher does not say. */
async function pickSapClass(classId: string): Promise<string | null> {
  if (!(await signedIn())) return null;
  if (!att.events.length) {
    await chooseClass();
    await settled();
  }
  if (att.course) keepClass();
  if (!att.events.length) throw new Error('SAP’s class list could not be read. Open Attendance and choose a class once.');
  return new Promise((resolve) => {
    let picked: string | null = null;
    openSheet(
      'Which SAP class is this?',
      (close) => (
        <div class="group courses">
          {att.events.map((e) => (
            <button
              key={e.key}
              class="row"
              onClick={() => {
                haptic();
                picked = e.key;
                close();
              }}
            >
              <span class="row-main">
                <span class="wrap">{e.title}</span>
                <small>{e.code}</small>
              </span>
            </button>
          ))}
        </div>
      ),
      async () => {
        if (picked) await linkCourse(classId, picked);
        resolve(picked);
      },
    );
  });
}

// ---------- one result ----------

const cell = (v: string) => {
  // Spreadsheets treat cells that begin like this as formulas.
  const safe = /^[=+\-@]/.test(v) ? `'${v}` : v;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function QrResultScreen({ id }: { id: string }) {
  const nav = useNav();
  const r = record(id);
  const data = qr();
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [query, setQuery] = useState('');
  const [show, setShow] = useState<'all' | 'absent' | 'present'>('all');
  /** Rows changed while a filter is on stay in view, so a slip can be put right. */
  const [touched, setTouched] = useState<string[]>([]);
  const [unsent, setUnsent] = useState(false);

  const { people, whole } = r
    ? peopleIn(
        r,
        r.list,
        data.classes[r.classId]?.students,
        data.records.find((x) => x.classId === r.classId && x.list?.length)?.list,
      )
    : { people: [], whole: false };
  // Absent students come first when the screen opens. Rows then stay put while marks change.
  const everyone = people.map((p) => p.no).join('|');
  const order = useMemo(
    () => new Map([...people].sort((a, b) => Number(a.here) - Number(b.here)).map((p, i) => [p.no, i])),
    [everyone],
  );

  const send = () => syncResult(id).then((waiting) => setUnsent(waiting > 0));
  useEffect(() => {
    if (!r) return;
    if (!r.list || people.some((p) => p.name === p.no)) fetchNames(id);
    if (r.changes) send();
  }, [id]);
  if (!r) return null;

  const present = people.filter((p) => p.here).length;
  const away = Math.max(r.total, people.length) - present;
  const course = courseOf(r);
  const saved = inSap(r);
  const waiting = Object.keys(r.changes ?? {}).length;
  const wanted = query.trim().toLowerCase();
  const list = people
    .filter((p) => show === 'all' || touched.includes(p.no) || p.here === (show === 'present'))
    .filter((p) => !wanted || `${p.name} ${p.no}`.toLowerCase().includes(wanted))
    .sort((a, b) => order.get(a.no)! - order.get(b.no)!);

  const toggle = async (p: Person) => {
    haptic();
    setTouched((old) => (old.includes(p.no) ? old : [...old, p.no]));
    await setMark(id, p.no, !p.here);
    await send();
  };

  const attempt = async (label: string, job: () => Promise<void>) => {
    setBusy(label);
    setProblem('');
    try {
      await job();
    } catch (e) {
      const error = e as PortalError;
      if (error.trouble !== 'cancelled') {
        haptic('warning');
        setProblem(error.trouble ? explain(error) : error.message);
      }
    }
    setBusy('');
  };

  const mark = () => {
    haptic('bump');
    if (!attendanceAvailable) return showToast('Marking SAP works in the iPhone app');
    attempt('mark', async () => {
      let wanted = courseOf(r);
      if (!wanted) {
        const picked = await pickSapClass(r.classId);
        if (!picked) return;
        wanted = picked;
      }
      if (!(await signedIn(wanted))) return;
      await settled();
      if (att.course?.key !== wanted) await openCourse(wanted);
      else if (att.choosing) keepClass();
      if (att.course?.key === wanted) nav.open({ name: 'class', date: r.date, result: r.session });
    });
  };

  const choose = () =>
    attempt('choose', async () => {
      const picked = await pickSapClass(r.classId);
      if (!picked) return;
      showToast('SAP class chosen');
      page()?.send([{ id: r.classId, course: picked }]).catch(() => {});
    });

  const share = async () => {
    const rows = people.map((p) => [p.no, p.name, p.here ? 'Present' : 'Absent'].map(cell).join(','));
    try {
      showToast(
        await shareFile(
          `Attendance ${r.date} ${r.name}.csv`,
          '﻿' + ['Student number,Name,Attendance', ...rows].join('\r\n'),
          'text/csv',
        ),
      );
    } catch (e) {
      showToast(`Could not share: ${(e as Error).message}`);
    }
  };

  const person = (p: Person) => (
    <button
      key={p.no}
      class={`row ${p.here ? '' : 'off'}`}
      role="switch"
      aria-checked={!p.here}
      aria-label={`${p.name} absent`}
      onClick={() => toggle(p)}
    >
      <Avatar name={p.name} size={38} />
      <span class="row-main">
        <span>{p.name}</span>
        {(p.name !== p.no || r.mine?.includes(p.no)) && (
          <small>
            {[p.name !== p.no ? p.no : '', r.mine?.includes(p.no) ? 'changed by you' : ''].filter(Boolean).join(', ')}
          </small>
        )}
      </span>
      <span class="att-state">{p.here ? 'Present' : 'Absent'}</span>
    </button>
  );

  return (
    <Screen
      title={r.name}
      subtitle={longDay(r.date)}
      backLabel="Results"
      footer={
        <button class={`btn ${saved ? 'plain' : 'primary'}`} disabled={!!busy} onClick={mark}>
          {busy === 'mark'
            ? 'Opening SAP'
            : saved
              ? 'Open in SAP again'
              : away
                ? `Mark in SAP, ${away} absent`
                : 'Mark in SAP, everyone present'}
        </button>
      }
    >
      <div class="stats two-stats">
        <div class="stat">
          <b>{present}</b>
          <span>Present</span>
        </div>
        <div class="stat bad">
          <b>{away}</b>
          <span>Absent</span>
        </div>
      </div>
      {problem && (
        <div class="notice trouble" role="alert">
          {problem}
        </div>
      )}
      {saved ? (
        <p class="allset">
          <Icon name="check" size={18} /> Saved in SAP.
        </p>
      ) : (
        r.saved && (
          <div class="notice say" role="status">
            The marks changed after they were saved. Mark in SAP again to update it.
          </div>
        )
      )}
      {!whole && away > 0 && (
        <div class="notice say">
          {plural(away, 'student')} did not check in. To see who, this phone needs the class list.
          <div>
            {data.server ? (
              <button onClick={() => fetchNames(id)}>Get the list</button>
            ) : (
              <button onClick={() => nav.open({ name: 'qr', from: 'Back' })}>Connect the class page</button>
            )}
          </div>
        </div>
      )}

      <p class="hint">Tap a student to change their mark.</p>
      {people.length > 10 && <Search value={query} placeholder="Search by name or number" onChange={setQuery} />}
      {whole && (
        <Segmented
          options={[
            { value: 'all', label: 'Everyone' },
            { value: 'absent', label: 'Absent' },
            { value: 'present', label: 'Present' },
          ]}
          value={show}
          onChange={(v) => {
            setShow(v);
            setTouched([]);
          }}
        />
      )}
      {unsent && waiting > 0 && data.server && (
        <div class="notice say" role="status">
          {waiting === 1 ? '1 change is' : `${waiting} changes are`} on this phone but not yet on your class page.
          <div>
            <button onClick={send}>Send now</button>
          </div>
        </div>
      )}
      {list.length ? (
        <div class="group roll">{list.map(person)}</div>
      ) : (
        <p class="muted center">
          {wanted ? `Nobody matches “${query.trim()}”.` : show === 'absent' ? 'Nobody is absent.' : 'Nobody is present.'}
        </p>
      )}

      <div class="group">
        <LinkRow
          icon="classes"
          label="SAP class"
          detail={course ? courseName(course) : 'Chosen the first time you mark'}
          disabled={!!busy || !attendanceAvailable}
          run={choose}
        />
        <LinkRow icon="share" label="Share as spreadsheet" run={share} />
      </div>
      <button
        class="btn plain"
        onClick={async () => {
          if (!(await confirmSheet('Delete this result?', 'It is removed from this phone only.', 'Delete'))) return;
          nav.back();
          // Let the screen leave before its result goes.
          setTimeout(() => removeResult(id), 360);
        }}
      >
        Delete from this phone
      </button>
    </Screen>
  );
}

// ---------- classes on the page ----------

export function QrClasses() {
  const [classes, setClasses] = useState<ServerClass[] | null>(null);
  const [problem, setProblem] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let wanted = true;
    setProblem('');
    page()
      ?.state()
      .then(
        (s) => wanted && setClasses(s.classes),
        (e: Error) => wanted && setProblem(e.message),
      );
    return () => void (wanted = false);
  }, [attempt]);

  const run = async (job: () => Promise<string | void>) => {
    setProblem('');
    try {
      const said = await job();
      if (said) showToast(said);
      setAttempt((n) => n + 1);
    } catch (e) {
      setProblem((e as Error).message);
    }
  };

  const fromMarking = (c: ServerClass) => {
    const lists = db.sections.filter((s) => s.roster.length && !s.sample);
    if (!lists.length) return showToast('No class in Marking has a student list yet');
    actions(
      'Use which list?',
      lists.map((s) => ({
        label: s.name,
        detail: plural(s.roster.length, 'student'),
        run: () =>
          run(async () => {
            const students = s.roster.map((x) => ({ no: x.roll, reg: '', name: x.name }));
            await keepList(c.id, { name: c.name, detail: c.detail }, students, undefined, true);
            return `${plural(students.length, 'student')} sent`;
          }),
      })),
    );
  };

  const choose = (c: ServerClass) => {
    haptic();
    actions(c.name, [
      {
        label: 'Use a list from Marking',
        detail: 'For the list from SAP, open the class in SAP attendance',
        icon: 'classes',
        run: () => fromMarking(c),
      },
      ...(attendanceAvailable
        ? [
            {
              label: 'Choose its SAP class',
              icon: 'calendar' as const,
              run: () =>
                run(async () => {
                  const picked = await pickSapClass(c.id);
                  if (!picked) return;
                  await page()?.send([{ id: c.id, course: picked }]);
                  return 'SAP class chosen';
                }),
            },
          ]
        : []),
    ]);
  };

  return (
    <Screen title="Class lists" backLabel="QR attendance">
      {problem && (
        <div class="notice trouble" role="alert">
          {problem}
          <div>
            <button onClick={() => setAttempt((n) => n + 1)}>Try again</button>
          </div>
        </div>
      )}
      {!classes ? (
        !problem && (
          <div class="opening" role="status">
            <i />
            <p>Reading the class page</p>
          </div>
        )
      ) : classes.length ? (
        <>
          <p class="hint">
            To send a list from SAP, open that class in SAP attendance and tap Use this list for QR attendance at the bottom.
          </p>
          <div class="group courses">
            {classes.map((c) => (
              <button key={c.id} class="row" onClick={() => choose(c)}>
                <span class="row-main">
                  <span class="wrap">{c.name}</span>
                  <small>
                    {[c.detail, c.count ? plural(c.count, 'student') : 'no student list'].filter(Boolean).join(', ')}
                  </small>
                  <small>{c.course ? `SAP: ${courseName(c.course)}` : 'No SAP class chosen'}</small>
                </span>
                <Icon name="next" size={16} />
              </button>
            ))}
          </div>
        </>
      ) : (
        <Empty icon="classes" title="No classes yet" text="Go back and tap Send my timetable, or add a class on the class page." />
      )}
    </Screen>
  );
}
