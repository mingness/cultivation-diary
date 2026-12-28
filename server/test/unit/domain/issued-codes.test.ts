/** Codes an admin passes on by hand (spec §4.3): what is accepted as one, and who a class admin may make one for. */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  classAdminMayIssue,
  newIssuedCode,
  readIssuedCode,
} from '../../../src/domain/auth/issued-codes.js';

describe('readIssuedCode', () => {
  it('reads a code however it is typed', () => {
    const code = newIssuedCode();
    expect(code).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
    for (const typed of [code, code.toLowerCase(), code.replace('-', ''), ` ${code} `]) {
      expect(readIssuedCode(typed)).toBe(code);
    }
  });

  it.each(['', '7K3QX-9MBT', '7K3QX-9MBTAA', '7K3QX-9MBT0', 'correct horse battery'])(
    'refuses %j',
    (typed) => expect(readIssuedCode(typed)).toBeNull(),
  );
});

describe('classAdminMayIssue', () => {
  const user = {
    highestRole: 'NORMAL_USER' as const,
    isSysAdmin: false,
    resetPending: false,
    emailVerifiedAt: null,
  };
  const member = { role: 'student' as const, addedBy: null };

  it('allows a student no emailed code can reach', () => {
    expect(classAdminMayIssue(user, member)).toBe(true);
  });

  it.each([
    ['a TA of the class', user, { ...member, role: 'ta' as const }],
    ['a leader of another class', { ...user, highestRole: 'COURSE_LEADER' as const }, member],
    ['a SYS_ADMIN', { ...user, isSysAdmin: true }, member],
    ['a locked account', { ...user, resetPending: true }, member],
    ['someone with a confirmed email', { ...user, emailVerifiedAt: new Date() }, member],
    ['someone a class admin added by username', user, { ...member, addedBy: randomUUID() }],
  ])('refuses %s', (_who, u, m) => {
    expect(classAdminMayIssue(u, m)).toBe(false);
  });
});
