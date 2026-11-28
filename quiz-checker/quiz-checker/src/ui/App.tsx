/** The shell: four tabs with their own screen stacks, transitions and the tab bar. */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { haptic, statusBar } from '../device';
import { checkQueue } from './queries';
import { db, saveError, setSetting, settings, subscribe } from '../store';
import { exists as inTimetable, reminders } from '../core/timetable';
import { me } from '../tt/actions';
import { syncReminders } from '../tt/reminders';
import { Today } from './tt/Today';
import { Week } from './tt/Week';
import { Find } from './tt/Find';
import { Browse, WhoScreen } from './tt/Browse';
import { Clashes, Manage } from './tt/Manage';
import { Meet } from './tt/Meet';
import { Attendance } from './att/Attendance';
import { ClassScreen } from './att/ClassScreen';
import { SapImport } from './att/Import';
import { QrClasses, QrHome, QrResultScreen } from './att/Qr';
import { att } from '../att/session';
import { drag } from './gestures';
import { Icon, type IconName } from './icons';
import { FIRST_TAB, moduleOf, NavContext, type Module, type Nav, type Route, type Tab } from './nav';
import { closeAllSheets, Overlays } from './overlay';
import { Home } from './Home';
import { Classes } from './Classes';
import { Quizzes } from './Quizzes';
import { Reports } from './Reports';
import { SettingsScreen } from './Settings';
import { SectionScreen } from './SectionScreen';
import { QuizScreen } from './QuizScreen';
import { KeyScreen } from './KeyScreen';
import { ReviewScreen } from './ReviewScreen';
import { StudentScreen } from './StudentScreen';
import { openScan } from './ScanFlow';
import { Onboarding } from './Onboarding';

interface Entry {
  key: number;
  route: Route;
}

interface TabItem {
  tab: Tab;
  label: string;
  icon: IconName;
}

// Two tabs on each side of the round middle button.
const TABS: Record<Module, TabItem[]> = {
  marking: [
    { tab: 'home', label: 'Home', icon: 'home' },
    { tab: 'classes', label: 'Classes', icon: 'classes' },
    { tab: 'quizzes', label: 'Quizzes', icon: 'file' },
    { tab: 'reports', label: 'Reports', icon: 'chart' },
  ],
  timetable: [
    { tab: 'today', label: 'Today', icon: 'today' },
    { tab: 'week', label: 'My week', icon: 'calendar' },
    { tab: 'browse', label: 'Browse', icon: 'list' },
    { tab: 'manage', label: 'Manage', icon: 'edit' },
  ],
  // Attendance is one screen and the classes opened from it.
  attendance: [],
};
const ALL_TABS: Tab[] = ['home', 'classes', 'quizzes', 'reports', 'today', 'week', 'find', 'browse', 'manage', 'attendance'];

let nextKey = 20;
const root = (tab: Tab, key: number): Entry => ({ key, route: { name: tab } });
const freshStacks = () => Object.fromEntries(ALL_TABS.map((t, i) => [t, [root(t, i + 1)]])) as Record<Tab, Entry[]>;

function view(route: Route) {
  switch (route.name) {
    case 'home':
      return <Home />;
    case 'classes':
      return <Classes />;
    case 'quizzes':
      return <Quizzes />;
    case 'reports':
      return <Reports />;
    case 'settings':
      return <SettingsScreen />;
    case 'section':
      return <SectionScreen id={route.id} />;
    case 'quiz':
      return <QuizScreen id={route.id} />;
    case 'key':
      return <KeyScreen id={route.id} />;
    case 'review':
      return <ReviewScreen id={route.id} queue={route.queue} />;
    case 'student':
      return <StudentScreen id={route.id} roll={route.roll} name={route.student} />;
    case 'today':
      return <Today />;
    case 'week':
      return <Week />;
    case 'find':
      return <Find />;
    case 'browse':
      return <Browse />;
    case 'manage':
      return <Manage />;
    case 'who':
      return <WhoScreen who={route.who} />;
    case 'meet':
      return <Meet initial={route.whos} />;
    case 'clashes':
      return <Clashes />;
    case 'attendance':
      return <Attendance />;
    case 'class':
      return <ClassScreen date={route.date} result={route.result} />;
    case 'qr':
      return <QrHome from={route.from} />;
    case 'qrresult':
      return <QrResultScreen id={route.id} />;
    case 'qrclasses':
      return <QrClasses />;
    case 'sapimport':
      return <SapImport />;
  }
}

function useDark(theme: string) {
  const query = useMemo(() => matchMedia('(prefers-color-scheme: dark)'), []);
  const [system, setSystem] = useState(query.matches);
  useEffect(() => {
    const on = () => setSystem(query.matches);
    query.addEventListener('change', on);
    return () => query.removeEventListener('change', on);
  }, []);
  return theme === 'dark' || (theme === 'system' && system);
}

export function App() {
  const [, setTick] = useState(0);
  useEffect(() => subscribe(() => setTick((n) => n + 1)), []);
  // iOS scrolls the whole window to show the keyboard and may leave it there.
  useEffect(() => {
    const reset = () => setTimeout(() => !document.activeElement?.matches('input, textarea') && window.scrollTo(0, 0), 80);
    document.addEventListener('focusout', reset);
    return () => document.removeEventListener('focusout', reset);
  }, []);

  const [tab, showTab] = useState<Tab>(() => FIRST_TAB[settings().module]);
  // Where each part of the app was left.
  const lastTab = useRef<Record<Module, Tab>>({ ...FIRST_TAB });
  lastTab.current[moduleOf(tab)] = tab;
  const setTab = (to: Tab) => {
    showTab(to);
    if (moduleOf(to) !== settings().module) setSetting({ module: moduleOf(to) });
  };
  const [stacks, setStacks] = useState(freshStacks);
  const [leaving, setLeaving] = useState<{ tab: Tab; entry: Entry } | null>(null);
  const visited = useRef(new Set<Tab>([tab]));
  visited.current.add(tab);
  const stack = stacks[tab];
  const current = useRef({ tab, stack });
  current.current = { tab, stack };

  const pop = (animate: boolean) => {
    const { tab, stack } = current.current;
    if (stack.length < 2) return;
    const gone = stack[stack.length - 1];
    current.current = { tab, stack: stack.slice(0, -1) };
    if (animate) {
      setLeaving({ tab, entry: gone });
      setTimeout(() => setLeaving((l) => (l?.entry === gone ? null : l)), 340);
    }
    setStacks((s) => ({ ...s, [tab]: s[tab].filter((e) => e !== gone) }));
  };

  const nav: Nav = useMemo(
    () => ({
      open(route) {
        closeAllSheets();
        const { tab } = current.current;
        setStacks((s) => ({ ...s, [tab]: [...s[tab], { key: ++nextKey, route }] }));
      },
      back: () => pop(true),
      tab(to, ...path) {
        closeAllSheets();
        setTab(to);
        if (path.length)
          setStacks((s) => ({ ...s, [to]: [s[to][0], ...path.map((route) => ({ key: ++nextKey, route }))] }));
      },
      module(to) {
        closeAllSheets();
        setTab(lastTab.current[to]);
      },
    }),
    [],
  );

  const frame = useRef<HTMLDivElement>(null);
  const pageEls = () => {
    const el = frame.current!.querySelector('.tabview.active')!;
    return { top: el.querySelector<HTMLElement>(':scope > .page.top')!, under: el.querySelector<HTMLElement>(':scope > .page.under') };
  };
  const swipeBack = drag({
    axis: 'x',
    start: (e) => {
      const box = frame.current!.getBoundingClientRect();
      const { stack } = current.current;
      // These screens ask before leaving, so they only close through their Back button.
      const asks = ['key', 'class'].includes(stack[stack.length - 1].route.name);
      if (stack.length < 2 || asks || e.clientX - box.left > 26) return false;
      e.stopPropagation();
    },
    move: (dx) => {
      const { top, under } = pageEls();
      const x = Math.max(0, dx);
      top.style.transition = 'none';
      top.style.transform = `translateX(${x}px)`;
      if (under) {
        under.style.transition = 'none';
        under.style.transform = `translateX(${-26 + (26 * x) / top.offsetWidth}%)`;
      }
    },
    end: (dx, _, vx) => {
      const { top, under } = pageEls();
      const go = dx > top.offsetWidth * 0.35 || vx > 0.4;
      for (const el of [top, under]) if (el) el.style.transition = '';
      top.style.transform = go ? 'translateX(100%)' : '';
      if (under) under.style.transform = go ? 'translateX(0)' : '';
      if (go)
        setTimeout(() => {
          pop(false);
          if (under) under.style.transform = '';
        }, 300);
    },
  });

  // Close screens whose class, quiz or timetable no longer exists.
  useEffect(() => {
    const exists = ({ route }: Entry) => {
      if (route.name === 'section' || route.name === 'student') return db.sections.some((x) => x.id === route.id);
      if (route.name === 'quiz' || route.name === 'key') return db.quizzes.some((x) => x.id === route.id);
      if (route.name === 'meet' || route.name === 'clashes') return !!db.timetable;
      if (route.name === 'who') return !!db.timetable && inTimetable(db.timetable, route.who);
      // Gone after signing out of the university.
      if (route.name === 'class') return !!att.course;
      if (route.name === 'qrresult') return !!db.qr?.records.some((r) => r.session === route.id);
      if (route.name === 'qrclasses') return !!db.qr?.server;
      if (route.name === 'sapimport') return !!att.imported;
      return true;
    };
    if (Object.values(stacks).every((list) => list.every(exists))) return;
    const keep = (list: Entry[]) => {
      const gone = list.findIndex((e) => !exists(e));
      return gone < 0 ? list : list.slice(0, gone);
    };
    setStacks((all) => Object.fromEntries(ALL_TABS.map((t) => [t, keep(all[t])])) as Record<Tab, Entry[]>);
  });

  // Keep the iPhone's scheduled reminders in step with the timetable.
  const t = db.timetable;
  const who = me(t);
  const planned = t && who && t.remind.on ? reminders(t, who, t.remind.lead) : [];
  const plan = JSON.stringify(planned);
  useEffect(() => void syncReminders(planned), [plan]);

  const s = settings();
  const dark = useDark(s.theme);
  useEffect(() => {
    statusBar(dark);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  }, [dark]);

  const top = stack[stack.length - 1].route.name;
  const immersive = top === 'review' || top === 'key';
  const toCheck = checkQueue().length;

  const module = moduleOf(tab);
  const tabButton = ({ tab: t, label, icon }: TabItem) => (
    <button
      key={t}
      class={t === tab ? 'on' : ''}
      aria-current={t === tab ? 'page' : undefined}
      onClick={() => {
        haptic();
        // Tapping the open tab goes back to its first screen.
        if (t === tab) setStacks((all) => ({ ...all, [t]: all[t].slice(0, 1) }));
        else setTab(t);
      }}
    >
      <span class="tab-icon">
        <Icon name={icon} size={24} />
        {t === 'home' && toCheck > 0 && <em>{toCheck > 99 ? '99+' : toCheck}</em>}
      </span>
      {label}
    </button>
  );

  return (
    <NavContext.Provider value={nav}>
      <div class={`app ${immersive ? 'immersive' : ''} ${module === 'attendance' ? 'no-tabs' : ''}`} data-theme={dark ? 'dark' : 'light'} data-accent={s.accent} ref={frame}>
        <div class="views" onPointerDownCapture={swipeBack.onPointerDown}>
          {ALL_TABS.filter((t) => visited.current.has(t)).map((t) => {
            const entries = leaving?.tab === t ? [...stacks[t], leaving.entry] : stacks[t];
            const topAt = stacks[t].length - 1;
            return (
              <div key={t} class={`tabview ${t === tab ? 'active' : ''}`}>
                {entries.map((e, i) => (
                  <div
                    key={e.key}
                    class={`page ${i > topAt ? 'leaving' : i === topAt ? 'top' : i === topAt - 1 ? 'under' : 'hidden'} ${i > 0 ? 'pushed' : ''}`}
                  >
                    {view(e.route)}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
        <nav class="tabbar">
          {TABS[module].slice(0, 2).map(tabButton)}
          {module === 'marking' ? (
            <button
              class="scan-button"
              aria-label="Scan sheets"
              onClick={() => {
                haptic('bump');
                // On a quiz screen the sheets are almost certainly for that quiz.
                const route = stack[stack.length - 1].route;
                openScan(nav, route.name === 'quiz' ? route.id : undefined);
              }}
            >
              <span><Icon name="scan" size={28} /></span>
              Scan
            </button>
          ) : (
            <button
              class={`scan-button ${tab === 'find' ? 'on' : ''}`}
              aria-current={tab === 'find' ? 'page' : undefined}
              onClick={() => {
                haptic('bump');
                if (tab === 'find') setStacks((all) => ({ ...all, find: all.find.slice(0, 1) }));
                else setTab('find');
              }}
            >
              <span><Icon name="search" size={26} /></span>
              Who’s free
            </button>
          )}
          {TABS[module].slice(2).map(tabButton)}
        </nav>
        {saveError && <div class="banner" role="alert">{saveError}</div>}
        {!s.onboarded && db.sections.length === 0 && !db.timetable && <Onboarding />}
        <Overlays />
      </div>
    </NavContext.Provider>
  );
}
