/** Creating and finding user accounts. */
import { randomUUID } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Profile, Role } from '@diary/shared';
import type { AppContext } from '../context.js';
import { users } from '../db/schema.js';
import { hashPassword } from '../domain/auth/passwords.js';
import { placeUser } from './classes.js';
import { sealProfile } from './profiles.js';

export type UserRow = typeof users.$inferSelect;

export class UsernameTakenError extends Error {
  constructor() {
    super('Username taken');
    this.name = 'UsernameTakenError';
  }
}
export class EmailTakenError extends Error {
  constructor() {
    super('Email taken');
    this.name = 'EmailTakenError';
  }
}

export interface NewUser {
  readonly username: string;
  readonly password: string;
  /** Their class role; SYS_ADMIN is the switch with no class role. */
  readonly role: Role;
  /** The SYS_ADMIN switch (D50), on top of a class role. */
  readonly isSysAdmin?: boolean | undefined;
  /** The class they join with that role (D53); see `placeUser`. */
  readonly classId?: string | undefined;
  readonly email?: string | null;
  readonly profile: Profile;
}

/** True for a PostgreSQL unique-constraint violation on the named constraint. */
export function isUniqueViolation(err: unknown, constraint: string): boolean {
  const cause = (err as { cause?: unknown }).cause ?? err;
  const pgErr = cause as { code?: string; constraint?: string };
  return pgErr.code === '23505' && pgErr.constraint === constraint;
}

export async function createUser(ctx: AppContext, input: NewUser): Promise<UserRow> {
  const id = randomUUID();
  const sealed = sealProfile(ctx.config.profileKeyring, id, input.profile);
  const now = ctx.clock();
  const isSysAdmin = input.isSysAdmin ?? input.role === 'SYS_ADMIN';
  const highestRole = input.role === 'SYS_ADMIN' ? 'NORMAL_USER' : input.role;
  // A SYS_ADMIN joins a class only when asked to: a maintainer needn't be in one (they have Everyone).
  const joins = !isSysAdmin || highestRole !== 'NORMAL_USER' || input.classId !== undefined;
  try {
    const passwordHash = await hashPassword(input.password);
    return await ctx.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(users)
        .values({
          id,
          username: input.username,
          email: input.email ?? null,
          highestRole,
          isSysAdmin,
          passwordHash,
          ...sealed,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (!row) throw new Error('insert returned no row');
      if (joins) await placeUser(tx, id, highestRole, now, input.classId);
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err, 'users_username_lower_key')) throw new UsernameTakenError();
    if (isUniqueViolation(err, 'users_email_lower_key')) throw new EmailTakenError();
    throw err;
  }
}

/**
 * Case-insensitive, matching the unique index. A deleted account (D47) is never found: it can't sign in or ask
 * for a reset, though its username stays taken.
 */
export async function findUserByUsername(
  ctx: AppContext,
  username: string,
): Promise<UserRow | null> {
  const [row] = await ctx.db
    .select()
    .from(users)
    .where(and(sql`lower(${users.username}) = lower(${username.trim()})`, isNull(users.deletedAt)))
    .limit(1);
  return row ?? null;
}

/** Emails are compared as the unique index does. */
export const sameEmail = (a: string, b: string | null): boolean =>
  b !== null && a.trim().toLowerCase() === b.trim().toLowerCase();

/** A live account by its email, confirmed or not: what it may be used for is the caller's question. */
export async function findUserByEmail(ctx: AppContext, email: string): Promise<UserRow | null> {
  const [row] = await ctx.db
    .select()
    .from(users)
    .where(and(sql`lower(${users.email}) = lower(${email.trim()})`, isNull(users.deletedAt)))
    .limit(1);
  return row ?? null;
}

/** The account someone means when they type an email or a username; no username contains an @. */
export async function findUserByLogin(ctx: AppContext, typed: string): Promise<UserRow | null> {
  return typed.includes('@') ? findUserByEmail(ctx, typed) : findUserByUsername(ctx, typed);
}

/** A live account by ID; a deleted one (D47) is never found, so its sessions can't load. */
export async function findUserById(ctx: AppContext, id: string): Promise<UserRow | null> {
  const [row] = await ctx.db
    .select()
    .from(users)
    .where(and(eq(users.id, id), isNull(users.deletedAt)))
    .limit(1);
  return row ?? null;
}
