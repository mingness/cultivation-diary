/**
 * SYS_ADMIN user management (spec §6.5, §6.6, §4.3).
 *
 * The last SYS_ADMIN can never be deleted or demoted. Every change that could reduce the number of admins
 * locks all admin rows first (SELECT … FOR UPDATE) and counts inside the same transaction, so two admins
 * demoting each other at the same moment can't both succeed and leave none.
 *
 * Deleting an account keeps it (D47): it is closed for good and leaves every list, but everything it wrote
 * stays under its name. A deleted account counts for nothing here, the last-admin rule included.
 */
import { and, count, eq, inArray, isNotNull, isNull, ne, type SQL } from 'drizzle-orm';
import {
  ErrorCode,
  type AdminUser,
  type Profile,
  type PasswordOwner,
  type ProfileChange,
  type Role,
  type UpdatedUser,
} from '@diary/shared';
import type { AppContext } from '../context.js';
import type { Db } from '../db/client.js';
import { countSettings, users } from '../db/schema.js';
import {
  generatePassword,
  hashPassword,
  SYS_ADMIN_GENERATED_LENGTH,
} from '../domain/auth/passwords.js';
import { generateUsername } from '../domain/auth/usernames.js';
import { accountRole } from '../domain/authz/roles.js';
import { HttpError } from '../http-errors.js';
import type { RoleChange } from './activity.js';
import { passwordOwner, requireStrongPassword } from './admin-passwords.js';
import { CLASS_ROLE, placeUser } from './classes.js';
import { voidIssuedCodes } from './issued-codes.js';
import { idsMatching } from './people.js';
import { displayName, openProfile, resealProfile } from './profiles.js';
import { revokeUserSessions } from './sessions.js';
import { storageBytesByUser, storageBytesFor } from './storage.js';
import {
  createUser,
  EmailTakenError,
  isUniqueViolation,
  sameEmail,
  UsernameTakenError,
  type NewUser,
  type UserRow,
} from './users.js';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

const notFound = () => new HttpError(404, ErrorCode.NotFound, 'No such user');
/** So one can always recover the other (spec §2). */
export const MIN_SYS_ADMINS = 2;

const lastAdmin = () =>
  new HttpError(409, ErrorCode.LastAdmin, `At least ${MIN_SYS_ADMINS} SYS_ADMINs must remain`);
const selfAction = (what: string) =>
  new HttpError(409, ErrorCode.SelfAction, `You cannot ${what} your own account here`);
const emailTaken = () => new HttpError(409, ErrorCode.EmailTaken, 'Email already in use');

export function toAdminUser(ctx: AppContext, row: UserRow, storageBytes: number): AdminUser {
  const profile = openProfile(ctx.config.profileKeyring, row.id, row);
  return {
    id: row.id,
    username: row.username,
    role: accountRole(row),
    highestRole: row.highestRole,
    isSysAdmin: row.isSysAdmin,
    status: row.deletedAt ? 'deleted' : row.resetPending ? 'reset_pending' : 'active',
    helpRequested: row.resetRequestedAt !== null,
    totpEnabled: row.totpEnabledAt !== null,
    email: row.email,
    emailConfirmed: row.emailVerifiedAt !== null,
    displayName: displayName(profile, row.username),
    profile,
    storageBytes,
    createdAt: row.createdAt.toISOString(),
    lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
  };
}

/** The admin view of one user, including storage used. */
export async function adminView(ctx: AppContext, row: UserRow): Promise<AdminUser> {
  return toAdminUser(ctx, row, await storageBytesFor(ctx, row.id));
}

/** A live account; a deleted one (D47) is gone as far as every admin action is concerned. */
export async function getUser(ctx: AppContext, id: string): Promise<UserRow> {
  const [row] = await ctx.db
    .select()
    .from(users)
    .where(and(eq(users.id, id), isNull(users.deletedAt)))
    .limit(1);
  if (!row) throw notFound();
  return row;
}

export interface UserSearch {
  q?: string | undefined;
  role?: Role | undefined;
  status?: 'active' | 'reset_pending' | 'deleted' | 'unconfirmed' | 'help' | undefined;
  page: number;
  size: number;
}

/** Sorted by the name shown, which SQL can't do: names are encrypted, and usernames are random (D52). */
export async function searchUsers(ctx: AppContext, search: UserSearch) {
  const conditions: SQL[] = [];
  if (search.q) conditions.push(inArray(users.id, await idsMatching(ctx, search.q)));
  // Someone with both is found under each.
  if (search.role === 'SYS_ADMIN') conditions.push(eq(users.isSysAdmin, true));
  else if (search.role) conditions.push(eq(users.highestRole, search.role));
  // Deleted accounts (D47) only when the filter asks for them.
  if (search.status === 'deleted') conditions.push(isNotNull(users.deletedAt));
  else {
    conditions.push(isNull(users.deletedAt));
    if (search.status === 'unconfirmed') conditions.push(isNull(users.emailVerifiedAt));
    else if (search.status === 'help') conditions.push(isNotNull(users.resetRequestedAt));
    else if (search.status)
      conditions.push(eq(users.resetPending, search.status === 'reset_pending'));
  }
  const found = await ctx.db
    .select()
    .from(users)
    .where(and(...conditions));
  const nameOf = new Map(
    found.map((r) => [
      r.id,
      displayName(openProfile(ctx.config.profileKeyring, r.id, r), r.username),
    ]),
  );
  found.sort(
    (a, b) =>
      (nameOf.get(a.id) ?? '').localeCompare(nameOf.get(b.id) ?? '') ||
      a.username.localeCompare(b.username),
  );
  const start = (search.page - 1) * search.size;
  const rows = found.slice(start, start + search.size);
  const storage = await storageBytesByUser(
    ctx,
    rows.map((r) => r.id),
  );
  return {
    users: rows.map((r) => toAdminUser(ctx, r, storage.get(r.id) ?? 0)),
    total: found.length,
    page: search.page,
    size: search.size,
  };
}

type Credentials = { password: string } | { generate: true };

/** The password to set. `sysAdmin`: whose it is, when their password must meet a SYS_ADMIN's rules. */
function resolvePassword(
  credentials: Credentials,
  sysAdmin: PasswordOwner | null,
): { password: string; generated?: string } {
  if ('password' in credentials) {
    if (sysAdmin) requireStrongPassword(credentials.password, sysAdmin);
    return { password: credentials.password };
  }
  const generated = generatePassword(sysAdmin ? SYS_ADMIN_GENERATED_LENGTH : undefined);
  return { password: generated, generated };
}

export async function adminCreateUser(
  ctx: AppContext,
  input: {
    username?: string | undefined;
    role: Role;
    isSysAdmin?: boolean | undefined;
    classId?: string | undefined;
    email: string | null;
    profile: Profile;
    credentials: Credentials;
  },
): Promise<{ user: AdminUser; generatedPassword?: string }> {
  const sysAdmin = input.isSysAdmin ?? input.role === 'SYS_ADMIN';
  const { password, generated } = resolvePassword(
    input.credentials,
    sysAdmin
      ? { name: input.profile.name, username: input.username ?? '', email: input.email }
      : null,
  );
  try {
    const row = input.username
      ? await createUser(ctx, { ...input, username: input.username, password })
      : await createWithRandomUsername(ctx, { ...input, password });
    return {
      user: await adminView(ctx, row),
      ...(generated ? { generatedPassword: generated } : {}),
    };
  } catch (err) {
    if (err instanceof UsernameTakenError) {
      throw new HttpError(409, ErrorCode.UsernameTaken, 'Username taken');
    }
    if (err instanceof EmailTakenError) throw emailTaken();
    throw err;
  }
}

/** Tries again when the random username is taken: rare, with about 890 million to choose from. */
async function createWithRandomUsername(
  ctx: AppContext,
  input: Omit<NewUser, 'username'>,
): Promise<UserRow> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await createUser(ctx, { ...input, username: generateUsername() });
    } catch (err) {
      if (!(err instanceof UsernameTakenError) || attempt >= 5) throw err;
    }
  }
}

/** How many live SYS_ADMINs there are. */
export async function countSysAdmins(ctx: AppContext): Promise<number> {
  const [row] = await ctx.db
    .select({ n: count() })
    .from(users)
    .where(and(eq(users.isSysAdmin, true), isNull(users.deletedAt)));
  return row?.n ?? 0;
}

/** Locks every live SYS_ADMIN row for the rest of the transaction and returns how many there are. */
async function lockAdmins(tx: Tx): Promise<number> {
  const rows = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.isSysAdmin, true), isNull(users.deletedAt)))
    .for('update');
  return rows.length;
}

/**
 * Changes an account. The class role and the SYS_ADMIN switch are separate (D50): turning the switch on or off
 * leaves the classes as they are. Without `isSysAdmin` the role is the account's one role, as apps from before
 * slice 49 mean it (see `UpdateUserRequest`).
 */
export async function adminUpdateUser(
  ctx: AppContext,
  id: string,
  changes: {
    role?: Role | undefined;
    isSysAdmin?: boolean | undefined;
    email?: string | null | undefined;
    profile?: ProfileChange | undefined;
  },
): Promise<{ user: UpdatedUser; changes: RoleChange[] }> {
  const classRole = changes.role === 'SYS_ADMIN' ? undefined : changes.role;
  const roleChanges: RoleChange[] = [];
  let signOut = false;
  let generatedPassword: string | undefined;
  let updated: UserRow;
  try {
    updated = await ctx.db.transaction(async (tx) => {
      const adminCount = await lockAdmins(tx);
      const [current] = await tx
        .select()
        .from(users)
        .where(and(eq(users.id, id), isNull(users.deletedAt)))
        .for('update');
      if (!current) throw notFound();
      const isSysAdmin =
        changes.isSysAdmin ??
        (changes.role === undefined ? current.isSysAdmin : changes.role === 'SYS_ADMIN');
      const switched = isSysAdmin !== current.isSysAdmin;
      if (switched && !isSysAdmin && adminCount <= MIN_SYS_ADMINS) throw lastAdmin();
      if (switched)
        roleChanges.push({ user: current, role: isSysAdmin ? 'sys_admin' : 'not_sys_admin' });

      const roleBefore =
        changes.isSysAdmin === undefined ? accountRole(current) : current.highestRole;
      const placed = classRole !== undefined && classRole !== roleBefore;
      if (placed) {
        const className = await placeUser(tx, id, classRole, ctx.clock());
        if (className !== null) {
          roleChanges.push({ user: current, role: CLASS_ROLE[classRole], className });
        }
      }
      signOut = switched || placed;
      // A new SYS_ADMIN gets a strong password. An app that can't show it (from before slice 49) leaves them the one
      // they have, checked when they next sign in.
      if (switched && isSysAdmin && changes.isSysAdmin !== undefined) {
        generatedPassword = generatePassword(SYS_ADMIN_GENERATED_LENGTH);
      }
      const sealed = changes.profile
        ? resealProfile(ctx.config.profileKeyring, current, changes.profile)
        : {};
      const [row] = await tx
        .update(users)
        .set({
          isSysAdmin,
          ...(placed ? { highestRole: classRole } : {}),
          ...(switched ? { passwordOutdated: false } : {}),
          ...(generatedPassword ? { passwordHash: await hashPassword(generatedPassword) } : {}),
          ...emailSetByAdmin(current, changes.email),
          ...sealed,
          updatedAt: ctx.clock(),
        })
        .where(eq(users.id, id))
        .returning();
      if (!row) throw notFound();
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err, 'users_email_lower_key')) throw emailTaken();
    throw err;
  }
  // New permissions apply from the next sign-in; a promoted SYS_ADMIN must also set up an authenticator.
  if (signOut) await revokeUserSessions(ctx, id);
  const user = await adminView(ctx, updated);
  return {
    user: generatedPassword ? { ...user, generatedPassword } : user,
    changes: roleChanges,
  };
}

/**
 * An email typed by a SYS_ADMIN isn't confirmed: only its owner can do that. The same one sent back, as the user form
 * always does, changes nothing.
 */
function emailSetByAdmin(current: UserRow, email: string | null | undefined) {
  if (email === undefined) return {};
  if (email !== null && sameEmail(email, current.email)) return { email };
  return { email, emailVerifiedAt: null, pendingEmail: null };
}

/** Sets a new password, unlocks a locked account, ends any issued code, and signs the user out everywhere (spec §4.3). */
export async function adminSetPassword(
  ctx: AppContext,
  id: string,
  credentials: Credentials,
): Promise<{ generatedPassword?: string }> {
  const target = await getUser(ctx, id);
  const { password, generated } = resolvePassword(
    credentials,
    target.isSysAdmin ? passwordOwner(ctx, target) : null,
  );
  const passwordHash = await hashPassword(password);
  const now = ctx.clock();
  await ctx.db.transaction(async (tx) => {
    const [row] = await tx
      .update(users)
      .set({
        passwordHash,
        passwordOutdated: false,
        resetPending: false,
        resetRequestedAt: null,
        updatedAt: now,
      })
      .where(eq(users.id, id))
      .returning({ id: users.id });
    if (!row) throw notFound();
    await voidIssuedCodes(tx, id, now);
  });
  await revokeUserSessions(ctx, id);
  return generated ? { generatedPassword: generated } : {};
}

/** Removes another user's authenticator; they set up a new one at next sign-in (D12 recovery). */
export async function adminResetTotp(ctx: AppContext, actorId: string, id: string): Promise<void> {
  if (actorId === id) throw selfAction('reset the authenticator of');
  const [row] = await ctx.db
    .update(users)
    .set({
      totpSecretCt: null,
      totpSecretNonce: null,
      totpEnabledAt: null,
      totpLastStep: null,
      updatedAt: ctx.clock(),
    })
    .where(eq(users.id, id))
    .returning({ id: users.id });
  if (!row) throw notFound();
  await revokeUserSessions(ctx, id);
}

/**
 * Closes the accounts for good (D47) and keeps them: nothing they wrote is removed, and the username stays
 * taken. What could reach them goes: the password, the authenticator, the email and
 * the phone lookup (so no sign-in or reset can find it) and automatic counting; the caller revokes sessions.
 */
async function markDeleted(tx: Tx, ids: readonly string[], now: Date): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await tx
    .update(users)
    .set({
      deletedAt: now,
      passwordHash: null,
      passwordOutdated: false,
      email: null,
      emailVerifiedAt: null,
      pendingEmail: null,
      phoneLookup: null,
      resetPending: false,
      resetRequestedAt: null,
      totpSecretCt: null,
      totpSecretNonce: null,
      totpEnabledAt: null,
      totpLastStep: null,
      totpPendingCt: null,
      totpPendingNonce: null,
      updatedAt: now,
    })
    .where(and(inArray(users.id, [...ids]), isNull(users.deletedAt)))
    .returning({ id: users.id });
  const marked = rows.map((r) => r.id);
  if (marked.length > 0) {
    await tx
      .update(countSettings)
      .set({ autoSubmit: false, updatedAt: now })
      .where(inArray(countSettings.userId, marked));
  }
  return marked;
}

/** Deletes a user (spec §6.5, D47): the account is closed and kept, with everything it wrote. */
export async function adminDeleteUser(ctx: AppContext, actorId: string, id: string): Promise<void> {
  if (actorId === id) throw selfAction('delete');
  await ctx.db.transaction(async (tx) => {
    const adminCount = await lockAdmins(tx);
    const [target] = await tx
      .select({ isSysAdmin: users.isSysAdmin })
      .from(users)
      .where(and(eq(users.id, id), isNull(users.deletedAt)))
      .for('update');
    if (!target) throw notFound();
    if (target.isSysAdmin && adminCount <= MIN_SYS_ADMINS) throw lastAdmin();
    await markDeleted(tx, [id], ctx.clock());
  });
  await revokeUserSessions(ctx, id);
}

/** Batch delete is for NORMAL_USER accounts only (spec §6.5); anything else is reported as skipped. */
export async function adminBatchDelete(
  ctx: AppContext,
  actorId: string,
  ids: readonly string[],
): Promise<{ deleted: string[]; skipped: string[] }> {
  const unique = [...new Set(ids)];
  const deleted = await ctx.db.transaction(async (tx) => {
    const students = await tx
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          inArray(users.id, unique),
          eq(users.highestRole, 'NORMAL_USER'),
          eq(users.isSysAdmin, false),
          ne(users.id, actorId),
        ),
      )
      .for('update');
    return markDeleted(
      tx,
      students.map((s) => s.id),
      ctx.clock(),
    );
  });
  for (const id of deleted) await revokeUserSessions(ctx, id);
  const deletedIds = new Set(deleted);
  return {
    deleted: unique.filter((id) => deletedIds.has(id)),
    skipped: unique.filter((id) => !deletedIds.has(id)),
  };
}

/** Signs a user out of every device (spec §6.5.5 response action). */
export async function adminSignOutAll(ctx: AppContext, id: string): Promise<void> {
  await getUser(ctx, id);
  await revokeUserSessions(ctx, id);
}

/**
 * Locks an account (spec §6.5.5) until a SYS_ADMIN sets a new password or issues a code: signs it out everywhere and
 * ends any code issued before. Not yourself, and never the last SYS_ADMIN who can still sign in.
 */
export async function adminLock(ctx: AppContext, actorId: string, id: string): Promise<void> {
  if (actorId === id) throw selfAction('lock');
  await ctx.db.transaction(async (tx) => {
    await lockAdmins(tx);
    const [target] = await tx
      .select()
      .from(users)
      .where(and(eq(users.id, id), isNull(users.deletedAt)))
      .for('update');
    if (!target) throw notFound();
    if (target.isSysAdmin) {
      const [{ usable } = { usable: 0 }] = await tx
        .select({ usable: count() })
        .from(users)
        .where(
          and(eq(users.isSysAdmin, true), eq(users.resetPending, false), isNull(users.deletedAt)),
        );
      if (usable <= 1 && !target.resetPending) throw lastAdmin();
    }
    await tx
      .update(users)
      .set({ resetPending: true, updatedAt: ctx.clock() })
      .where(eq(users.id, id));
    await voidIssuedCodes(tx, id, ctx.clock());
  });
  await revokeUserSessions(ctx, id);
}
