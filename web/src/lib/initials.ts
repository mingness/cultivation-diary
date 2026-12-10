/** Characters of scripts whose names are written without spaces, family name first (陳明德). */
const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/**
 * Initials for an avatar with no photo: the first character of a name written in Chinese, Japanese or Korean
 * characters (陳明德 → 陳), otherwise the first letters of the first and last words (Nguyễn Văn An → NA,
 * student.new → S). Empty for a blank name.
 */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = [...(words[0] ?? '')][0];
  if (!first) return '';
  if (WIDE.test(first)) return first;
  const last = words.length > 1 ? ([...(words.at(-1) ?? '')][0] ?? '') : '';
  return (first + last).toLocaleUpperCase();
}
