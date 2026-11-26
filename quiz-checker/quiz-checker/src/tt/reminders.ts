// Class reminders are iPhone notifications that repeat every week, so they
// arrive even when the app is closed.
import { LocalNotifications, type Weekday } from '@capacitor/local-notifications';
import { REMINDER_BASE, type Reminder } from '../core/timetable';
import { isNative } from '../native';

export type Permission = 'granted' | 'denied' | 'ask' | 'unavailable';

const ours = (id: number) => id >= REMINDER_BASE && id < REMINDER_BASE + 1000;

export async function permission(request = false): Promise<Permission> {
  if (!isNative) return 'unavailable';
  let state = (await LocalNotifications.checkPermissions()).display;
  if (request && state !== 'granted' && state !== 'denied') state = (await LocalNotifications.requestPermissions()).display;
  return state === 'granted' ? 'granted' : state === 'denied' ? 'denied' : 'ask';
}

async function apply(list: Reminder[]) {
  const pending = (await LocalNotifications.getPending()).notifications.filter((n) => ours(n.id));
  if (pending.length) await LocalNotifications.cancel({ notifications: pending.map((n) => ({ id: n.id })) });
  if (!list.length || (await permission()) !== 'granted') return;
  await LocalNotifications.schedule({
    notifications: list.map((r) => ({
      id: r.id,
      title: r.title,
      body: r.body,
      sound: 'default',
      // iOS counts weekdays from Sunday = 1.
      schedule: {
        on: { weekday: (((r.day + 1) % 7) + 1) as Weekday, hour: Math.floor(r.minutes / 60), minute: r.minutes % 60 },
      },
    })),
  });
}

let queue: Promise<unknown> = Promise.resolve();

/** Replaces every scheduled class reminder with this list. */
export function syncReminders(list: Reminder[]): Promise<void> {
  if (!isNative) return Promise.resolve();
  const done = queue.then(() => apply(list)).catch((e) => console.error(e));
  queue = done;
  return done;
}

/** One notification a few seconds from now, to prove they arrive. */
export async function testReminder(sample?: Reminder): Promise<string> {
  if (!isNative) return 'Notifications work in the installed iPhone app.';
  if ((await permission(true)) !== 'granted') return 'Allow notifications in iPhone Settings, under Quiz Checker.';
  await LocalNotifications.schedule({
    notifications: [
      {
        id: REMINDER_BASE + 999,
        title: sample?.title ?? 'Class reminder',
        body: sample?.body ?? 'This is how your reminders will look.',
        sound: 'default',
        schedule: { at: new Date(Date.now() + 5000) },
      },
    ],
  });
  return 'A test reminder arrives in 5 seconds.';
}
