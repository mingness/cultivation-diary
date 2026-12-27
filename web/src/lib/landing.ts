/** Where sign-in lands (spec §4.1): the class role's home, for a SYS_ADMIN too (D50). */
import type { HighestRole } from '@diary/shared';

const HOME: Record<HighestRole, string> = {
  NORMAL_USER: '/diary',
  TA: '/class',
  COURSE_LEADER: '/class',
};

/** The home page for this role. */
export function landingPath(role: HighestRole): string {
  return HOME[role];
}
