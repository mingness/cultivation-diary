/**
 * The TanStack Query client (FRONTEND.md §10.1): limited retries for flaky phone connections, never for
 * answers that won't change on retry, and a signed-out answer anywhere returns the app to sign-in. Without a
 * connection a read waits for one, while a change fails at once: only a diary entry's save is queued (D60).
 */
import { MutationCache, QueryCache, QueryClient, onlineManager } from '@tanstack/react-query';
import { ApiError } from '../api/client.js';
import { keepOnDevice } from '../api/kept.js';
import { ANONYMOUS, SESSION_KEY, finishSignOut, forgetQueries } from '../api/session.js';

const MAX_RETRIES = 2;

/** Retry only what might succeed next time: network failures and server errors, not 4xx answers. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= MAX_RETRIES) return false;
  return !(error instanceof ApiError) || error.status === 0 || error.status >= 500;
}

export function createQueryClient(): QueryClient {
  // It assumes a connection until told otherwise, and an installed app can open without one.
  onlineManager.setOnline(navigator.onLine);
  window.addEventListener('online', () => void finishSignOut());
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: (error) => onSignedOut(error) }),
    mutationCache: new MutationCache({ onError: (error) => onSignedOut(error) }),
    defaultOptions: {
      queries: { retry: shouldRetry, staleTime: 30_000 },
      mutations: { retry: false, networkMode: 'always' },
    },
  });

  function onSignedOut(error: unknown): void {
    if (!(error instanceof ApiError) || !error.signedOut) return;
    // Drop everything the previous user could see, then show sign-in.
    forgetQueries(client);
    client.setQueryData(SESSION_KEY, ANONYMOUS);
  }

  keepOnDevice(client);

  return client;
}
