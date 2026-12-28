/**
 * The notice that an admin made a sign-in code for my account (spec §4.3). It comes back when the code is used, so that
 * someone who saw it made still hears of a use that wasn't theirs.
 */
import type { MyIssuedCode } from '@diary/shared';
import { readPref, writePref } from './storage.js';

/** When it was used, or else made. */
export const lastEvent = (code: MyIssuedCode): string => code.usedAt ?? code.createdAt;

/** The code to tell of: the one made or used last, unless that was already read (`seen`, an ISO time or ''). */
export function codeToNotice(codes: readonly MyIssuedCode[], seen: string): MyIssuedCode | null {
  const [latest] = [...codes].sort((a, b) => lastEvent(b).localeCompare(lastEvent(a)));
  return latest && lastEvent(latest) > seen ? latest : null;
}

export const issuedCodeSeen = (): string => readPref('issuedCodeSeen') ?? '';
export const setIssuedCodeSeen = (at: string): void => writePref('issuedCodeSeen', at);
