/**
 * The way from an invite link (D55) to sign-in and back. The link's code stays after `#` in the address, or in the
 * router's own state, so no server log ever holds it.
 */
export const joinPath = (invite: string): string => `/join#${invite}`;

/** Router state for `/login`, opened from the join page by someone who signs in with a password. */
export const signInToJoin = (invite: string) => ({ invite });

/** The invite someone was following when they went to sign in, if any. */
export function inviteToReturnTo(state: unknown): string | null {
  if (typeof state !== 'object' || state === null || !('invite' in state)) return null;
  return typeof state.invite === 'string' ? state.invite : null;
}
