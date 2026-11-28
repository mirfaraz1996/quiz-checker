// Talking to the teacher's class page on Cloudflare.
import type { QrClass, QrStudent } from '../core/qr';

export interface ServerClass extends QrClass {
  course: string;
  count: number;
}

export interface ServerSession {
  id: string;
  class: string;
  name: string;
  date: string;
  ended: number | null;
  present: number;
  total: number;
  /** When this was ticked as entered in SAP. Missing on a class page that has not been updated. */
  sap?: number | null;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly reason = '',
  ) {
    super(message);
  }
}

/** Accepts the address as typed or copied. Null when it cannot be a class page. */
export function pageAddress(text: string): string | null {
  const typed = text.replace(/\s+/g, '');
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(typed) ? typed : `https://${typed}`);
    // Plain http is only for trying it out on this machine.
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return null;
    return local || url.hostname.includes('.') ? url.origin : null;
  } catch {
    return null;
  }
}

async function request<T>(url: string, method: string, path: string, token: string, body?: unknown): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 20000);
  let response: Response;
  let data: { error?: string; reason?: string } | null;
  try {
    response = await fetch(`${url}/api/${path}`, {
      method,
      signal: abort.signal,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    data = await response.json().catch(() => null);
  } catch {
    throw new ApiError('The class page could not be reached. Check your connection and the address.', 'offline');
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok || !data)
    throw new ApiError(data?.error ?? 'That address did not answer like a class page.', data?.reason ?? '');
  return data as T;
}

async function checkAddress(url: string) {
  const info = await request<{ app?: string }>(url, 'GET', 'info', '');
  if (info.app !== 'qr-attendance') throw new ApiError('That address is not your class page.');
}

/** Signs this phone in. The passcode is used once and not kept. */
export async function link(url: string, passcode: string): Promise<string> {
  await checkAddress(url);
  return (await request<{ token: string }>(url, 'POST', 'link', '', { passcode })).token;
}

/**
 * Signing in with the code on the computer's screen, in two steps. First the
 * phone takes the code and gets a number; the computer shows the same number.
 */
export async function claimPair(url: string, code: string) {
  await checkAddress(url);
  return request<{ claim: string; number: string }>(url, 'POST', 'pair', '', { code });
}

/** Then it asks until the teacher allows it there, which brings the token. */
export const askPair = (url: string, code: string, claim: string) =>
  request<{ token?: string }>(url, 'POST', 'pair', '', { code, claim });

export const classPage = (server: { url: string; token: string }) => {
  const call = <T>(method: string, path: string, body?: unknown) =>
    request<T>(server.url, method, `teacher/${path}`, server.token, body);
  return {
    state: () => call<{ classes: ServerClass[]; sessions: ServerSession[] }>('GET', 'state'),
    session: (id: string) => call<{ code?: string }>('GET', `sessions/${encodeURIComponent(id)}`),
    inSap: (id: string) => call('POST', `sessions/${encodeURIComponent(id)}/sap`, { done: true }),
    mark: (id: string, no: string, present: boolean) =>
      call<{ code?: string }>('POST', `sessions/${encodeURIComponent(id)}/mark`, { no, present }),
    roster: (id: string) => call<{ students: QrStudent[] }>('GET', `classes/${encodeURIComponent(id)}`),
    send: (classes: Array<Partial<ServerClass> & { id: string; students?: QrStudent[] }>, timetable = false) =>
      call('PUT', 'classes', { classes, timetable }),
  };
};
