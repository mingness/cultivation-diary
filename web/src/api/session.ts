/**
 * Who is signed in. Every screen reads this through `useSession()`; any API call that answers
 * `unauthorized` resets it to anonymous (see `query.ts`), which brings back the sign-in screen.
 */
import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ErrorCode, type LoginResponse, type MeResponse, type MyClass } from '@diary/shared';
import { ApiError, api, setCsrfToken } from './client.js';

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
    };

export const SESSION_KEY = ['session'] as const;
export const ANONYMOUS: Session = { status: 'anonymous' };

/** TOTP is required for SYS_ADMINs (D12); until it's set up the server only allows the setup routes. */
export function sessionFromMe(response: MeResponse): Session {
  setCsrfToken(response.csrfToken);
  const { user: me, features, classes, hasLeaders, reminders } = response;
  return me.isSysAdmin && !me.totpEnabled
    ? { status: 'enrol', me, features, classes }
    : { status: 'ready', me, features, classes, hasLeaders, reminders };
}

export async function fetchSession(): Promise<Session> {
  try {
    return sessionFromMe(await api<MeResponse>('GET', '/api/me'));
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

export function useSession() {
  return useQuery({ queryKey: SESSION_KEY, queryFn: fetchSession, staleTime: Infinity });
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
      (session) => queryClient.setQueryData(SESSION_KEY, session),
      () => undefined,
    );
  }, [queryClient]);
}

/** Where a login response leaves the session; `ok` and enrolment need the full profile from `/api/me`. */
export function afterLogin(response: LoginResponse): 'totp' | 'fetch' {
  setCsrfToken(response.csrfToken);
  return response.status === 'totp_required' ? 'totp' : 'fetch';
}
