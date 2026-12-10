/**
 * How a person's name is shown everywhere (lists, comments, the account page). There is one Name field, written
 * as the person wants their class to see it: the app never orders a family and a given name itself, since the
 * order differs by language (陳明德, Nguyễn Văn An, Claudine Chen).
 */

/** The person's Name, or their username when they haven't given one. */
export function shownName(profile: { readonly name: string }, username: string): string {
  return profile.name.trim() || username;
}
