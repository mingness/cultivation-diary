/**
 * Codes an admin passes on by hand (spec §4.3), over WeChat or read out. They live for days and are typed with only a
 * username, so they are far longer than an emailed one: about 800 million million possibilities.
 */
import { randomInt } from 'node:crypto';
import type { ClassRole } from '@diary/shared';
import type { HighestRole } from '../authz/roles.js';

/** Without look-alikes (0/O, 1/I/L). */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const HALF = 5;

/** e.g. `7K3QX-9MBTA`; the hyphen only helps the eye. */
export function newIssuedCode(): string {
  const half = () =>
    Array.from({ length: HALF }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return `${half()}-${half()}`;
}

/** What was typed, as issued: any case, with or without hyphens and spaces. Null when it can't be such a code. */
export function readIssuedCode(typed: string): string | null {
  const bare = typed.toUpperCase().replace(/[\s-]/g, '');
  if (bare.length !== 2 * HALF || [...bare].some((c) => !ALPHABET.includes(c))) return null;
  return `${bare.slice(0, HALF)}-${bare.slice(HALF)}`;
}

/**
 * Whether a class's admins may make a code for this member: a student there and nowhere more than a student, whom no
 * emailed code can reach, and whom no class admin put in the class by username. Otherwise an admin could add
 * anyone's account to their class and sign in as them.
 */
export function classAdminMayIssue(
  user: {
    readonly highestRole: HighestRole;
    readonly isSysAdmin: boolean;
    readonly resetPending: boolean;
    readonly emailVerifiedAt: Date | null;
  },
  member: { readonly role: ClassRole; readonly addedBy: string | null },
): boolean {
  return (
    member.role === 'student' &&
    member.addedBy === null &&
    user.highestRole === 'NORMAL_USER' &&
    !user.isSysAdmin &&
    !user.resetPending &&
    user.emailVerifiedAt === null
  );
}
