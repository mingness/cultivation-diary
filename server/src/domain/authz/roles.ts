/**
 * An account stores two separate facts (D50): the highest role it has in any class, and whether it is a
 * SYS_ADMIN. Until slice 49 lets someone be both, a SYS_ADMIN is only that: the rest of the server and the
 * installed apps see the one role worked out here, exactly as before the two were stored apart.
 */
import type { Role } from '@diary/shared';

export type HighestRole = Exclude<Role, 'SYS_ADMIN'>;

export function accountRole(user: {
  readonly isSysAdmin: boolean;
  readonly highestRole: HighestRole;
}): Role {
  return user.isSysAdmin ? 'SYS_ADMIN' : user.highestRole;
}
