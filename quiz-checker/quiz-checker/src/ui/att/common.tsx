// Things both attendance screens do.
import { att, chooseClass, chooseOnSap, connect, report, showSap } from '../../att/session';
import type { PortalError } from '../../att/portal';
import { shareText } from '../../share';
import { showToast } from '../overlay';

/** Runs a SAP request from a button, saying what went wrong if it fails. */
async function attempt(job: Promise<unknown>) {
  try {
    await job;
  } catch (e) {
    // Starting SAP again interrupts whatever was running, which is expected.
    if ((e as PortalError).trouble !== 'cancelled') showToast((e as Error).message);
  }
}

export const lookAtSap = () => attempt(showSap());
export const pickClass = () => attempt(chooseClass());
export const pickOnSap = () => attempt(chooseOnSap());
export const signIn = () => attempt(connect());
export const startAgainFor = (course?: string) => attempt(connect(course));

export async function shareReport(error?: PortalError) {
  try {
    showToast(await shareText(await report(error)));
  } catch (e) {
    showToast(`Could not share the report: ${(e as Error).message}`);
  }
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Signing in may already be opening a class; let that finish before asking for another. */
export const settled = async () => {
  while (att.opening || att.busy) await pause(300);
};

/** Shows SAP's sign-in page if the app is not signed in. False if the teacher closes it. */
export async function signedIn(course?: string): Promise<boolean> {
  if (att.connected && !att.stale) return true;
  const ok = await connect(course);
  if (ok) await settled();
  return ok;
}

export const dayName = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', options);
export const longDay = (iso: string) => dayName(iso, { weekday: 'long', day: 'numeric', month: 'long' });
