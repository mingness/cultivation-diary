/**
 * The secrets of joining by link (D55). Both are worked out from an ID with SESSION_SECRET, so nothing that lets anyone
 * in is stored, and a class admin can be shown the same link again.
 */
import { createHmac } from 'node:crypto';
import { sameHash } from './email-codes.js';

const ID_BYTES = 16;
const MAC_BYTES = 16;

function mac(secret: Buffer, label: string, id: string): Buffer {
  return createHmac('sha256', secret).update(`${label}:${id}`).digest().subarray(0, MAC_BYTES);
}

/** What follows `#` in the link: the invite's ID, then its HMAC. */
export function inviteCode(secret: Buffer, id: string): string {
  const bytes = Buffer.from(id.replaceAll('-', ''), 'hex');
  return Buffer.concat([bytes, mac(secret, 'class-invite', id)]).toString('base64url');
}

/** The ID in a link's code, or null when it isn't one of ours. */
export function readInviteCode(secret: Buffer, code: string): string | null {
  const bytes = Buffer.from(code, 'base64url');
  if (bytes.length !== ID_BYTES + MAC_BYTES) return null;
  const hex = bytes.subarray(0, ID_BYTES).toString('hex');
  const id = hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
  return sameHash(bytes.subarray(ID_BYTES), mac(secret, 'class-invite', id)) ? id : null;
}

/** Shows that its holder entered the emailed code with this ID, while they fill in their details. */
export function joinProof(secret: Buffer, codeId: string): string {
  return mac(secret, 'join-proof', codeId).toString('base64url');
}

export function isJoinProof(secret: Buffer, codeId: string, proof: string): boolean {
  return sameHash(Buffer.from(proof, 'base64url'), mac(secret, 'join-proof', codeId));
}
