/**
 * The one place the app talks to the API. Every call is same-origin JSON; the session travels in an HttpOnly
 * cookie the browser manages, and requests that change something carry the session's CSRF token.
 */
import {
  CSRF_HEADER,
  deviceTimeZone,
  ErrorCode,
  REQUEST_ID_HEADER,
  TIME_ZONE_HEADER,
} from '@diary/shared';

/** A failed API call, with the server's error code and the request ID shown in error toasts. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly requestId: string | null,
    readonly details: Readonly<Record<string, string | number>> = {},
  ) {
    super(`${status} ${code}`);
    this.name = 'ApiError';
  }

  /** The session has ended (or never existed); the app goes back to the sign-in screen. */
  get signedOut(): boolean {
    return this.status === 401 && this.code === ErrorCode.Unauthorized;
  }
}

/** Code used when the network itself failed, so no response (and no request ID) exists. */
export const NETWORK_ERROR = 'network_error';

/** The server couldn't be reached or had a fault of its own, so its answer may differ next time. */
export function isUnreachable(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 0 || error.status >= 500);
}

/**
 * Whether a screen has to show an error: a refresh that couldn't reach the server leaves what it already has, but an
 * entry the server says is gone must not stay on screen.
 */
export function failedToLoad(query: { isError: boolean; error: unknown; data: unknown }): boolean {
  return query.isError && (query.data === undefined || !isUnreachable(query.error));
}

let csrfToken: string | null = null;
let findCsrfToken: (() => Promise<unknown>) | null = null;

/** Login, the authenticator step and `GET /api/me` hand out the token; it lives only in memory. */
export function setCsrfToken(token: string | null): void {
  csrfToken = token;
  findCsrfToken = null;
}

/**
 * While the app is open from what this device kept (D61), the server hasn't handed out a token yet: the first change
 * asks for one through `find`, which rejects if the server can't be reached.
 */
export function awaitCsrfToken(find: () => Promise<unknown>): void {
  findCsrfToken = find;
}

/**
 * Turns a non-2xx response into an ApiError. The body should be `{code, message, requestId}`, but a proxy can
 * answer with HTML, so anything else falls back to the status and the request ID header.
 */
export async function errorFromResponse(response: Response): Promise<ApiError> {
  const headerId = response.headers.get(REQUEST_ID_HEADER);
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Not JSON: keep the fallback below.
  }
  if (body && typeof body === 'object' && 'code' in body && typeof body.code === 'string') {
    const requestId =
      'requestId' in body && typeof body.requestId === 'string' ? body.requestId : headerId;
    const details =
      'details' in body && body.details && typeof body.details === 'object'
        ? (body.details as Record<string, string | number>)
        : {};
    return new ApiError(response.status, body.code, requestId, details);
  }
  return new ApiError(response.status, fallbackCode(response.status), headerId);
}

function fallbackCode(status: number): string {
  if (status === 401) return ErrorCode.Unauthorized;
  if (status === 404) return ErrorCode.NotFound;
  if (status === 413) return ErrorCode.PayloadTooLarge;
  if (status === 429) return ErrorCode.RateLimited;
  return ErrorCode.Internal;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * Calls the API and returns the parsed JSON body; throws ApiError on any failure. A Blob body (a voice note)
 * is sent as it is, with its own type; anything else as JSON.
 */
export async function api<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const response = await send(method, path, body, 'application/json');
  return (await response.json()) as T;
}

/** Fetches a file the API serves (a voice note) as a Blob; throws ApiError on any failure. */
export async function apiBlob(path: string): Promise<Blob> {
  const response = await send('GET', path, undefined, '*/*');
  return response.blob();
}

async function send(method: Method, path: string, body: unknown, accept: string) {
  if (method !== 'GET' && !csrfToken && findCsrfToken) {
    await findCsrfToken();
    // It found nobody signed in any more.
    if (!csrfToken) throw new ApiError(401, ErrorCode.Unauthorized, null);
  }
  // The device's zone on every call: the server dates entries and resets limits in the user's own day (D45).
  const headers: Record<string, string> = { accept, [TIME_ZONE_HEADER]: deviceTimeZone() };
  const raw = body instanceof Blob;
  if (body !== undefined) headers['content-type'] = raw ? body.type : 'application/json';
  if (method !== 'GET' && csrfToken) headers[CSRF_HEADER] = csrfToken;

  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers,
      credentials: 'same-origin',
      ...(body !== undefined ? { body: raw ? body : JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError(0, NETWORK_ERROR, null);
  }
  if (!response.ok) throw await errorFromResponse(response);
  return response;
}
