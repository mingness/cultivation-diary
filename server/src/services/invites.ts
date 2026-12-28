/**
 * Joining a class by invite link (D55, spec §4.5, docs/ARCHITECTURE.md §8.21). A class has one open link at a time, for as
 * many people as its maker says. Whoever has it joins as a student: with the account they are signed in to, or by an
 * emailed code, which also makes the account of someone new.
 */
import { randomUUID } from 'node:crypto';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import QRCode from 'qrcode';
import {
  ErrorCode,
  INVITE_DAYS,
  type ClassInviteResponse,
  type JoinPreview,
  type Profile,
} from '@diary/shared';
import type { AppContext } from '../context.js';
import type { Db } from '../db/client.js';
import { classes, classInvites, classMembers, signInCodes, users } from '../db/schema.js';
import { hashAddress, sameHash } from '../domain/auth/email-codes.js';
import { inviteCode, isJoinProof, joinProof, readInviteCode } from '../domain/auth/invites.js';
import { generateUsername } from '../domain/auth/usernames.js';
import type { Actor } from '../domain/authz/policy.js';
import { HttpError } from '../http-errors.js';
import type { RoleChange } from './activity.js';
import { managedClass } from './classes.js';
import {
  codeInvalid,
  countRequest,
  issue,
  mayUseEmailCode,
  requireEarlierRequest,
  useCode,
  type CodeRequest,
  type CodeThrottles,
} from './email-codes.js';
import { EMPTY_PROFILE, sealProfile } from './profiles.js';
import { findUserByEmail, isUniqueViolation, type UserRow } from './users.js';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type InviteRow = typeof classInvites.$inferSelect;

const DAY = 24 * 60 * 60 * 1000;
/** How long someone new has for their name and city after entering the code. */
const PROOF_MS = 30 * 60 * 1000;

const inviteClosed = () =>
  new HttpError(410, ErrorCode.InviteClosed, 'This invite link no longer works');
const inviteFull = () => new HttpError(409, ErrorCode.InviteFull, 'This invite link is full');

// ---------------------------------------------------------------------------------------------------------
// Managing a class's link (its leaders and TAs, and SYS_ADMINs)

const openInviteOf = (ctx: AppContext, classId: string) =>
  and(
    eq(classInvites.classId, classId),
    isNull(classInvites.closedAt),
    gt(classInvites.expiresAt, ctx.clock()),
  );

/** The class's open link, as a QR code too, for the app open at `origin`. */
export async function inviteOf(
  ctx: AppContext,
  actor: Actor,
  classId: string,
  origin: string,
): Promise<ClassInviteResponse> {
  await managedClass(ctx.db, actor, classId);
  const [row] = await ctx.db.select().from(classInvites).where(openInviteOf(ctx, classId));
  if (!row) return { invite: null };
  const url = `${new URL(origin).origin}/join#${inviteCode(ctx.config.sessionSecret, row.id)}`;
  return {
    invite: {
      url,
      qr: await QRCode.toDataURL(url, { width: 1024, margin: 4 }),
      places: row.places,
      joined: row.joined,
      expiresAt: row.expiresAt.toISOString(),
    },
  };
}

/** Makes a link, closing the one before it. */
export async function createInvite(
  ctx: AppContext,
  actor: Actor,
  classId: string,
  places: number,
): Promise<{ id: string }> {
  await managedClass(ctx.db, actor, classId);
  const id = randomUUID();
  const now = ctx.clock();
  await ctx.db.transaction(async (tx) => {
    // The lock makes simultaneous new links, and archiving, take turns.
    const [row] = await tx
      .select({ archivedAt: classes.archivedAt })
      .from(classes)
      .where(eq(classes.id, classId))
      .for('no key update');
    if (!row) throw new HttpError(404, ErrorCode.NotFound, 'No such class');
    if (row.archivedAt) {
      throw new HttpError(409, ErrorCode.ClassArchived, 'Nobody joins an archived class');
    }
    await tx
      .update(classInvites)
      .set({ closedAt: now })
      .where(and(eq(classInvites.classId, classId), isNull(classInvites.closedAt)));
    await tx.insert(classInvites).values({
      id,
      classId,
      createdBy: actor.id,
      places,
      createdAt: now,
      expiresAt: new Date(now.getTime() + INVITE_DAYS * DAY),
    });
  });
  return { id };
}

/** Changes how many people can join with the open link. Fewer than have joined already only makes it full. */
export async function setInvitePlaces(
  ctx: AppContext,
  actor: Actor,
  classId: string,
  places: number,
): Promise<void> {
  await managedClass(ctx.db, actor, classId);
  const [row] = await ctx.db
    .update(classInvites)
    .set({ places })
    .where(openInviteOf(ctx, classId))
    .returning({ id: classInvites.id });
  if (!row) throw inviteClosed();
}

/** Closes the open link at once; fine when there is none. */
export async function closeInvite(ctx: AppContext, actor: Actor, classId: string): Promise<void> {
  await managedClass(ctx.db, actor, classId);
  await ctx.db
    .update(classInvites)
    .set({ closedAt: ctx.clock() })
    .where(and(eq(classInvites.classId, classId), isNull(classInvites.closedAt)));
}

// ---------------------------------------------------------------------------------------------------------
// Joining

const isOpen = (ctx: AppContext, row: InviteRow): boolean =>
  row.closedAt === null && row.expiresAt > ctx.clock();

/** The open invite a link's code is for; `invite_closed` for any other, without saying why. */
async function findInvite(ctx: AppContext, code: string) {
  const id = readInviteCode(ctx.config.sessionSecret, code);
  if (id === null) throw inviteClosed();
  const [found] = await ctx.db
    .select({ invite: classInvites, className: classes.name })
    .from(classInvites)
    .innerJoin(classes, eq(classes.id, classInvites.classId))
    .where(eq(classInvites.id, id));
  if (!found || !isOpen(ctx, found.invite)) throw inviteClosed();
  return found;
}

/** The same, with a place left. Joining checks again, with the row locked. */
async function findPlace(ctx: AppContext, code: string): Promise<InviteRow> {
  const { invite } = await findInvite(ctx, code);
  if (invite.joined >= invite.places) throw inviteFull();
  return invite;
}

/** What the page shows first. */
export async function previewInvite(
  ctx: AppContext,
  code: string,
  actor: Actor | null,
): Promise<JoinPreview> {
  const { invite, className } = await findInvite(ctx, code);
  return {
    classId: invite.classId,
    className,
    full: invite.joined >= invite.places,
    member: actor?.classes.has(invite.classId) ?? false,
  };
}

/**
 * Puts someone in the class as a student and counts them. Someone already in it keeps their role and takes no place.
 * The lock on the invite makes simultaneous joins take turns, so no more get in than it allows. A student's place never
 * raises `users.role`, so there is nothing to sync.
 */
async function joinClass(
  ctx: AppContext,
  tx: Tx,
  { id: inviteId, classId }: Pick<InviteRow, 'id' | 'classId'>,
  user: Pick<UserRow, 'id' | 'username'>,
): Promise<RoleChange[]> {
  // The class before its invite, as deleting a class locks them.
  const [place] = await tx
    .select({ name: classes.name })
    .from(classes)
    .where(eq(classes.id, classId))
    .for('key share');
  const [invite] = await tx
    .select()
    .from(classInvites)
    .where(eq(classInvites.id, inviteId))
    .for('update');
  if (!place || !invite || !isOpen(ctx, invite)) throw inviteClosed();
  const added = await tx
    .insert(classMembers)
    .values({
      classId: invite.classId,
      userId: user.id,
      role: 'student',
      joinedAt: ctx.clock(),
      inviteId,
    })
    .onConflictDoNothing()
    .returning({ userId: classMembers.userId });
  if (added.length === 0) return [];
  if (invite.joined >= invite.places) throw inviteFull();
  await tx
    .update(classInvites)
    .set({ joined: sql`${classInvites.joined} + 1` })
    .where(eq(classInvites.id, inviteId));
  return [{ user, role: 'student', className: place.name }];
}

/** Someone with an account joins, signed in or by a code just entered. */
export async function joinAs(
  ctx: AppContext,
  code: string,
  user: Pick<UserRow, 'id' | 'username'>,
): Promise<RoleChange[]> {
  const { invite } = await findInvite(ctx, code);
  return ctx.db.transaction((tx) => joinClass(ctx, tx, invite, user));
}

/**
 * Emails a code to whoever is joining. The answer is the same whether or not they have an account; one that can't sign in
 * by code (a SYS_ADMIN's, or one whose email was never confirmed) gets no email.
 */
export async function requestJoinCode(
  ctx: AppContext,
  throttles: CodeThrottles,
  code: string,
  request: CodeRequest,
): Promise<{ id: string }> {
  const invite = await findPlace(ctx, code);
  const address = await countRequest(ctx, throttles, request, invite);
  const user = await findUserByEmail(ctx, request.email);
  const send = user === null || mayUseEmailCode(user);
  return issue(ctx, 'join', user?.id ?? null, address, request, send);
}

/** "Send again": the earlier request, for the same address, stands in for a CAPTCHA. */
export async function resendJoinCode(
  ctx: AppContext,
  throttles: CodeThrottles,
  code: string,
  id: string,
  request: CodeRequest,
): Promise<{ id: string }> {
  await requireEarlierRequest(ctx, 'join', id, request.email);
  return requestJoinCode(ctx, throttles, code, request);
}

/**
 * Checks the emailed code. Someone with an account joins with it, and is returned to be signed in; someone new gets a proof
 * to send back with their name and city (`joinAsNew`), and nothing about them is kept until then.
 */
export async function enterJoinCode(
  ctx: AppContext,
  throttles: CodeThrottles,
  code: string,
  entry: { id: string; code: string; email: string },
): Promise<{ user: UserRow; changes: RoleChange[] } | { proof: string }> {
  // First, so a link closed meanwhile is what they hear of, and the code isn't used up.
  const { invite } = await findInvite(ctx, code);
  const { row } = await useCode(ctx, throttles, 'join', entry);
  if (!row || !sameHash(row.addressHash, hashAddress(ctx.config.sessionSecret, entry.email))) {
    throw codeInvalid();
  }
  const user = await findUserByEmail(ctx, entry.email);
  if (!user) {
    if (invite.joined >= invite.places) throw inviteFull();
    return { proof: joinProof(ctx.config.sessionSecret, row.id) };
  }
  // Asked again now: since it was sent, the account may have been locked or made a SYS_ADMIN.
  if (!mayUseEmailCode(user)) throw codeInvalid();
  return ctx.db.transaction(async (tx) => {
    const emailVerifiedAt = user.emailVerifiedAt ?? ctx.clock();
    await tx.update(users).set({ emailVerifiedAt }).where(eq(users.id, user.id));
    return {
      user: { ...user, emailVerifiedAt },
      changes: await joinClass(ctx, tx, invite, user),
    };
  });
}

/**
 * Makes the account of someone new, in the class: the email they proved is theirs, their name and city, and no password.
 * The proof works once, since the code it is for goes with it.
 */
export async function joinAsNew(
  ctx: AppContext,
  code: string,
  proven: { id: string; proof: string; email: string },
  details: Pick<Profile, 'name' | 'city'>,
): Promise<{ user: UserRow; changes: RoleChange[] }> {
  const { invite } = await findInvite(ctx, code);
  if (!isJoinProof(ctx.config.sessionSecret, proven.id, proven.proof)) throw codeInvalid();
  for (let attempt = 1; ; attempt++) {
    try {
      return await ctx.db.transaction((tx) => createMember(ctx, tx, invite, proven, details));
    } catch (err) {
      if (isUniqueViolation(err, 'users_email_lower_key')) {
        throw new HttpError(409, ErrorCode.EmailTaken, 'Email already in use');
      }
      // The random username is taken: rare, with about 890 million to choose from.
      if (!isUniqueViolation(err, 'users_username_lower_key') || attempt >= 5) throw err;
    }
  }
}

async function createMember(
  ctx: AppContext,
  tx: Tx,
  invite: InviteRow,
  proven: { id: string; email: string },
  details: Pick<Profile, 'name' | 'city'>,
): Promise<{ user: UserRow; changes: RoleChange[] }> {
  const now = ctx.clock();
  const [used] = await tx
    .delete(signInCodes)
    .where(
      and(
        eq(signInCodes.id, proven.id),
        eq(signInCodes.kind, 'join'),
        gt(signInCodes.usedAt, new Date(now.getTime() - PROOF_MS)),
      ),
    )
    .returning({ addressHash: signInCodes.addressHash });
  if (!used || !sameHash(used.addressHash, hashAddress(ctx.config.sessionSecret, proven.email))) {
    throw codeInvalid();
  }
  const id = randomUUID();
  const [user] = await tx
    .insert(users)
    .values({
      id,
      username: generateUsername(),
      email: proven.email.trim(),
      emailVerifiedAt: now,
      highestRole: 'NORMAL_USER',
      ...sealProfile(ctx.config.profileKeyring, id, { ...EMPTY_PROFILE, ...details }),
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  if (!user) throw new Error('insert returned no row');
  return { user, changes: await joinClass(ctx, tx, invite, user) };
}
