/** Pointer based swiping that works for touch on the phone and the mouse in a browser. */

interface DragOptions {
  axis: 'x' | 'y';
  /** Return false to ignore a touch. */
  start?: (e: PointerEvent) => boolean | void;
  move: (dx: number, dy: number) => void;
  /** Velocities are in pixels per millisecond. */
  end: (dx: number, dy: number, vx: number, vy: number) => void;
}

/** The demo draws the phone scaled down, so convert screen pixels to app pixels. */
function scaleOf(el: HTMLElement) {
  return el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1;
}

export function drag(options: DragOptions) {
  return {
    onPointerDown(down: PointerEvent) {
      if (down.button > 0 || options.start?.(down) === false) return;
      const el = down.currentTarget as HTMLElement;
      const scale = scaleOf(el) || 1;
      let active = false, lastX = down.clientX, lastY = down.clientY, lastT = down.timeStamp, vx = 0, vy = 0;
      const move = (e: PointerEvent) => {
        if (e.pointerId !== down.pointerId) return;
        const dx = (e.clientX - down.clientX) / scale, dy = (e.clientY - down.clientY) / scale;
        if (!active) {
          if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
          // Moving the other way means the person is scrolling: let go.
          const along = options.axis === 'x' ? Math.abs(dx) : Math.abs(dy);
          const across = options.axis === 'x' ? Math.abs(dy) : Math.abs(dx);
          if (along < across * 1.2) return stop();
          active = true;
          try {
            el.setPointerCapture(e.pointerId);
          } catch {
            /* the pointer is already gone */
          }
        }
        const dt = Math.max(1, e.timeStamp - lastT);
        vx = (e.clientX - lastX) / scale / dt;
        vy = (e.clientY - lastY) / scale / dt;
        [lastX, lastY, lastT] = [e.clientX, e.clientY, e.timeStamp];
        options.move(dx, dy);
      };
      const up = (e: PointerEvent) => {
        if (e.pointerId !== down.pointerId) return;
        stop();
        if (!active) return;
        // A swipe must not also count as a tap on whatever is under the finger.
        const swallow = (c: Event) => (c.stopPropagation(), c.preventDefault());
        window.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 50);
        const still = e.timeStamp - lastT > 90;
        options.end(
          (e.clientX - down.clientX) / scale,
          (e.clientY - down.clientY) / scale,
          still ? 0 : vx,
          still ? 0 : vy,
        );
      };
      const stop = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    },
  };
}
