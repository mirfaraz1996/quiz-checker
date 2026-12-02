// Talking to the teacher's class page on Cloudflare.
import type { PageQuiz, setupFor } from '../core/online';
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
    readonly status = 0,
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

/** Sends one request and hands the answer to `read`, giving up after `wait`. */
async function ask<T>(
  url: string,
  init: RequestInit,
  wait: number,
  read: (response: Response) => Promise<T>,
): Promise<{ response: Response; data: T }> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), wait);
  try {
    const response = await fetch(url, { ...init, signal: abort.signal });
    return { response, data: await read(response) };
  } catch {
    throw new ApiError('The class page could not be reached. Check your connection and the address.', 'offline');
  } finally {
    clearTimeout(timer);
  }
}

type Refusal = { error?: string; reason?: string } | null;
const refused = (response: Response, data: Refusal) =>
  new ApiError(data?.error ?? 'That address did not answer like a class page.', data?.reason ?? '', response.status);

async function request<T>(url: string, method: string, path: string, token: string, body?: unknown, wait = 20000): Promise<T> {
  const { response, data } = await ask(
    `${url}/api/${path}`,
    {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    wait,
    (r) => r.json().catch(() => null) as Promise<Refusal>,
  );
  if (!response.ok || !data) throw refused(response, data);
  return data as T;
}

/** A photo kept on the class page. */
async function download(url: string, path: string, token: string): Promise<Blob> {
  const { response, data } = await ask<Blob | Refusal>(
    `${url}/api/${path}`,
    { headers: { authorization: `Bearer ${token}` } },
    45000,
    (r) => (r.ok ? r.blob() : r.json().catch(() => null)),
  );
  if (!(data instanceof Blob)) throw refused(response, data);
  if (data.type !== 'image/jpeg') throw refused(response, null);
  return data;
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
  const call = <T>(method: string, path: string, body?: unknown, wait?: number) =>
    request<T>(server.url, method, `teacher/${path}`, server.token, body, wait);
  const quiz = (id: string) => `quizzes/${encodeURIComponent(id)}`;
  const paper = (id: string, no: string) => `${quiz(id)}/papers/${encodeURIComponent(no)}`;
  return {
    quiz: (id: string) => call<PageQuiz>('GET', quiz(id)),
    saveQuiz: (id: string, setup: ReturnType<typeof setupFor>) => call<PageQuiz>('PUT', quiz(id), setup),
    collect: (id: string, minutes: number) => call<PageQuiz>('POST', `${quiz(id)}/collect`, { minutes }),
    sendPage: (id: string, no: string, page: number, data: string) =>
      call('PUT', `${paper(id, no)}/pages/${page}`, { data }, 60000),
    /** Says that the pages just sent are this student's sheet, and what is on it. */
    sendMarks: (
      id: string,
      no: string,
      marks: { answers?: { letter: string; check: boolean }[]; partB: number | null; reviewed?: boolean; gridMissing?: boolean },
    ) => call<PageQuiz>('POST', paper(id, no), { scanned: true, ...marks }),
    photo: (id: string, no: string, page: number) => download(server.url, `teacher/${paper(id, no)}/pages/${page}`, server.token),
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
