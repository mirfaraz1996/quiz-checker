import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { haptic } from '../device';
import type { Rect } from '../core/grid';
import { pageUrl, settings } from '../store';
import { drag } from './gestures';
import { Icon, type IconName } from './icons';
import { useNav } from './nav';

export function Screen(props: {
  title: string;
  subtitle?: string;
  action?: ComponentChildren;
  footer?: ComponentChildren;
  /** Root screens of a tab have no back button. */
  root?: boolean;
  backLabel?: string;
  onBack?: () => void;
  class?: string;
  children: ComponentChildren;
}) {
  const nav = useNav();
  const [scrolled, setScrolled] = useState(false);
  return (
    <div class={`screen ${props.root ? 'root' : ''} ${props.footer ? 'has-dock' : ''} ${props.class ?? ''}`}>
      <header class={`navbar ${scrolled ? 'solid' : ''}`}>
        <div class="navbar-side">
          {props.root ? (
            <NavButton icon="gear" label="Settings" onClick={() => nav.open({ name: 'settings' })} />
          ) : (
            <button class="back" onClick={props.onBack ?? nav.back}>
              <Icon name="back" size={20} />
              <span>{props.backLabel ?? 'Back'}</span>
            </button>
          )}
        </div>
        {props.root ? <ModuleSwitch /> : <div class="navbar-title" aria-hidden="true">{props.title}</div>}
        <div class="navbar-side end">{props.action}</div>
      </header>
      <div class="scroll" onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 38)}>
        <div class="content">
          <h1>{props.title}</h1>
          {props.subtitle && <p class="subtitle">{props.subtitle}</p>}
          {props.children}
        </div>
      </div>
      {props.footer && <footer class="dock">{props.footer}</footer>}
    </div>
  );
}

const MODULES = { marking: 'Marking', timetable: 'Timetable', attendance: 'Attendance' } as const;

/** The switch at the top of every first screen, between the parts of the app. */
function ModuleSwitch() {
  const nav = useNav();
  const current = settings().module;
  const names = Object.keys(MODULES) as (keyof typeof MODULES)[];
  return (
    <div class="modules" role="tablist" aria-label="Part of the app">
      <span class="thumb" style={{ transform: `translateX(${names.indexOf(current) * 100}%)` }} />
      {names.map((m) => (
        <button key={m} role="tab" aria-selected={m === current} onClick={() => (haptic(), nav.module(m))}>
          {MODULES[m]}
        </button>
      ))}
    </div>
  );
}

export function NavButton(props: { icon: IconName; label: string; onClick: () => void }) {
  return (
    <button class="round" aria-label={props.label} onClick={() => (haptic(), props.onClick())}>
      <Icon name={props.icon} size={20} />
    </button>
  );
}

export function Segmented<T extends string>(props: { options: { value: T; label: string; badge?: number }[]; value: T; onChange: (v: T) => void }) {
  const index = Math.max(0, props.options.findIndex((o) => o.value === props.value));
  return (
    <div class="segmented" role="tablist">
      <span class="thumb" style={{ width: `calc((100% - 6px) / ${props.options.length})`, transform: `translateX(${index * 100}%)` }} />
      {props.options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={o.value === props.value}
          onClick={() => {
            haptic();
            props.onChange(o.value);
          }}
        >
          {o.label}
          {!!o.badge && <em>{o.badge}</em>}
        </button>
      ))}
    </div>
  );
}

/** Pages side by side that follow the finger, kept in step with a Segmented control. */
export function Pager(props: { index: number; onIndex: (i: number) => void; children: ComponentChildren[] }) {
  const track = useRef<HTMLDivElement>(null);
  const pages = useRef<(HTMLDivElement | null)[]>([]);
  const [height, setHeight] = useState<number>();
  const count = props.children.length;
  // The pager is as tall as the page being shown, also while that page grows.
  useLayoutEffect(() => {
    const el = pages.current[props.index];
    if (!el) return;
    const measure = () => setHeight(el.offsetHeight);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [props.index]);
  const handlers = drag({
    axis: 'x',
    start: (e) => !(e.target as HTMLElement).closest('[data-noswipe], input, textarea'),
    move: (dx) => {
      const edge = (props.index === 0 && dx > 0) || (props.index === count - 1 && dx < 0);
      track.current!.style.transition = 'none';
      track.current!.style.transform = `translateX(calc(${-100 * props.index}% + ${edge ? dx / 4 : dx}px))`;
    },
    end: (dx, _, vx) => {
      const el = track.current!;
      el.style.transition = '';
      const step = dx < -60 || vx < -0.4 ? 1 : dx > 60 || vx > 0.4 ? -1 : 0;
      const next = Math.min(count - 1, Math.max(0, props.index + step));
      el.style.transform = `translateX(${-100 * next}%)`;
      if (next !== props.index) props.onIndex(next);
    },
  });
  return (
    <div class="pager" style={{ height }} {...handlers}>
      <div class="pager-track" ref={track} style={{ transform: `translateX(${-100 * props.index}%)` }}>
        {props.children.map((child, i) => (
          <div key={i} class="pager-page" aria-hidden={i !== props.index} {...({ inert: i !== props.index ? '' : undefined } as object)}>
            <div ref={(el) => void (pages.current[i] = el)}>{child}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A row that slides left to show a delete button. */
export function SwipeRow(props: { label?: string; onDelete: () => void; children: ComponentChildren }) {
  const front = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const width = 88;
  // The red backing only exists while the row is moved, so it never shows at the corners.
  const backing = (show: boolean) => {
    const row = front.current!.parentElement!;
    clearTimeout(Number(row.dataset.timer));
    if (show) row.classList.add('moved');
    else row.dataset.timer = String(setTimeout(() => row.classList.remove('moved'), 300));
  };
  const handlers = drag({
    axis: 'x',
    start: (e) => e.stopPropagation(),
    move: (dx) => {
      backing(true);
      front.current!.style.transition = 'none';
      front.current!.style.transform = `translateX(${Math.min(0, dx - (open ? width : 0))}px)`;
    },
    end: (dx, _, vx) => {
      const el = front.current!;
      const at = dx - (open ? width : 0);
      el.style.transition = '';
      if (at < -200) {
        el.style.transform = '';
        setOpen(false);
        backing(false);
        haptic('bump');
        return props.onDelete();
      }
      const next = vx < -0.3 || (at < -width / 2 && vx <= 0.3);
      el.style.transform = next ? `translateX(${-width}px)` : '';
      setOpen(next);
      if (!next) backing(false);
    },
  });
  return (
    <div class="swipe" data-noswipe>
      <button
        class="swipe-delete"
        tabIndex={open ? 0 : -1}
        onClick={() => {
          setOpen(false);
          front.current!.style.transform = '';
          backing(false);
          props.onDelete();
        }}
      >
        <Icon name="trash" />
        {props.label ?? 'Delete'}
      </button>
      <div class="swipe-front" ref={front} style={{ transform: open ? `translateX(${-width}px)` : undefined }} {...handlers}>
        {props.children}
      </div>
    </div>
  );
}

/** Counts up to a number the first time it appears and glides between changes. */
export function useTween(target: number, ms = 700) {
  const [value, setValue] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = performance.now(), begin = from.current;
    let frame = 0;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tick = (now: number) => {
      const t = still ? 1 : Math.min(1, (now - start) / ms);
      const v = begin + (target - begin) * (1 - Math.pow(1 - t, 3));
      from.current = v;
      setValue(v);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return value;
}

export const formatMark = (n: number) => String(Math.round(n * 100) / 100);

/** Animated progress ring with something in the middle. */
export function Ring(props: { percent: number | null; size?: number; stroke?: number; tone?: string; children?: ComponentChildren }) {
  const size = props.size ?? 64, stroke = props.stroke ?? 7;
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const value = useTween(Math.max(0, Math.min(100, props.percent ?? 0)));
  return (
    <div class={`ring ${props.tone ?? ''}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke-width={stroke} class="ring-track" />
        {value > 0.5 && (
          <circle cx={size / 2} cy={size / 2} r={r} stroke-width={stroke} class="ring-fill" stroke-dasharray={`${(value / 100) * c} ${c}`} />
        )}
      </svg>
      <div class="ring-label">{props.children}</div>
    </div>
  );
}

/** A score circled in red pen, drawn on each time the number changes. */
export function PenScore({ value, max }: { value: number; max: number }) {
  const shown = useTween(value, 500);
  return (
    <div class="penscore">
      <svg viewBox="0 0 120 100" aria-hidden="true">
        <path key={value} d="M78 10C46 1 11 18 8 48c-3 31 28 46 56 44 29-2 50-20 48-45C110 20 84 6 50 12" />
      </svg>
      <div>
        <b>{formatMark(Math.round(shown * 2) / 2)}</b>
        <span>{formatMark(max)}</span>
      </div>
    </div>
  );
}

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
  const hue = [...name].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
  return (
    <span class="avatar" style={{ width: size, height: size, fontSize: size * 0.38, '--hue': hue } as JSX.CSSProperties}>
      {initials || '?'}
    </span>
  );
}

export function Search(props: { value: string; placeholder: string; onChange: (v: string) => void }) {
  return (
    <label class="search">
      <Icon name="search" size={18} />
      <input type="search" value={props.value} placeholder={props.placeholder} aria-label={props.placeholder} autocorrect="off" onInput={(e) => props.onChange(e.currentTarget.value)} />
    </label>
  );
}

export function Chips<T extends string>(props: { options: { value: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div class="chips" data-noswipe>
      {props.options.map((o) => (
        <button key={o.value} class={o.value === props.value ? 'on' : ''} aria-pressed={o.value === props.value} onClick={() => (haptic(), props.onChange(o.value))}>
          {o.label}
          {o.count !== undefined && <em>{o.count}</em>}
        </button>
      ))}
    </div>
  );
}

export function Empty(props: { icon: IconName; title: string; text: string; children?: ComponentChildren }) {
  return (
    <div class="empty">
      <span class="empty-icon"><Icon name={props.icon} size={34} /></span>
      <h3>{props.title}</h3>
      <p>{props.text}</p>
      {props.children}
    </div>
  );
}

export function Toggle(props: { checked: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <button class={`toggle ${props.checked ? 'on' : ''}`} role="switch" aria-checked={props.checked} aria-label={props.label} onClick={() => (haptic('bump'), props.onChange(!props.checked))}>
      <i />
    </button>
  );
}

export function Stepper(props: { value: number; min: number; max: number; step?: number; label: string; onChange: (v: number) => void }) {
  const step = props.step ?? 1;
  const set = (v: number) => {
    haptic();
    props.onChange(Math.round(Math.min(props.max, Math.max(props.min, v)) * 100) / 100);
  };
  return (
    <div class="stepper" role="group" aria-label={props.label} data-noswipe>
      <button type="button" aria-label={`Less: ${props.label}`} disabled={props.value <= props.min} onClick={() => set(props.value - step)}><Icon name="minus" size={18} /></button>
      <output>{formatMark(props.value)}</output>
      <button type="button" aria-label={`More: ${props.label}`} disabled={props.value >= props.max} onClick={() => set(props.value + step)}><Icon name="plus" size={18} /></button>
    </div>
  );
}

export function Field(props: { label: string; children: ComponentChildren }) {
  return (
    <label class="field">
      <span>{props.label}</span>
      {props.children}
    </label>
  );
}

export function usePage(id: string | undefined) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setUrl(undefined);
    if (id) pageUrl(id).then((u) => live && setUrl(u));
    else setUrl(null);
    return () => void (live = false);
  }, [id]);
  return url;
}

/** Shows one rectangle cut out of a page image. */
export function Crop(props: { src: string; width: number; height: number; box: Rect; label: string }) {
  const { x, y, w, h } = props.box;
  return (
    <svg class="crop" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={props.label}>
      {/* The inner svg clips to the rectangle even when the outer shape differs. */}
      <svg width={w} height={h} viewBox={`${x} ${y} ${w} ${h}`} overflow="hidden">
        <image href={props.src} width={props.width} height={props.height} />
      </svg>
    </svg>
  );
}
