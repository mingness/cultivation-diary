/**
 * The SYS_ADMIN search for people (spec §6.5): `?` matches exactly one character and `*` any run of characters.
 * Without wildcards the text matches anywhere, which is what people expect from a search box. It runs here and
 * not in SQL because names are encrypted.
 */

/** Case and accents don't matter: "nguyen" finds Nguyễn, and "do" finds Đỗ. */
function fold(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFC');
}

/**
 * Whether the whole value matches the pattern. Written out rather than turned into a regular expression, which
 * a pattern of many `*` could make very slow.
 */
function globMatches(pattern: readonly string[], value: readonly string[]): boolean {
  let p = 0;
  let v = 0;
  let star = -1;
  let resume = 0;
  while (v < value.length) {
    if (pattern[p] === '*') {
      star = p++;
      resume = v;
    } else if (p < pattern.length && (pattern[p] === '?' || pattern[p] === value[v])) {
      p++;
      v++;
    } else if (star >= 0) {
      // Let the last `*` take one more character and try again from there.
      p = star + 1;
      v = ++resume;
    } else {
      return false;
    }
  }
  while (pattern[p] === '*') p++;
  return p === pattern.length;
}

/** A test for what the admin typed, to run against each of a person's name, username and email. */
export function searchMatcher(typed: string): (value: string) => boolean {
  const folded = fold(typed.trim());
  const pattern = [...(/[*?]/.test(folded) ? folded : `*${folded}*`)];
  return (value) => globMatches(pattern, [...fold(value)]);
}
