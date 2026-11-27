// Things both attendance screens do.
import { chooseClass, chooseOnSap, connect, report, showSap } from '../../att/session';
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

export const dayName = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', options);
export const longDay = (iso: string) => dayName(iso, { weekday: 'long', day: 'numeric', month: 'long' });
