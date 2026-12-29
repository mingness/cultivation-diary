import { useMutation, useQueryClient } from '@tanstack/react-query';
import { setCsrfToken } from '../../api/client.js';
import {
  ANONYMOUS,
  SESSION_KEY,
  finishSignOut,
  forgetQueries,
  setSigningOut,
  type Session,
} from '../../api/session.js';
import { dropCopiesOf } from '../../lib/deviceCopy.js';

/**
 * Signs this device out and forgets everything the user could see. Without a connection the server is told once
 * there is one; until then the app shows the sign-in page.
 */
export function useLogout() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async () => {
      // Before anything else: the session may be gone from the app by the time the server answers.
      const session = queryClient.getQueryData<Session>(SESSION_KEY);
      setSigningOut(true);
      await finishSignOut();
      if (session && 'me' in session) await dropCopiesOf(session.me.id);
    },
    // Even if the server can't be reached, the user asked to leave: drop the local state regardless.
    onSettled: () => {
      setCsrfToken(null);
      // Session first, so signed-in screens unmount before the data they read disappears.
      queryClient.setQueryData(SESSION_KEY, ANONYMOUS);
      forgetQueries(queryClient);
    },
  });
  return { run: () => mutation.mutate(), isPending: mutation.isPending };
}
