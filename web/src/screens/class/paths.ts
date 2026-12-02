/** Addresses in Class that other screens link to. */

/** A homework prompt with its shared responses (D41). */
export function homeworkPath(id: string): string {
  return `/class/homework/${id}`;
}

/** A new response to a homework prompt (D41). */
export function respondPath(homeworkId: string): string {
  return `/diary/new/edit?homework=${homeworkId}`;
}
