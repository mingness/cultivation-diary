import { randomBytes, randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { sealText } from '../../src/domain/crypto/aead.js';
import { dekContext, fieldAad } from '../../src/domain/crypto/contexts.js';
import { generateDek, wrapDek } from '../../src/domain/crypto/dek.js';
import { parseKeyring } from '../../src/domain/crypto/keyring.js';
import { openProfile } from '../../src/services/profiles.js';

const keyring = parseKeyring(`v1:${randomBytes(32).toString('hex')}`)!;

/** A profile sealed as main did before the single Name field (still on the test server). */
function sealedOld(fields: Record<string, unknown>) {
  const userId = randomUUID();
  const dek = generateDek();
  const sealed = sealText(dek, JSON.stringify(fields), fieldAad.profile(userId));
  return {
    userId,
    row: {
      profileCt: sealed.ciphertext,
      profileNonce: sealed.nonce,
      profileDekWrapped: wrapDek(keyring, dek, dekContext.profile(userId)),
    },
  };
}

it.each([
  [{ familyName: '陳', givenName: '明德' }, '陳明德'],
  [{ familyName: 'Smith', givenName: 'John' }, 'John Smith'],
  [{ familyName: '', givenName: 'An' }, 'An'],
  [
    { familyName: 'F'.repeat(50), givenName: 'G'.repeat(50) },
    `${'G'.repeat(50)} ${'F'.repeat(49)}`,
  ],
])('reads an old profile %o as the Name %s', (names, name) => {
  const { userId, row } = sealedOld({ ...names, address: '1 Road', phone: '', photo: null });
  const profile = openProfile(keyring, userId, row);
  expect(profile).toEqual({ name, city: '', phone: '', contact: 'email', photo: null });
});
