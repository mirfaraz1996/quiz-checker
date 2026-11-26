/** Bottom sheets, confirmations, toasts and the full-screen layer, shown above every screen. */
import type { ComponentChildren, VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { haptic } from '../device';
import { redraw } from '../store';
import { drag } from './gestures';
import { Icon, type IconName } from './icons';

interface SheetItem {
  id: number;
  title: string;
  render: (close: () => void) => ComponentChildren;
  closing: boolean;
  onClosed?: () => void;
}

interface Toast {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
  /** Called once when the toast goes away. */
  done?: () => void;
}

let sheets: SheetItem[] = [];
let toast: Toast | null = null;
let toastTimer = 0;
let cover: (() => VNode) | null = null;
let counter = 0;

export function openSheet(title: string, render: SheetItem['render'], onClosed?: () => void) {
  const id = ++counter;
  sheets = [...sheets, { id, title, render, closing: false, onClosed }];
  redraw();
  return () => closeSheet(id);
}

function closeSheet(id: number) {
  const item = sheets.find((s) => s.id === id);
  if (!item || item.closing) return;
  item.closing = true;
  redraw();
  setTimeout(() => {
    sheets = sheets.filter((s) => s.id !== id);
    item.onClosed?.();
    redraw();
  }, 260);
}

export const closeAllSheets = () => sheets.forEach((s) => closeSheet(s.id));

export interface Choice {
  label: string;
  detail?: string;
  icon?: IconName;
  danger?: boolean;
  selected?: boolean;
  run: () => void;
}

/** A list of things to do, in a bottom sheet. */
export function actions(title: string, choices: Choice[]) {
  openSheet(title, (close) => (
    <div class="group">
      {choices.map((c) => (
        <button
          key={c.label}
          class={`row ${c.danger ? 'danger' : ''}`}
          onClick={() => {
            haptic();
            close();
            // Let this sheet start closing before the next thing appears.
            setTimeout(c.run, 60);
          }}
        >
          {c.icon && <Icon name={c.icon} />}
          <span class="row-main">
            <span>{c.label}</span>
            {c.detail && <small>{c.detail}</small>}
          </span>
          {c.selected && <Icon name="check" />}
        </button>
      ))}
    </div>
  ));
}

export function confirmSheet(title: string, message: string, label: string): Promise<boolean> {
  haptic('warning');
  return new Promise((resolve) => {
    let answer = false;
    openSheet(
      title,
      (close) => (
        <>
          <p class="muted">{message}</p>
          <button class="btn destructive" onClick={() => ((answer = true), close())}>{label}</button>
          <button class="btn plain" onClick={close}>Cancel</button>
        </>
      ),
      () => resolve(answer),
    );
  });
}

export function showToast(text: string, action?: Toast['action'], done?: () => void) {
  if (!text) return;
  clearTimeout(toastTimer);
  toast?.done?.();
  toast = { id: ++counter, text, action, done };
  redraw();
  toastTimer = window.setTimeout(dismissToast, action ? 5000 : 2600);
}

function dismissToast() {
  clearTimeout(toastTimer);
  const old = toast;
  toast = null;
  old?.done?.();
  redraw();
}

/** A layer over the whole app (scan progress, picture viewer). */
export function setCover(render: (() => VNode) | null) {
  cover = render;
  redraw();
}

function Sheet({ item }: { item: SheetItem }) {
  const panel = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setShown(true), 20);
    return () => clearTimeout(t);
  }, []);
  const handle = drag({
    axis: 'y',
    move: (_, dy) => {
      const el = panel.current!;
      el.style.transition = 'none';
      el.style.transform = `translateY(${Math.max(0, dy)}px)`;
    },
    end: (_, dy, __, vy) => {
      const el = panel.current!;
      el.style.transition = '';
      el.style.transform = '';
      if (dy > 110 || vy > 0.5) closeSheet(item.id);
    },
  });
  return (
    <div class={`layer sheet-layer ${shown && !item.closing ? 'open' : ''}`}>
      <div class="scrim" onClick={() => closeSheet(item.id)} />
      <div class="sheet" ref={panel} role="dialog" aria-modal="true" aria-label={item.title}>
        <div class="sheet-grab" {...handle}>
          <i />
          <div class="sheet-head">
            <h2>{item.title}</h2>
            <button class="round" aria-label="Close" onPointerDown={(e) => e.stopPropagation()} onClick={() => closeSheet(item.id)}>
              <Icon name="close" size={18} />
            </button>
          </div>
        </div>
        <div class="sheet-body">{item.render(() => closeSheet(item.id))}</div>
      </div>
    </div>
  );
}

/** Keeps bottom sheets above the on-screen keyboard. */
function useKeyboardInset() {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const measure = () => {
      const hidden = Math.max(0, window.innerHeight - view.height - view.offsetTop);
      document.documentElement.style.setProperty('--kb', `${hidden > 80 ? hidden : 0}px`);
    };
    view.addEventListener('resize', measure);
    view.addEventListener('scroll', measure);
    return () => {
      view.removeEventListener('resize', measure);
      view.removeEventListener('scroll', measure);
    };
  }, []);
}

export function Overlays() {
  useKeyboardInset();
  return (
    <>
      {sheets.map((s) => <Sheet key={s.id} item={s} />)}
      {cover?.()}
      {toast && (
        <div class="toast" key={toast.id} role="status">
          <span>{toast.text}</span>
          {toast.action && (
            <button
              onClick={() => {
                toast!.action!.run();
                dismissToast();
              }}
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </>
  );
}
