/** Addresses in Class that other screens link to. */

/** A homework prompt with its shared responses (D41). */
export function homeworkPath(id: string): string {
  return `/class/homework/${id}`;
}

/** A new response to a homework prompt (D41). */
export function respondPath(homeworkId: string): string {
  return `/diary/new/edit?homework=${homeworkId}`;
}

/** A new entry started from Class (D42): back returns to Class when the editor was opened directly. */
export const entryFromClassPath = '/diary/new/edit?from=class';

/** A new announcement with "This is homework" already ticked (D42). */
export const homeworkEditPath = '/class/announcements/new/edit?kind=homework';
