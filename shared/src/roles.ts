import { z } from 'zod';

/**
 * The highest role an account has in any class (docs/project_prompt.md §2; TA added by D41), or SYS_ADMIN. That one is a
 * switch beside the class roles since D50 (`isSysAdmin`), so it is a role only where both are shown as one.
 */
export const Role = z.enum(['NORMAL_USER', 'TA', 'COURSE_LEADER', 'SYS_ADMIN']);
export type Role = z.infer<typeof Role>;

export const HighestRole = Role.exclude(['SYS_ADMIN']);
export type HighestRole = z.infer<typeof HighestRole>;

/**
 * Class admins run the class (docs/ARCHITECTURE.md §8.16): leaders and TAs. A TA does everything a leader
 * does except read entries sent to leaders and not shared; that difference lives in the server's
 * `documentView`, not here.
 */
export function isClassAdmin(role: Role): boolean {
  return role === 'COURSE_LEADER' || role === 'TA';
}

/**
 * Who can read a diary entry besides its owner and the course leaders (§5.3). The author decides; a leader
 * may only take an entry back to private. `course` reaches the author's own class; `everyone` reaches every
 * signed-in user. There is only one class for now, so the two reach the same people, and only `course` can
 * be chosen (ShareScope); `everyone` is in the type so offering it later needs no migration.
 */
export const Access = z.enum(['private', 'course', 'everyone']);
export type Access = z.infer<typeof Access>;

/** The sharing levels an author can choose today. Add `everyone` here once there are several classes. */
export const ShareScope = z.enum(['course']);
export type ShareScope = z.infer<typeof ShareScope>;
