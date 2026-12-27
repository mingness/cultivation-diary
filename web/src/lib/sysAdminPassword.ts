/** Words for why a password won't do for a SYS_ADMIN (spec §4.3); the rules themselves are in `shared/`. */
import { sysAdminPasswordProblem, type PasswordOwner, type PasswordProblem } from '@diary/shared';
import type { MessageKey } from '../i18n/index.js';

const PROBLEM: Record<PasswordProblem, MessageKey> = {
  short: 'password.problem.short',
  simple: 'password.problem.simple',
  common: 'password.problem.common',
  personal: 'password.problem.personal',
};

export function sysAdminPasswordKey(password: string, owner: PasswordOwner): MessageKey | null {
  const problem = sysAdminPasswordProblem(password, owner);
  return problem && PROBLEM[problem];
}
