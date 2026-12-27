/**
 * An account holds two separate facts (D50): the highest role it has in any class, and whether it is a SYS_ADMIN.
 * The two add up: the permission rules look at both (`policy.ts`).
 */
import type { Role } from '@diary/shared';

export type HighestRole = Exclude<Role, 'SYS_ADMIN'>;

/**
 * The two as one role, SYS_ADMIN first: for apps installed before slice 49, which know only this, and for what
 * is the same for anyone holding the switch (the authenticator, how long a remembered device lasts). Never ask it
 * what someone may read.
 */
export function accountRole(user: {
  readonly isSysAdmin: boolean;
  readonly highestRole: HighestRole;
}): Role {
  return user.isSysAdmin ? 'SYS_ADMIN' : user.highestRole;
}
