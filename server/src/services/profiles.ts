/**
 * Encrypted profile fields (docs/ARCHITECTURE.md §6.3). Each user has a profile DEK, wrapped by
 * PROFILE_KEYRING, which encrypts {name, city, phone, contact, photo} and the TOTP secret.
 */
import { Profile, shownName, type ProfileChange } from '@diary/shared';
import { openText, sealText } from '../domain/crypto/aead.js';
import { dekContext, fieldAad } from '../domain/crypto/contexts.js';
import { generateDek, unwrapDek, wrapDek } from '../domain/crypto/dek.js';
import type { Keyring } from '../domain/crypto/keyring.js';

export const EMPTY_PROFILE: Profile = {
  name: '',
  city: '',
  phone: '',
  contact: 'email',
  photo: null,
};

export interface SealedProfile {
  readonly profileCt: Buffer;
  readonly profileNonce: Buffer;
  readonly profileDekWrapped: Buffer;
}

/** Encrypts a profile. Pass the existing wrapped DEK when updating, or none for a new user. */
export function sealProfile(
  keyring: Keyring,
  userId: string,
  profile: Profile,
  existingWrappedDek?: Buffer,
): SealedProfile {
  const dek = existingWrappedDek
    ? unwrapDek(keyring, existingWrappedDek, dekContext.profile(userId))
    : generateDek();
  const wrapped = existingWrappedDek ?? wrapDek(keyring, dek, dekContext.profile(userId));
  const sealed = sealText(dek, JSON.stringify(profile), fieldAad.profile(userId));
  return { profileCt: sealed.ciphertext, profileNonce: sealed.nonce, profileDekWrapped: wrapped };
}

/**
 * Encrypts a profile sent to replace the stored one. An app installed before City existed doesn't send one (D56):
 * the stored city stays, or saving from that app would erase it.
 */
export function resealProfile(
  keyring: Keyring,
  current: SealedProfile & { readonly id: string },
  sent: ProfileChange,
): SealedProfile {
  const city = sent.city ?? openProfile(keyring, current.id, current).city;
  return sealProfile(keyring, current.id, { ...sent, city }, current.profileDekWrapped);
}

export function openProfile(keyring: Keyring, userId: string, row: SealedProfile): Profile {
  const dek = unwrapDek(keyring, row.profileDekWrapped, dekContext.profile(userId));
  const json = openText(
    dek,
    { nonce: row.profileNonce, ciphertext: row.profileCt },
    fieldAad.profile(userId),
  );
  return Profile.parse(upgradeProfile(JSON.parse(json)));
}

const EAST_ASIAN = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}·・]+$/u;

/**
 * Profiles sealed before the single Name field (2026-12) hold `familyName` and `givenName`; SQL can't reach
 * them, so they are read into `name`, joined as they used to be shown (陳明德, John Smith). The old `address`
 * is no longer kept and goes at the next save.
 */
function upgradeProfile(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || 'name' in raw) return raw;
  const { familyName, givenName, ...rest } = raw as Record<string, unknown>;
  const family = typeof familyName === 'string' ? familyName.trim() : '';
  const given = typeof givenName === 'string' ? givenName.trim() : '';
  const name =
    !family || !given
      ? family || given
      : EAST_ASIAN.test(family) && EAST_ASIAN.test(given)
        ? `${family}${given}`
        : `${given} ${family}`;
  // Two old fields of 50 joined by a space can pass the new limit of 100.
  return { ...rest, name: name.slice(0, 100) };
}

/** Display name for lists: the Name as written, or the username when none is set. */
export function displayName(profile: Profile, username: string): string {
  return shownName(profile, username);
}

export function sealTotpSecret(
  keyring: Keyring,
  userId: string,
  profileDekWrapped: Buffer,
  secret: string,
): { totpSecretCt: Buffer; totpSecretNonce: Buffer } {
  const dek = unwrapDek(keyring, profileDekWrapped, dekContext.profile(userId));
  const sealed = sealText(dek, secret, fieldAad.totpSecret(userId));
  return { totpSecretCt: sealed.ciphertext, totpSecretNonce: sealed.nonce };
}

export function openTotpSecret(
  keyring: Keyring,
  userId: string,
  profileDekWrapped: Buffer,
  sealed: { totpSecretCt: Buffer; totpSecretNonce: Buffer },
): string {
  const dek = unwrapDek(keyring, profileDekWrapped, dekContext.profile(userId));
  return openText(
    dek,
    { nonce: sealed.totpSecretNonce, ciphertext: sealed.totpSecretCt },
    fieldAad.totpSecret(userId),
  );
}

/** A replacement authenticator secret, sealed under its own label so it can't pass for the active one. */
export function sealTotpPending(
  keyring: Keyring,
  userId: string,
  profileDekWrapped: Buffer,
  secret: string,
): { totpPendingCt: Buffer; totpPendingNonce: Buffer } {
  const dek = unwrapDek(keyring, profileDekWrapped, dekContext.profile(userId));
  const sealed = sealText(dek, secret, fieldAad.totpPending(userId));
  return { totpPendingCt: sealed.ciphertext, totpPendingNonce: sealed.nonce };
}

export function openTotpPending(
  keyring: Keyring,
  userId: string,
  profileDekWrapped: Buffer,
  sealed: { totpPendingCt: Buffer; totpPendingNonce: Buffer },
): string {
  const dek = unwrapDek(keyring, profileDekWrapped, dekContext.profile(userId));
  return openText(
    dek,
    { nonce: sealed.totpPendingNonce, ciphertext: sealed.totpPendingCt },
    fieldAad.totpPending(userId),
  );
}
