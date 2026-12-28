/** The code in an invite link (D55): made from the invite's ID, readable only with the server's secret. */
import { randomBytes, randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import {
  inviteCode,
  isJoinProof,
  joinProof,
  readInviteCode,
} from '../../src/domain/auth/invites.js';

const secret = randomBytes(32);

it('reads back its own codes, and no altered, foreign or malformed one', () => {
  const id = randomUUID();
  const code = inviteCode(secret, id);
  expect(readInviteCode(secret, code)).toBe(id);
  expect(readInviteCode(randomBytes(32), code)).toBeNull();
  // Another invite's ID with this one's signature.
  const other = inviteCode(secret, randomUUID());
  expect(readInviteCode(secret, other.slice(0, 20) + code.slice(20))).toBeNull();
  for (const bad of ['', 'x', code.slice(0, -4), `${code}AAAA`, id]) {
    expect(readInviteCode(secret, bad)).toBeNull();
  }
});

it('takes a proof only for the code it was given for, and never an invite code', () => {
  const id = randomUUID();
  expect(isJoinProof(secret, id, joinProof(secret, id))).toBe(true);
  expect(isJoinProof(secret, randomUUID(), joinProof(secret, id))).toBe(false);
  expect(isJoinProof(secret, id, inviteCode(secret, id).slice(-22))).toBe(false);
  expect(isJoinProof(secret, id, '')).toBe(false);
});
