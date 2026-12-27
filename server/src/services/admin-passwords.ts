/** The rules for a SYS_ADMIN's password (spec §4.3, D51), applied wherever one is set. */
import { ErrorCode, sysAdminPasswordProblem, type PasswordOwner } from '@diary/shared';
import type { AppContext } from '../context.js';
import { HttpError } from '../http-errors.js';
import { openProfile } from './profiles.js';
import type { UserRow } from './users.js';

/** What the password must not contain. */
export function passwordOwner(ctx: AppContext, user: UserRow): PasswordOwner {
  const { name } = openProfile(ctx.config.profileKeyring, user.id, user);
  return { name, username: user.username, email: user.email };
}

/** 400 weak_password unless the password will do for a SYS_ADMIN. */
export function requireStrongPassword(password: string, owner: PasswordOwner): void {
  const problem = sysAdminPasswordProblem(password, owner);
  if (problem) {
    throw new HttpError(400, ErrorCode.WeakPassword, `Too weak for a SYS_ADMIN: ${problem}`);
  }
}
