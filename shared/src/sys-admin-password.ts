/**
 * What a SYS_ADMIN's password must be (spec §4.3, D51). Pure, so the server refuses and the web app explains with
 * the same rules; nothing is sent anywhere to be checked.
 */
export const SYS_ADMIN_PASSWORD_MIN = 14;

export type PasswordProblem = 'short' | 'simple' | 'common' | 'personal';

/** What the password must not contain: facts about its owner that others know. */
export interface PasswordOwner {
  readonly name?: string;
  readonly username?: string;
  readonly email?: string | null;
}

/**
 * Words found in the most used passwords, longest first so "password" goes before "pass". At 14 characters a
 * common password is such words joined, repeated or padded with digits ("password123456"), so what counts is how
 * much is left without them.
 */
const COMMON_WORDS = [
  'correcthorsebatterystaple',
  'administrator',
  'cultivation',
  'qwertyuiop',
  'iloveyou',
  'football',
  'baseball',
  'princess',
  'sunshine',
  'superman',
  'trustno1',
  'password',
  'passwort',
  'asdfghjkl',
  'starwars',
  'welcome',
  'charlie',
  'michael',
  'letmein',
  'sysadmin',
  'dragon',
  'monkey',
  'shadow',
  'master',
  'zxcvbnm',
  'qwerty',
  'azerty',
  'diary',
  'admin',
  'login',
  'hello',
  'woaini',
  'love',
  'pass',
  'user',
  'test',
].sort((a, b) => b.length - a.length);

/** The least that must be left once common words, digits and punctuation are taken out. */
const MIN_UNCOMMON = 6;
const MIN_DISTINCT = 6;
const KEYBOARD_ROWS = ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

const LOOKALIKE: Readonly<Record<string, string>> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
  '!': 'i',
};

/** Whether `b` follows `a` in the alphabet, in counting, on a keyboard row, or repeats it. */
function follows(a: string, b: string): boolean {
  if (Math.abs((a.codePointAt(0) ?? 0) - (b.codePointAt(0) ?? 0)) <= 1) return true;
  return KEYBOARD_ROWS.some((row) => {
    const i = row.indexOf(a);
    const j = row.indexOf(b);
    return i >= 0 && j >= 0 && Math.abs(i - j) === 1;
  });
}

function isSimple(chars: readonly string[]): boolean {
  if (new Set(chars).size < MIN_DISTINCT) return true;
  const steps = chars.slice(1).filter((c, i) => follows(chars[i] ?? '', c)).length;
  return steps > (chars.length - 1) / 2;
}

function withoutCommonWords(text: string): string {
  // A space in place of each word, so the parts around it can't join into another.
  return COMMON_WORDS.reduce((rest, word) => rest.replaceAll(word, ' '), text);
}

function isCommon(password: string): boolean {
  const plain = password.replace(/[^\p{L}\p{N}@$!]/gu, '');
  const swapped = [...plain].map((c) => LOOKALIKE[c] ?? c).join('');
  return [plain, swapped].some((text) => {
    const rest = withoutCommonWords(text);
    return rest !== text && rest.replace(/[^\p{L}]/gu, '').length < MIN_UNCOMMON;
  });
}

function isPersonal(password: string, owner: PasswordOwner): boolean {
  const name = (owner.name ?? '').toLowerCase();
  const email = (owner.email ?? '').toLowerCase();
  // Latin words shorter than four letters are too common to mean the person; a Chinese name is two or more.
  const long = (word: string) => word.length >= (/^\p{Script=Han}+$/u.test(word) ? 2 : 4);
  return [
    ...name.split(/\s+/),
    name.replace(/\s+/g, ''),
    (owner.username ?? '').toLowerCase(),
    email.split('@')[0] ?? '',
  ]
    .filter(long)
    .some((word) => password.replace(/\s+/g, '').includes(word));
}

/** Why the password won't do for a SYS_ADMIN, or null if it will. */
export function sysAdminPasswordProblem(
  password: string,
  owner: PasswordOwner = {},
): PasswordProblem | null {
  const lower = password.toLowerCase();
  const chars = [...lower];
  if (chars.length < SYS_ADMIN_PASSWORD_MIN) return 'short';
  if (isPersonal(lower, owner)) return 'personal';
  if (isCommon(lower)) return 'common';
  return isSimple(chars) ? 'simple' : null;
}
