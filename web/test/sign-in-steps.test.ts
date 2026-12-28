/** What a device remembers while someone reads their email, and what the first screen still asks for (D51). */
import { describe, expect, it } from 'vitest';
import { missingStep } from '../src/lib/details.js';
import { parsePendingCode } from '../src/lib/signIn.js';

const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

describe('parsePendingCode', () => {
  const stored = (sentAt: number) => JSON.stringify({ id: 'x', email: 'a@example.com', sentAt });

  it('keeps a code that was asked for until it stops working', () => {
    expect(parsePendingCode(stored(NOW - 10 * MINUTE + 1), NOW)).toEqual({
      id: 'x',
      email: 'a@example.com',
      sentAt: NOW - 10 * MINUTE + 1,
    });
    expect(parsePendingCode(stored(NOW - 10 * MINUTE), NOW)).toBeNull();
  });

  it.each([null, '', 'not json', 'null', '{"id":"x"}', stored(NOW + MINUTE)])(
    'ignores %s',
    (value) => {
      expect(parsePendingCode(value, NOW)).toBeNull();
    },
  );
});

describe('missingStep', () => {
  const session = (
    me: { email?: string | null; emailConfirmed?: boolean; pendingEmail?: string | null } = {},
    profile: { name?: string; city?: string; phone?: string; contact?: 'email' | 'phone' } = {},
    emailCodes = true,
  ) => ({
    me: {
      email: 'a@example.com',
      emailConfirmed: true,
      pendingEmail: null,
      ...me,
      profile: { name: 'Lin', city: 'Sydney', phone: '', contact: 'email' as const, ...profile },
    },
    features: { emailCodes },
  });
  const byPhone = { phone: '+61 412 345 678', contact: 'phone' as const };

  it.each([
    ['nothing missing', session(), null],
    ['no name', session({}, { name: '' }), 'details'],
    ['no city', session({}, { city: '' }), 'details'],
    ['no way to reach them', session({ email: null }), 'details'],
    ['a phone number instead of an email', session({ email: null }, byPhone), null],
    ['an unconfirmed email', session({ emailConfirmed: false }), 'confirm'],
    ['a change not yet confirmed', session({ pendingEmail: 'b@example.com' }), 'confirm'],
    [
      'an unconfirmed email of someone who prefers the phone',
      session({ emailConfirmed: false }, byPhone),
      null,
    ],
    ['a server that can’t send email', session({ emailConfirmed: false }, {}, false), null],
  ] as const)('%s', (_what, given, expected) => {
    expect(missingStep(given, 0, NOW)).toBe(expected);
  });

  it('lets confirming wait a week, but not missing details', () => {
    const unconfirmed = session({ emailConfirmed: false });
    expect(missingStep(unconfirmed, NOW - 7 * DAY + 1, NOW)).toBeNull();
    expect(missingStep(unconfirmed, NOW - 7 * DAY, NOW)).toBe('confirm');
    expect(missingStep(session({}, { city: '' }), NOW, NOW)).toBe('details');
  });
});
