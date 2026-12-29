/**
 * Who is signed in. Every screen reads this through `useSession()`; any API call that answers
 * `unauthorized` resets it to anonymous (see `query.ts`), which brings back the sign-in screen.
 *
 * On a remembered device the app opens as whoever was signed in when it last reached the server (D61, `kept.ts`),
 * and asks the server meanwhile. That only opens the app: every request is still the server's to refuse.
 */
import { useEffect } from 'react';
import { onlineManager, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { ErrorCode, type LoginResponse, type MeResponse, type MyClass } from '@diary/shared';
import { readPref, writePref } from '../lib/storage.js';
import { ApiError, api, awaitCsrfToken, setCsrfToken } from './client.js';
import { keptSession } from './kept.js';

export type Me = MeResponse['user'];

export type Session =
  | { status: 'anonymous' }
  /** Password accepted; the authenticator code is next (only reachable straight from the login form). */
  | { status: 'totp' }
  /** A SYS_ADMIN without an authenticator: setting one up is the only thing they can do. */
  | { status: 'enrol'; me: Me; features: MeResponse['features']; classes: readonly MyClass[] }
  | {
      status: 'ready';
      me: Me;
      features: MeResponse['features'];
      classes: readonly MyClass[];
      hasLeaders: boolean;
      reminders: MeResponse['reminders'];
      /** Signed in with "Remember this device", so my diary may be kept on it. */
      remembered: boolean;
      /** As this device remembers it; the server hasn't answered yet. */
      fromDevice?: true;
    };

export const SESSION_KEY = ['session'] as const;
export const ANONYMOUS: Session = { status: 'anonymous' };

/** TOTP is required for SYS_ADMINs (D12); until it's set up the server only allows the setup routes. */
export function sessionFromMe(response: MeResponse): Session {
  setCsrfToken(response.csrfToken);
  const { user: me, features, classes, hasLeaders, reminders, remembered } = response;
  return me.isSysAdmin && !me.totpEnabled
    ? { status: 'enrol', me, features, classes }
    : { status: 'ready', me, features, classes, hasLeaders, reminders, remembered };
}

/** Set from pressing Sign out until the server has done it, as without a connection that has to wait (D61). */
const SIGNING_OUT = 'signingOut';
const signingOut = () => readPref(SIGNING_OUT) === 'true';
export const setSigningOut = (on: boolean): void => writePref(SIGNING_OUT, on ? 'true' : '');

/** Ends the session on the server once it was signed out of here; without a connection that stays to be done. */
export async function finishSignOut(): Promise<void> {
  if (!signingOut()) return;
  try {
    const { csrfToken } = await api<MeResponse>('GET', '/api/me');
    // Someone signed in meanwhile, which ended the old session.
    if (!signingOut()) return;
    setCsrfToken(csrfToken);
    await api('POST', '/api/auth/logout');
  } catch (err) {
    // Not reached: tried again when the connection returns or the app next opens.
    if (!(err instanceof ApiError && err.signedOut)) return;
  }
  if (!signingOut()) return;
  setSigningOut(false);
  setCsrfToken(null);
}

export async function fetchSession(): Promise<Session> {
  if (signingOut()) {
    await finishSignOut();
    return ANONYMOUS;
  }
  try {
    const session = sessionFromMe(await api<MeResponse>('GET', '/api/me'));
    // Proof of a connection, for a device that wrongly says it has none.
    onlineManager.setOnline(true);
    return session;
  } catch (err) {
    // A session left waiting for its authenticator code (e.g. after a reload) has no CSRF token in memory, so
    // it can't finish; signing in again replaces it.
    if (err instanceof ApiError && (err.signedOut || err.code === ErrorCode.TotpRequired)) {
      setCsrfToken(null);
      return ANONYMOUS;
    }
    throw err;
  }
}

const RETRY_MS = 30_000;

const isFromDevice = (session: Session | undefined) =>
  session?.status === 'ready' && session.fromDevice === true;

/** Drops everything the previous user could see. */
export function forgetQueries(client: QueryClient): void {
  client.removeQueries({ predicate: (q) => q.queryKey[0] !== SESSION_KEY[0] });
}

/** Puts the server's answer in place of what was known; someone else's sign-in takes nothing over. */
function applySession(client: QueryClient, session: Session): void {
  const before = client.getQueryData<Session>(SESSION_KEY);
  const idOf = (s: Session | undefined) => (s && 'me' in s ? s.me.id : null);
  client.setQueryData<Session>(SESSION_KEY, session);
  if (idOf(before) !== idOf(session)) forgetQueries(client);
}

/** Asks the server who is signed in until it answers, while the app is open from what the device kept. */
function catchUp(client: QueryClient): void {
  let timer: number | undefined;
  let asking: Promise<void> | null = null;
  const waiting = () => isFromDevice(client.getQueryData<Session>(SESSION_KEY));

  const ask = () =>
    (asking ??= fetchSession()
      .then((session) => {
        if (waiting()) applySession(client, session);
      })
      .finally(() => {
        asking = null;
      }));
  const attempt = () => {
    window.clearTimeout(timer);
    if (!waiting()) return window.removeEventListener('online', attempt);
    void ask().then(
      () => window.removeEventListener('online', attempt),
      () => {
        timer = window.setTimeout(attempt, RETRY_MS);
      },
    );
  };
  awaitCsrfToken(ask);
  window.addEventListener('online', attempt);
  attempt();
}

let opened = false;

/** The first answer of a visit may come from the device; every later one is the server's. */
async function openSession(client: QueryClient): Promise<Session> {
  if (!opened) {
    opened = true;
    const kept = signingOut() ? null : await keptSession();
    if (kept) {
      // Once it is in place.
      window.setTimeout(() => catchUp(client));
      return kept;
    }
  }
  return fetchSession();
}

export function useSession() {
  const client = useQueryClient();
  return useQuery({
    queryKey: SESSION_KEY,
    queryFn: () => openSession(client),
    staleTime: Infinity,
    // Asked even without a connection, as the device may know.
    networkMode: 'offlineFirst',
  });
}

/** The signed-in user, for screens that are only shown when the session is ready. */
export function useMe(): Me {
  const { data } = useSession();
  if (data?.status !== 'ready') throw new Error('useMe() outside a signed-in screen');
  return data.me;
}

/** What the server has switched on, for screens that are only shown when the session is ready. */
export function useFeatures(): MeResponse['features'] {
  const { data } = useSession();
  if (data?.status !== 'ready') throw new Error('useFeatures() outside a signed-in screen');
  return data.features;
}

/** What a SYS_ADMIN is asked to do, for screens that are only shown when the session is ready. */
export function useReminders(): MeResponse['reminders'] {
  const { data } = useSession();
  if (data?.status !== 'ready') throw new Error('useReminders() outside a signed-in screen');
  return data.reminders;
}

/** My classes in the order Community shows them, Everyone last (D53). */
export function useClasses(): readonly MyClass[] {
  const { data } = useSession();
  if (data?.status !== 'ready') throw new Error('useClasses() outside a signed-in screen');
  return data.classes;
}

/**
 * Asks again who is signed in when a screen opens, quietly: someone added to a class sees its tab, and
 * someone left without a leader isn't offered "my leaders", without reloading the app. A failure (offline) keeps what is known.
 */
export function useFreshSession(): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    void fetchSession().then(
      (session) => applySession(queryClient, session),
      () => undefined,
    );
  }, [queryClient]);
}

/** Where a login response leaves the session; `ok` and enrolment need the full profile from `/api/me`. */
export function afterLogin(response: LoginResponse): 'totp' | 'fetch' {
  // Signing in ended whatever session this browser had.
  setSigningOut(false);
  setCsrfToken(response.csrfToken);
  return response.status === 'totp_required' ? 'totp' : 'fetch';
}
