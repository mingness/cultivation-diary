/** Addresses in Community (`/class`) that other screens link to. */

/** One tab of Community: a class, or Everyone (D53). */
export function classPath(classId: string): string {
  return `/class?class=${classId}`;
}

/** Who is in a class, and its invite link (D55); for its admins. */
export function membersPath(classId: string): string {
  return `/class/${classId}/members`;
}

/** My archived classes (D53). */
export const archivePath = '/class/archive';

/** A homework prompt with its shared responses (D41). */
export function homeworkPath(id: string): string {
  return `/class/homework/${id}`;
}

/**
 * The editor inside Class: writing started there stays there (the Class tab, Back to Class or the prompt),
 * whether it's an entry for the class or a homework response. `new` for one not saved yet.
 */
export function classWritePath(id: string): string {
  return `/class/write/${id}`;
}

/** A new response to a homework prompt (D41), written in Class with the prompt above the editor. */
export function respondPath(homeworkId: string): string {
  return `${classWritePath('new')}?homework=${homeworkId}`;
}

/** A new entry started from a class (D42, D43): a Class entry there. */
export function newClassEntryPath(classId: string): string {
  return `${classWritePath('new')}?class=${classId}`;
}

/** The announcement editor's address (`new` for a new one). */
export function announcementEditPath(id: string): string {
  return `/class/announcements/${id}/edit`;
}

/** A new announcement for a class, or one with "This is homework" already ticked (D42). */
export function newAnnouncementPath(classId: string, kind?: 'homework'): string {
  return `${announcementEditPath('new')}?class=${classId}${kind ? `&kind=${kind}` : ''}`;
}

/** Where an own entry is edited from the screen at `pathname`: in Class when opened from Class. */
export function editEntryPath(id: string, pathname: string): string {
  return pathname.startsWith('/class') ? classWritePath(id) : `/diary/${id}/edit`;
}

/**
 * Router state for the editor opened from a homework's page: saving goes back to that page (Back, not a second
 * copy of it on the history).
 */
export const FROM_PROMPT = { fromPrompt: true } as const;

/** Whether the editor was opened from its homework's page (see `FROM_PROMPT`). */
export function openedFromPrompt(state: unknown): boolean {
  return typeof state === 'object' && state !== null && 'fromPrompt' in state;
}
