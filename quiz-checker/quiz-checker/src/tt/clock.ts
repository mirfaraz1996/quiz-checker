// The time the timetable goes by. Kept in one place so it can be set for trying things out.
import { useEffect, useState } from 'preact/hooks';

let shift = 0;
const listeners = new Set<() => void>();

export const now = () => new Date(Date.now() + shift);

/** Pretend it is another time; null goes back to the phone's clock. */
export function setClock(at: Date | null) {
  shift = at ? at.getTime() - Date.now() : 0;
  listeners.forEach((fn) => fn());
}

/** Re-renders every `ms`, and as soon as the app comes back to the front. */
export function useNow(ms = 15000): Date {
  const [, setTick] = useState(0);
  useEffect(() => {
    const tick = () => setTick((n) => n + 1);
    const timer = setInterval(tick, ms);
    listeners.add(tick);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      listeners.delete(tick);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [ms]);
  return now();
}
