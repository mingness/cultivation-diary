/**
 * One-time codes sent by email (D51). Six digits are easy to guess in bulk, so a code works only with the random ID
 * its request returned, five times at most, and only its HMAC is stored.
 */
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

export function newEmailCode(): string {
  return String(randomInt(1_000_000)).padStart(6, '0');
}

export function hashCode(secret: Buffer, id: string, code: string): Buffer {
  return createHmac('sha256', secret).update(`sign-in-code:${id}:${code}`).digest();
}

/** The address as stored beside a code: enough to recognise it again, not to read it. */
export function hashAddress(secret: Buffer, email: string): Buffer {
  return createHmac('sha256', secret)
    .update(`sign-in-address:${email.trim().toLowerCase()}`)
    .digest();
}

export function sameHash(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}
