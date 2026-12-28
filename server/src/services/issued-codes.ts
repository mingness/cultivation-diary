/**
 * Sign-in codes an admin makes for someone who can't get one by email (spec §4.3, docs/ARCHITECTURE.md §8.19), and passes
 * on outside the app. Whoever makes one could use it to read that person's diary, so who may is narrow, and its
 * owner sees every code made for them (`issuedCodesOf`).
 */
import { randomUUID } from 'node:crypto';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import { ErrorCode, ISSUED_CODE_DAYS, type IssuedCode, type MyIssuedCode } from '@diary/shared';
import type { AppContext } from '../context.js';
import type { Db } from '../db/client.js';
import { classMembers, signInCodes, users } from '../db/schema.js';
import { hashAddress, hashCode, sameHash } from '../domain/auth/email-codes.js';
import { classAdminMayIssue, newIssuedCode, readIssuedCode } from '../domain/auth/issued-codes.js';
import type { Actor } from '../domain/authz/policy.js';
import { forbidden, HttpError } from '../http-errors.js';
import { managedClass } from './classes.js';
import { peopleByIds } from './people.js';
import type { UserRow } from './users.js';

type Writer = Pick<Db, 'update'>;

const DAY = 24 * 60 * 60_000;
const NOBODY = '00000000-0000-0000-0000-000000000000';

const notFound = () => new HttpError(404, ErrorCode.NotFound, 'No such user');

/** Ends the codes made for someone that nobody has used. */
export async function voidIssuedCodes(tx: Writer, userId: string, now: Date): Promise<void> {
  await tx
    .update(signInCodes)
    .set({ expiresAt: now })
    .where(
      and(
        eq(signInCodes.userId, userId),
        eq(signInCodes.kind, 'issued'),
        isNull(signInCodes.usedAt),
        gt(signInCodes.expiresAt, now),
      ),
    );
}

/** Makes a code in place of any earlier one, if `may` still agrees once the account is locked against changes. */
async function issueCode(
  ctx: AppContext,
  actor: Actor,
  userId: string,
  may: (user: UserRow, tx: Pick<Db, 'select'>) => Promise<void>,
): Promise<{ user: UserRow; issued: IssuedCode }> {
  const id = randomUUID();
  const code = newIssuedCode();
  const now = ctx.clock();
  const expiresAt = new Date(now.getTime() + ISSUED_CODE_DAYS * DAY);
  const user = await ctx.db.transaction(async (tx) => {
    const [target] = await tx
      .select()
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.deletedAt)))
      .for('update');
    if (!target) throw notFound();
    await may(target, tx);
    await voidIssuedCodes(tx, userId, now);
    await tx.insert(signInCodes).values({
      id,
      kind: 'issued',
      userId,
      // Not for an address; the column is there for the others.
      addressHash: hashAddress(ctx.config.sessionSecret, userId),
      codeHash: hashCode(ctx.config.sessionSecret, id, code),
      issuedBy: actor.id,
      expiresAt,
      createdAt: now,
    });
    await tx
      .update(users)
      .set({
        resetRequestedAt: null,
        // An account locked because someone else knew its password mustn't open to that password again.
        ...(target.resetPending ? { resetPending: false, passwordHash: null } : {}),
        updatedAt: now,
      })
      .where(eq(users.id, userId));
    return target;
  });
  return { user, issued: { username: user.username, code, expiresAt: expiresAt.toISOString() } };
}

/** For a class's leaders and TAs, on its Members screen. 403 for a member they may not do this for. */
export async function issueInClass(ctx: AppContext, actor: Actor, classId: string, userId: string) {
  await managedClass(ctx.db, actor, classId);
  return issueCode(ctx, actor, userId, async (user, tx) => {
    const [member] = await tx
      .select({ role: classMembers.role, addedBy: classMembers.addedBy })
      .from(classMembers)
      .where(and(eq(classMembers.classId, classId), eq(classMembers.userId, userId)));
    if (!member) throw notFound();
    if (!classAdminMayIssue(user, member)) throw forbidden();
  });
}

/** For a SYS_ADMIN: anyone but another SYS_ADMIN, who signs in with a password. Unlocks a locked account. */
export async function issueAsSysAdmin(ctx: AppContext, actor: Actor, userId: string) {
  return issueCode(ctx, actor, userId, (user) =>
    user.isSysAdmin ? Promise.reject(forbidden()) : Promise.resolve(),
  );
}

/** Whether what was typed as the password is this account's code; if so, it is used up. */
export async function consumeIssuedCode(
  ctx: AppContext,
  user: UserRow | null,
  typed: string,
  device: string,
): Promise<boolean> {
  const code = readIssuedCode(typed);
  if (code === null) return false;
  const now = ctx.clock();
  const live = and(
    // Looked up for an unknown username too, so that it takes as long.
    eq(signInCodes.userId, user?.id ?? NOBODY),
    eq(signInCodes.kind, 'issued'),
    isNull(signInCodes.usedAt),
    gt(signInCodes.expiresAt, now),
  );
  const [row] = await ctx.db.select().from(signInCodes).where(live).limit(1);
  if (!row || !user || user.isSysAdmin || user.resetPending) return false;
  if (!sameHash(row.codeHash, hashCode(ctx.config.sessionSecret, row.id, code))) return false;
  // Two requests with the code: one wins.
  const used = await ctx.db
    .update(signInCodes)
    .set({ usedAt: now, usedDevice: device })
    .where(and(live, eq(signInCodes.id, row.id)))
    .returning({ id: signInCodes.id });
  return used.length > 0;
}

/** The codes made for someone, newest first, for them to see. `purgeExpired` keeps them 90 days. */
export async function issuedCodesOf(ctx: AppContext, userId: string): Promise<MyIssuedCode[]> {
  const rows = await ctx.db
    .select()
    .from(signInCodes)
    .where(and(eq(signInCodes.userId, userId), eq(signInCodes.kind, 'issued')))
    .orderBy(desc(signInCodes.createdAt))
    .limit(5);
  const people = await peopleByIds(
    ctx,
    rows.flatMap((r) => r.issuedBy ?? []),
  );
  return rows.map((r) => ({
    id: r.id,
    by: (r.issuedBy && people.get(r.issuedBy)?.name) ?? '?',
    createdAt: r.createdAt.toISOString(),
    usedAt: r.usedAt?.toISOString() ?? null,
    device: r.usedDevice,
  }));
}
