/**
 * Signing in with, and confirming, an email by a one-time code (D51, docs/ARCHITECTURE.md §8.19).
 *
 * Asking for a sign-in code looks the same from outside whether or not the address has an account: the same answer,
 * the same limits, the same refusals. Sending is never waited for, so neither its time nor its failure tells anyone
 * anything. On Lambda the email is handed over instead, for every address alike (`Mailer.handOver`).
 */
import { randomUUID } from 'node:crypto';
import { and, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import {
  EMAIL_CODE_MINUTES,
  EMAIL_CODE_RESEND_SECONDS,
  ErrorCode,
  type EmailLang,
} from '@diary/shared';
import { canEmailCodes, type AppContext } from '../context.js';
import { signInCodes, users } from '../db/schema.js';
import { hashAddress, hashCode, sameHash } from '../domain/auth/email-codes.js';
import { Throttle } from './throttle.js';
import { HttpError, rateLimited } from '../http-errors.js';
import { codeEmail, emailChangedEmail } from '../i18n/codes.js';
import { findUserByEmail, findUserById, isUniqueViolation, type UserRow } from './users.js';

const MINUTE = 60_000;
export const MAX_CODE_ATTEMPTS = 5;
/** Codes an hour that even the smallest invite link may ask for. */
const MIN_INVITE_CODES = 10;

/** Counts requests and wrong codes, by address (hashed) or IP. */
export interface CodeThrottles {
  readonly addressMinute: Throttle;
  readonly addressHour: Throttle;
  readonly ipHour: Throttle;
  /** Codes asked for through one invite link (D55), in place of `ipHour`. */
  readonly inviteHour: Throttle;
  /** Wrong codes per address, over every code sent to it. */
  readonly wrong: Throttle;
}

export function createCodeThrottles(ctx: AppContext): CodeThrottles {
  const make = (scope: string, max: number, windowMs: number) =>
    new Throttle(ctx, { scope: `code-${scope}`, max, windowMs });
  return {
    addressMinute: make('address-minute', 1, EMAIL_CODE_RESEND_SECONDS * 1000),
    addressHour: make('address-hour', 5, 60 * MINUTE),
    ipHour: make('ip-hour', 60, 60 * MINUTE),
    // `countRequest` sets the real limit; this is only the least any link gets.
    inviteHour: make('invite-hour', MIN_INVITE_CODES, 60 * MINUTE),
    wrong: make('wrong', 5, 15 * MINUTE),
  };
}

export const codeInvalid = () => new HttpError(401, ErrorCode.CodeInvalid, 'Wrong or expired code');

/**
 * Whether an emailed code may sign this account in. Not a SYS_ADMIN (they need their password), not a locked account,
 * and only a confirmed email, or a new account's: that one is still empty, and the code confirms it.
 */
export function mayUseEmailCode(user: UserRow): boolean {
  return (
    !user.isSysAdmin &&
    !user.resetPending &&
    user.email !== null &&
    (user.emailVerifiedAt !== null || user.lastLoginAt === null)
  );
}

type EmailedKind = 'email' | 'confirm_email' | 'join';

export interface CodeRequest {
  readonly email: string;
  readonly lang: EmailLang;
  readonly ip: string;
  readonly log: FastifyBaseLogger;
}

/**
 * Refuses when asked too often, and counts this request. A class joining together shares one connection, so codes for an
 * invite link are counted by link instead: twice its places an hour leaves room for mistakes. All in one transaction, so a
 * refused request counts towards nothing.
 */
export async function countRequest(
  ctx: AppContext,
  throttles: CodeThrottles,
  request: CodeRequest,
  invite?: { readonly id: string; readonly places: number },
): Promise<Buffer> {
  if (!canEmailCodes(ctx)) {
    throw new HttpError(503, ErrorCode.EmailUnavailable, 'This server cannot send email');
  }
  const address = hashAddress(ctx.config.sessionSecret, request.email);
  const key = address.toString('hex');
  await ctx.db.transaction(async (tx) => {
    const allowed =
      (await throttles.addressMinute.take(key, undefined, tx)) &&
      (await throttles.addressHour.take(key, undefined, tx)) &&
      (invite
        ? await throttles.inviteHour.take(
            invite.id,
            Math.max(MIN_INVITE_CODES, 2 * invite.places),
            tx,
          )
        : await throttles.ipHour.take(request.ip, undefined, tx));
    if (!allowed) throw rateLimited();
  });
  return address;
}

/** Stores a code and, if `send`, emails it. Unsent, it looks the same from outside. */
export async function issue(
  ctx: AppContext,
  kind: EmailedKind,
  userId: string | null,
  addressHash: Buffer,
  request: CodeRequest,
  send = userId !== null,
): Promise<{ id: string }> {
  const id = randomUUID();
  const code = ctx.emailCode();
  const now = ctx.clock();
  await ctx.db.insert(signInCodes).values({
    id,
    kind,
    userId,
    addressHash,
    codeHash: hashCode(ctx.config.sessionSecret, id, code),
    expiresAt: new Date(now.getTime() + EMAIL_CODE_MINUTES * MINUTE),
    createdAt: now,
  });
  await sendLater(ctx, request, codeEmail(request.lang, code), send);
  return { id };
}

/**
 * Sends without waiting, or hands the message over. Unless `send`, no email goes out, but a hand-over still happens.
 * Never logs the address or the code. nodemailer's own messages can hold the address, so only the error's code is.
 */
async function sendLater(
  ctx: AppContext,
  to: Pick<CodeRequest, 'email' | 'log'>,
  message: { subject: string; text: string },
  send = true,
): Promise<void> {
  const failed = (err: unknown) => logEmailFailure(to.log, err);
  const mail = { to: send ? [to.email.trim()] : [], ...message };
  if (ctx.mailer?.handOver) await ctx.mailer.handOver(mail).catch(failed);
  else if (send) void ctx.mailer?.send(mail).catch(failed);
}

export function logEmailFailure(log: Pick<FastifyBaseLogger, 'error'>, err: unknown): void {
  const reason = (err as { code?: unknown }).code;
  log.error(
    { event: 'code_email_failed', reason: typeof reason === 'string' ? reason : 'unknown' },
    'sending an email about signing in failed',
  );
}

/** Asks for a sign-in code, after the CAPTCHA. */
export async function requestSignInCode(
  ctx: AppContext,
  throttles: CodeThrottles,
  request: CodeRequest,
): Promise<{ id: string }> {
  const address = await countRequest(ctx, throttles, request);
  const user = await findUserByEmail(ctx, request.email);
  return issue(ctx, 'email', user && mayUseEmailCode(user) ? user.id : null, address, request);
}

/** Refuses unless `id` is an unused code of this kind asked for by the same address. */
export async function requireEarlierRequest(
  ctx: AppContext,
  kind: EmailedKind,
  id: string,
  email: string,
): Promise<void> {
  const [earlier] = await ctx.db
    .select()
    .from(signInCodes)
    .where(and(eq(signInCodes.id, id), eq(signInCodes.kind, kind), isNull(signInCodes.usedAt)))
    .limit(1);
  const address = hashAddress(ctx.config.sessionSecret, email);
  if (!earlier || !sameHash(earlier.addressHash, address)) throw codeInvalid();
}

/** "Send again": the earlier request, for the same address, stands in for a CAPTCHA. */
export async function resendSignInCode(
  ctx: AppContext,
  throttles: CodeThrottles,
  id: string,
  request: CodeRequest,
): Promise<{ id: string }> {
  await requireEarlierRequest(ctx, 'email', id, request.email);
  return requestSignInCode(ctx, throttles, request);
}

type CodeRow = typeof signInCodes.$inferSelect;

/** Uses a code up. Null when it is wrong, used, expired or tried too often; each call counts as a try. */
export async function useCode(
  ctx: AppContext,
  throttles: CodeThrottles,
  kind: EmailedKind,
  entry: { id: string; code: string },
): Promise<{ row: CodeRow | null; userId: string | null }> {
  const live = and(
    eq(signInCodes.id, entry.id),
    eq(signInCodes.kind, kind),
    isNull(signInCodes.usedAt),
    gt(signInCodes.expiresAt, ctx.clock()),
  );
  const [row] = await ctx.db
    .update(signInCodes)
    .set({ attempts: sql`${signInCodes.attempts} + 1` })
    .where(and(live, lt(signInCodes.attempts, MAX_CODE_ATTEMPTS)))
    .returning();
  if (!row) return { row: null, userId: null };
  const key = row.addressHash.toString('hex');
  if (!(await throttles.wrong.take(key))) throw rateLimited();
  if (!sameHash(row.codeHash, hashCode(ctx.config.sessionSecret, row.id, entry.code))) {
    return { row: null, userId: row.userId };
  }
  // Two requests with the right code: one wins.
  const [used] = await ctx.db
    .update(signInCodes)
    .set({ usedAt: ctx.clock() })
    .where(live)
    .returning();
  if (!used) return { row: null, userId: row.userId };
  await throttles.wrong.reset(key);
  return { row: used, userId: used.userId };
}

/**
 * The account a code signs in. Everything is checked again now: since it was sent, the account may have been locked,
 * deleted, made a SYS_ADMIN or given another email. `onWrong` hears of a failed try on a real account.
 */
export async function useSignInCode(
  ctx: AppContext,
  throttles: CodeThrottles,
  entry: { id: string; code: string },
  onWrong: (user: UserRow) => Promise<void>,
): Promise<UserRow> {
  const { row, userId } = await useCode(ctx, throttles, 'email', entry);
  const user = userId === null ? null : await findUserById(ctx, userId);
  const stillTheirs =
    row !== null &&
    user !== null &&
    user.email !== null &&
    mayUseEmailCode(user) &&
    sameHash(row.addressHash, hashAddress(ctx.config.sessionSecret, user.email));
  if (!stillTheirs) {
    if (user) await onWrong(user);
    throw codeInvalid();
  }
  if (user.emailVerifiedAt) return user;
  const emailVerifiedAt = ctx.clock();
  await ctx.db.update(users).set({ emailVerifiedAt }).where(eq(users.id, user.id));
  return { ...user, emailVerifiedAt };
}

/** The address waiting for its owner to confirm it: a change first, else an unconfirmed email. */
export function emailToConfirm(user: UserRow): string | null {
  return user.pendingEmail ?? (user.emailVerifiedAt ? null : user.email);
}

/** Sends a code to the signed-in person's own unconfirmed email. */
export async function requestConfirmCode(
  ctx: AppContext,
  throttles: CodeThrottles,
  user: UserRow,
  request: Omit<CodeRequest, 'email'>,
): Promise<{ id: string }> {
  const email = emailToConfirm(user);
  if (email === null) {
    throw new HttpError(409, ErrorCode.InvalidTransition, 'No email is waiting to be confirmed');
  }
  const address = await countRequest(ctx, throttles, { ...request, email });
  return issue(ctx, 'confirm_email', user.id, address, { ...request, email });
}

/** Confirms it with the code. A confirmed email it replaces is told, in case its owner didn't do this. */
export async function confirmEmail(
  ctx: AppContext,
  throttles: CodeThrottles,
  user: UserRow,
  entry: { id: string; code: string },
  told: { lang: EmailLang; log: FastifyBaseLogger },
): Promise<{ user: UserRow; changed: boolean }> {
  const email = emailToConfirm(user);
  const { row } = await useCode(ctx, throttles, 'confirm_email', entry);
  if (
    !row ||
    email === null ||
    row.userId !== user.id ||
    !sameHash(row.addressHash, hashAddress(ctx.config.sessionSecret, email))
  ) {
    throw codeInvalid();
  }
  const now = ctx.clock();
  try {
    const [updated] = await ctx.db
      .update(users)
      .set({ email, emailVerifiedAt: now, pendingEmail: null, updatedAt: now })
      // Unless it was changed again meanwhile, e.g. on another device.
      .where(
        and(
          eq(users.id, user.id),
          user.pendingEmail === null
            ? and(isNull(users.pendingEmail), eq(users.email, email))
            : eq(users.pendingEmail, email),
        ),
      )
      .returning();
    if (!updated) throw codeInvalid();
    const changed = user.emailVerifiedAt !== null;
    if (changed && user.email !== null) {
      await sendLater(ctx, { email: user.email, log: told.log }, emailChangedEmail(told.lang));
    }
    return { user: updated, changed };
  } catch (err) {
    if (isUniqueViolation(err, 'users_email_lower_key')) {
      throw new HttpError(409, ErrorCode.EmailTaken, 'Email already in use');
    }
    throw err;
  }
}
