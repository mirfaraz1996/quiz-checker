/** Full screen page pictures: pinch or double tap to zoom, swipe between pages. */
import { useRef, useState } from 'preact/hooks';
import type { PageImage } from '../types';
import { Icon } from './icons';
import { setCover } from './overlay';
import { usePage } from './parts';

interface Props {
  pages: PageImage[];
  start: number;
  onSplit?: (page: PageImage) => void;
}

function Viewer({ pages, start, onSplit }: Props) {
  const [at, setAt] = useState(start);
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0, moving: false });
  const url = usePage(pages[at].id);
  const stage = useRef<HTMLDivElement>(null);
  const touch = useRef({ points: new Map<number, { x: number; y: number }>(), from: view, distance: 0, centre: { x: 0, y: 0 }, tap: 0, moved: false });
  const close = () => setCover(null);

  const local = (e: PointerEvent) => {
    const el = stage.current!, box = el.getBoundingClientRect(), s = box.width / el.offsetWidth || 1;
    return { x: (e.clientX - box.left) / s - el.offsetWidth / 2, y: (e.clientY - box.top) / s - el.offsetHeight / 2 };
  };
  const middle = () => {
    const p = [...touch.current.points.values()];
    return { x: p.reduce((a, b) => a + b.x, 0) / p.length, y: p.reduce((a, b) => a + b.y, 0) / p.length };
  };
  const spread = () => {
    const [a, b] = [...touch.current.points.values()];
    return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  /** Start measuring again whenever a finger arrives or leaves. */
  const rebase = (from = view) => Object.assign(touch.current, { from, distance: spread(), centre: touch.current.points.size ? middle() : { x: 0, y: 0 } });

  const down = (e: PointerEvent) => {
    stage.current!.setPointerCapture?.(e.pointerId);
    if (!touch.current.points.size) touch.current.moved = false;
    touch.current.points.set(e.pointerId, local(e));
    rebase();
  };
  const move = (e: PointerEvent) => {
    const t = touch.current;
    if (!t.points.has(e.pointerId)) return;
    t.points.set(e.pointerId, local(e));
    const now = middle(), dx = now.x - t.centre.x, dy = now.y - t.centre.y;
    if (Math.abs(dx) + Math.abs(dy) > 6 || t.points.size > 1) t.moved = true;
    if (!t.moved) return;
    const zoom = t.distance ? Math.max(1, Math.min(5, (t.from.zoom * spread()) / t.distance)) : t.from.zoom;
    const k = zoom / t.from.zoom;
    // Keep the point between the fingers still while zooming.
    setView({ zoom, x: now.x - (t.centre.x - t.from.x) * k, y: now.y - (t.centre.y - t.from.y) * k, moving: true });
  };
  const up = (e: PointerEvent) => {
    const t = touch.current;
    if (!t.points.has(e.pointerId)) return;
    const last = local(e);
    t.points.delete(e.pointerId);
    if (t.points.size) return rebase();
    if (!t.moved) {
      if (e.timeStamp - t.tap < 300) {
        t.tap = 0;
        setView(view.zoom > 1 ? { zoom: 1, x: 0, y: 0, moving: false } : { zoom: 2.6, x: -last.x * 1.6, y: -last.y * 1.6, moving: false });
      } else t.tap = e.timeStamp;
      return;
    }
    if (view.zoom <= 1.02) {
      if (Math.abs(view.x) > 60 && Math.abs(view.x) > Math.abs(view.y)) setAt(Math.max(0, Math.min(pages.length - 1, at + (view.x < 0 ? 1 : -1))));
      else if (view.y > 110) return close();
      return setView({ zoom: 1, x: 0, y: 0, moving: false });
    }
    const el = stage.current!;
    const limit = (v: number, size: number) => Math.max((-size * (view.zoom - 1)) / 2, Math.min((size * (view.zoom - 1)) / 2, v));
    setView({ zoom: view.zoom, x: limit(view.x, el.offsetWidth), y: limit(view.y, el.offsetHeight), moving: false });
  };

  return (
    <div class="layer viewer" role="dialog" aria-label="Scanned page">
      <header>
        <button class="round" aria-label="Close" onClick={close}><Icon name="close" size={20} /></button>
        <span>Page {at + 1} of {pages.length}</span>
        <button class="round" aria-label={view.zoom > 1 ? 'Zoom out' : 'Zoom in'} onClick={() => setView({ zoom: view.zoom > 1 ? 1 : 2.4, x: 0, y: 0, moving: false })}>
          <Icon name={view.zoom > 1 ? 'minus' : 'plus'} size={20} />
        </button>
      </header>
      <div class="stage" ref={stage} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {url ? (
          <img
            src={url}
            alt={`Page ${at + 1}`}
            draggable={false}
            style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`, transition: view.moving ? 'none' : undefined }}
          />
        ) : (
          url === null && <p>The picture of this page is not on this phone.</p>
        )}
      </div>
      <footer>
        {pages.length > 1 && (
          <div class="dots">
            {pages.map((p, i) => (
              <button key={p.id} class={i === at ? 'on' : ''} aria-label={`Page ${i + 1}`} onClick={() => (setAt(i), setView({ zoom: 1, x: 0, y: 0, moving: false }))} />
            ))}
          </div>
        )}
        {onSplit && at > 0 ? (
          <button class="btn" onClick={() => (close(), onSplit(pages[at]))}>This page is another student</button>
        ) : (
          <p>Pinch or double tap to zoom</p>
        )}
      </footer>
    </div>
  );
}

export const openViewer = (props: Props) => setCover(() => <Viewer {...props} />);
