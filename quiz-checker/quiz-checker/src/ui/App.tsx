/** The shell: four tabs with their own screen stacks, transitions and the tab bar. */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { haptic, statusBar } from '../device';
import { checkQueue } from './queries';
import { db, saveError, settings, subscribe } from '../store';
import { drag } from './gestures';
import { Icon, type IconName } from './icons';
import { NavContext, type Nav, type Route, type Tab } from './nav';
import { closeAllSheets, Overlays } from './overlay';
import { Home } from './Home';
import { Classes } from './Classes';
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

const TABS: { tab: Tab; label: string; icon: IconName }[] = [
  { tab: 'home', label: 'Home', icon: 'home' },
  { tab: 'classes', label: 'Classes', icon: 'classes' },
  { tab: 'reports', label: 'Reports', icon: 'chart' },
  { tab: 'settings', label: 'Settings', icon: 'gear' },
];

let nextKey = 10;
const root = (tab: Tab, key: number): Entry => ({ key, route: { name: tab } });

function view(route: Route) {
  switch (route.name) {
    case 'home':
      return <Home />;
    case 'classes':
      return <Classes />;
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

  const [tab, setTab] = useState<Tab>('home');
  const [stacks, setStacks] = useState<Record<Tab, Entry[]>>({
    home: [root('home', 1)],
    classes: [root('classes', 2)],
    reports: [root('reports', 3)],
    settings: [root('settings', 4)],
  });
  const [leaving, setLeaving] = useState<{ tab: Tab; entry: Entry } | null>(null);
  const visited = useRef(new Set<Tab>(['home']));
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
      // The key screen asks before leaving, so it only closes through its Back button.
      if (stack.length < 2 || stack[stack.length - 1].route.name === 'key' || e.clientX - box.left > 26) return false;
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

  // Close screens whose class or quiz no longer exists.
  useEffect(() => {
    const exists = ({ route }: Entry) =>
      route.name === 'section' || route.name === 'student'
        ? db.sections.some((x) => x.id === route.id)
        : route.name === 'quiz' || route.name === 'key'
          ? db.quizzes.some((x) => x.id === route.id)
          : true;
    if (Object.values(stacks).every((list) => list.every(exists))) return;
    const keep = (list: Entry[]) => {
      const gone = list.findIndex((e) => !exists(e));
      return gone < 0 ? list : list.slice(0, gone);
    };
    setStacks((all) => ({ home: keep(all.home), classes: keep(all.classes), reports: keep(all.reports), settings: keep(all.settings) }));
  });

  const s = settings();
  const dark = useDark(s.theme);
  useEffect(() => {
    statusBar(dark);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  }, [dark]);

  const top = stack[stack.length - 1].route.name;
  const immersive = top === 'review' || top === 'key';
  const toCheck = checkQueue().length;

  const tabButton = ({ tab: t, label, icon }: (typeof TABS)[number]) => (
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
      <div class={`app ${immersive ? 'immersive' : ''}`} data-theme={dark ? 'dark' : 'light'} data-accent={s.accent} ref={frame}>
        <div class="views" onPointerDownCapture={swipeBack.onPointerDown}>
          {TABS.filter((t) => visited.current.has(t.tab)).map(({ tab: t }) => {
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
          {TABS.slice(0, 2).map(tabButton)}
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
          {TABS.slice(2).map(tabButton)}
        </nav>
        {saveError && <div class="banner" role="alert">{saveError}</div>}
        {!s.onboarded && db.sections.length === 0 && <Onboarding />}
        <Overlays />
      </div>
    </NavContext.Provider>
  );
}
