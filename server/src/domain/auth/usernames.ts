/**
 * Usernames for new accounts (D52). Random, never made from a name or an email: a username can't change, and
 * it must not give away either.
 */
import { randomInt } from 'node:crypto';

/** Lower case without look-alikes (0/o, 1/l/i): until sign-in codes arrive (slice 50) people still type it. */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** e.g. `m-7k3qx9`. The caller handles the rare one that is already taken. */
export function generateUsername(): string {
  let out = 'm-';
  for (let i = 0; i < 6; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}
