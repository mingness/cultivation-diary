/** The notice that an admin made a sign-in code for my account (spec §4.3). */
import { expect, it } from 'vitest';
import type { MyIssuedCode } from '@diary/shared';
import { codeToNotice } from '../src/lib/issuedCodes.js';

const code = (createdAt: string, usedAt: string | null = null): MyIssuedCode => ({
  id: '00000000-0000-4000-8000-00000000000a',
  by: 'Lin',
  createdAt,
  usedAt,
  device: null,
});
const MADE = '2026-12-01T01:00:00.000Z';
const USED = '2026-12-02T01:00:00.000Z';

it('tells of a code made, and again when it is used after that was read', () => {
  expect(codeToNotice([], '')).toBeNull();
  expect(codeToNotice([code(MADE)], '')?.createdAt).toBe(MADE);
  expect(codeToNotice([code(MADE)], MADE)).toBeNull();
  expect(codeToNotice([code(MADE, USED)], MADE)?.usedAt).toBe(USED);
  expect(codeToNotice([code(MADE, USED)], USED)).toBeNull();
});
