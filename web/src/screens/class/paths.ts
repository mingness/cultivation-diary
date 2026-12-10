/** Addresses in Class that other screens link to. */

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

/** A new entry started from Class (D42, D43): a Class entry. */
export const entryFromClassPath = classWritePath('new');

/** A new announcement with "This is homework" already ticked (D42). */
export const homeworkEditPath = '/class/announcements/new/edit?kind=homework';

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
