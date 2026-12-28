/**
 * What a device remembers between the steps of signing in (D51). Reading the email means leaving the app, and a phone
 * may close it meanwhile, so a code that was asked for is kept until it stops working. Never the code itself.
 */
import { EMAIL_CODE_MINUTES } from '@diary/shared';
import { readPref, writePref } from './storage.js';

export interface PendingCode {
  /** What the server needs beside the digits. */
  readonly id: string;
  readonly email: string;
  /** Milliseconds, by this device's clock. */
  readonly sentAt: number;
}

/** `signInCode` while signing in, `confirmCode` while confirming an email, `joinCode` while joining by invite link. */
export type CodePurpose = 'signInCode' | 'confirmCode' | 'joinCode';

/** The code asked for, unless it has stopped working by `now` or what is stored makes no sense. */
export function parsePendingCode(stored: string | null, now: number): PendingCode | null {
  if (!stored) return null;
  try {
    const value = JSON.parse(stored) as Partial<PendingCode> | null;
    if (
      typeof value?.id !== 'string' ||
      typeof value.email !== 'string' ||
      typeof value.sentAt !== 'number'
    ) {
      return null;
    }
    const age = now - value.sentAt;
    if (age < 0 || age >= EMAIL_CODE_MINUTES * 60_000) return null;
    return { id: value.id, email: value.email, sentAt: value.sentAt };
  } catch {
    return null;
  }
}

export const readPendingCode = (purpose: CodePurpose): PendingCode | null =>
  parsePendingCode(readPref(purpose), Date.now());

export function savePendingCode(purpose: CodePurpose, pending: PendingCode | null): void {
  writePref(purpose, pending ? JSON.stringify(pending) : '');
}

/**
 * Someone signed in here with their email and a password (an administrator, or a member not yet confirmed): next time an
 * email goes straight to the password. Kept on the device only, so the server never says who has a password.
 */
export const usesPassword = (): boolean => readPref('usesPassword') === 'true';
export const setUsesPassword = (uses: boolean): void =>
  writePref('usesPassword', uses ? 'true' : '');
