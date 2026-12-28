/**
 * What is still missing from someone's account, asked for before anything else when the app opens (spec §4.2). Name,
 * city and a way to reach them must be filled in; confirming an email can wait, since an email can fail to arrive.
 */
import type { Session } from '../api/session.js';
import { readPref, writePref } from './storage.js';

type Ready = Extract<Session, { status: 'ready' }>;
type Facts = {
  me: Pick<Ready['me'], 'email' | 'emailConfirmed' | 'pendingEmail'> & {
    profile: Pick<Ready['me']['profile'], 'name' | 'city' | 'phone' | 'contact'>;
  };
  features: Pick<Ready['features'], 'emailCodes'>;
};

/** How long "Later" lasts, unless they sign in again first. */
const LATER_MS = 7 * 24 * 60 * 60 * 1000;

/** The address its owner hasn't confirmed: a change waiting, else the one on file. */
export function emailToConfirm(me: Facts['me']): string | null {
  return me.pendingEmail ?? (me.emailConfirmed ? null : me.email);
}

/** `laterAt`: when they last said Later, or 0. */
export function missingStep(
  { me, features }: Facts,
  laterAt: number,
  now: number,
): 'details' | 'confirm' | null {
  const { name, city, phone, contact } = me.profile;
  if (!name || !city || (!me.email && !phone)) return 'details';
  // Someone who prefers the phone signs in without email.
  const byPhone = contact === 'phone' && phone !== '';
  const waiting = features.emailCodes && !byPhone && emailToConfirm(me) !== null;
  return waiting && now - laterAt >= LATER_MS ? 'confirm' : null;
}

export const confirmLaterAt = (): number => Number(readPref('confirmLater')) || 0;
export const setConfirmLater = (at: number | null): void =>
  writePref('confirmLater', at === null ? '' : String(at));
