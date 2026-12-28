import { useQueryClient } from '@tanstack/react-query';
import type { LoginResponse } from '@diary/shared';
import { afterLogin, SESSION_KEY } from '../../api/session.js';
import { setConfirmLater } from '../../lib/details.js';

/** Where a right password or code leads: the authenticator, or into the app. */
export function useSignedIn() {
  const queryClient = useQueryClient();
  return async (response: LoginResponse) => {
    // They are asked again to confirm their email, if they once put it off.
    setConfirmLater(null);
    if (afterLogin(response) === 'totp') {
      queryClient.setQueryData(SESSION_KEY, { status: 'totp' });
    } else {
      await queryClient.invalidateQueries({ queryKey: SESSION_KEY });
    }
  };
}
