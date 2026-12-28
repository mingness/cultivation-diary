/**
 * Classes (D53, docs/ARCHITECTURE.md §8.20): who is in which, and managing them. A SYS_ADMIN creates classes and
 * assigns their leaders and TAs; a class's admins add and remove its students. Names are plaintext, like titles.
 *
 * `users.role` is the highest role someone has in any class, kept so by `syncRole` on every change here, so what
 * only needs "runs some class" (session length, the Everyone group, colours) needn't ask about each class.
 */
import { and, asc, eq, gt, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import {
  ErrorCode,
  EVERYONE_CLASS_ID,
  type AdminClass,
  type ClassMember,
  type ClassRole,
  type MyClass,
} from '@diary/shared';
import { randomUUID } from 'node:crypto';
import type { AppContext } from '../context.js';
import type { Db } from '../db/client.js';
import {
  announcements,
  classes,
  classInvites,
  classMembers,
  documents,
  users,
} from '../db/schema.js';
import {
  documentFacts,
  isAdminIn,
  roleIn,
  type Actor,
  type DocumentFacts,
} from '../domain/authz/policy.js';
import { classAdminMayIssue } from '../domain/auth/issued-codes.js';
import type { HighestRole } from '../domain/authz/roles.js';
import { forbidden, HttpError } from '../http-errors.js';
import type { RoleChange } from './activity.js';
import { peopleByIds } from './people.js';
import { revokeUserSessions } from './sessions.js';
import { isUniqueViolation } from './users.js';

type Reader = Pick<Db, 'select'>;
type Writer = Pick<Db, 'select' | 'insert' | 'update' | 'delete'>;

const isArchived = sql<boolean>`${classes.archivedAt} IS NOT NULL`;

const classNotFound = () => new HttpError(404, ErrorCode.NotFound, 'No such class');

export const CLASS_ROLE: Record<HighestRole, ClassRole> = {
  NORMAL_USER: 'student',
  TA: 'ta',
  COURSE_LEADER: 'leader',
};
const RANK: readonly ClassRole[] = ['student', 'ta', 'leader'];
const ROLE_OF: Record<ClassRole, HighestRole> = {
  student: 'NORMAL_USER',
  ta: 'TA',
  leader: 'COURSE_LEADER',
};

// ---------------------------------------------------------------------------------------------------------
// Who is where

async function membershipsOf(db: Reader, userId: string): Promise<Map<string, ClassRole>> {
  const rows = await db
    .select({ classId: classMembers.classId, role: classMembers.role })
    .from(classMembers)
    .where(eq(classMembers.userId, userId));
  return new Map(rows.map((r) => [r.classId, r.role]));
}

/** The user as the permission rules see them. */
export async function actorFor(
  db: Reader,
  user: { readonly id: string; readonly highestRole: HighestRole; readonly isSysAdmin: boolean },
): Promise<Actor> {
  const { id, highestRole: role, isSysAdmin } = user;
  return { id, role, isSysAdmin, classes: await membershipsOf(db, id) };
}

/** The classes whose Community tabs the actor has, Everyone last. */
export function placesOf(actor: Actor): string[] {
  return [...actor.classes.keys(), EVERYONE_CLASS_ID];
}

/** The actor's classes by name, then Everyone: Community's tabs, and (`archived`) its Archive. */
export async function myClasses(ctx: AppContext, actor: Actor): Promise<MyClass[]> {
  const rows = await ctx.db
    .select({ id: classes.id, name: classes.name, archived: isArchived })
    .from(classes)
    .orderBy(asc(sql`lower(${classes.name})`));
  return rows
    .flatMap((row) => {
      const role = roleIn(actor, row.id);
      return role ? [{ ...row, everyone: row.id === EVERYONE_CLASS_ID, role }] : [];
    })
    .sort((a, b) => Number(a.everyone) - Number(b.everyone));
}

/**
 * Whether anyone reads what this person newly sends to "my leaders": another live account leads a class of theirs
 * that isn't archived. A TA doesn't count, since they never see such an entry (`taReaches`).
 */
export async function hasLeaders(db: Reader, userId: string): Promise<boolean> {
  const mine = db
    .select({ id: classMembers.classId })
    .from(classMembers)
    .innerJoin(classes, eq(classes.id, classMembers.classId))
    .where(and(eq(classMembers.userId, userId), isNull(classes.archivedAt)));
  const [leader] = await db
    .select({ id: users.id })
    .from(classMembers)
    .innerJoin(users, eq(users.id, classMembers.userId))
    .where(
      and(
        inArray(classMembers.classId, mine),
        eq(classMembers.role, 'leader'),
        ne(users.id, userId),
        isNull(users.deletedAt),
      ),
    )
    .limit(1);
  return leader !== undefined;
}

/**
 * The class a request is about, for a diary member: the one asked for, 404 unless they are in it. Left out, it
 * is their only class that isn't archived (or Everyone if they have none), so a page opened before classes existed
 * keeps working; with several it must be given.
 */
export async function classFor(db: Reader, userId: string, asked?: string): Promise<string> {
  if (asked === EVERYONE_CLASS_ID) return asked;
  const mine = await membershipsOf(db, userId);
  if (asked !== undefined) {
    if (!mine.has(asked)) throw classNotFound();
    return asked;
  }
  const archived = await db
    .select({ id: classes.id })
    .from(classes)
    .where(isNotNull(classes.archivedAt));
  for (const { id } of archived) mine.delete(id);
  if (mine.size > 1) {
    throw new HttpError(400, ErrorCode.ValidationFailed, 'Say which class: you are in several');
  }
  return [...mine.keys()][0] ?? EVERYONE_CLASS_ID;
}

/** `classFor`, for posting something new there: 409 class_archived once the class is archived. */
export async function classToPostIn(db: Reader, userId: string, asked?: string): Promise<string> {
  const id = await classFor(db, userId, asked);
  const [row] = await db.select({ archived: isArchived }).from(classes).where(eq(classes.id, id));
  if (row?.archived) {
    throw new HttpError(
      409,
      ErrorCode.ClassArchived,
      'This class is archived: nothing new is posted',
    );
  }
  return id;
}

/** An entry's facts for the permission rules, with its author's classes (`byMemberOf` in leader.ts is the same in SQL). */
export async function loadFacts(
  db: Reader,
  row: Omit<Parameters<typeof documentFacts>[0], 'ownerClasses'>,
): Promise<DocumentFacts> {
  const { firstSubmittedAt } = row;
  const found = await db
    .select({ id: classes.id })
    .from(classMembers)
    .innerJoin(classes, eq(classes.id, classMembers.classId))
    .where(
      and(
        eq(classMembers.userId, row.ownerId),
        or(
          isNull(classes.archivedAt),
          firstSubmittedAt ? gt(classes.archivedAt, firstSubmittedAt) : undefined,
        ),
      ),
    );
  return documentFacts({ ...row, ownerClasses: found.map((c) => c.id) });
}

// ---------------------------------------------------------------------------------------------------------
// Roles

/** Sets `users.role` to the highest role the user has in any class; true if that changed it. */
async function syncRole(tx: Writer, userId: string, now: Date): Promise<boolean> {
  const roles = [...(await membershipsOf(tx, userId)).values()];
  const highest = roles.reduce<ClassRole>(
    (best, role) => (RANK.indexOf(role) > RANK.indexOf(best) ? role : best),
    'student',
  );
  const changed = await tx
    .update(users)
    .set({ highestRole: ROLE_OF[highest], updatedAt: now })
    .where(and(eq(users.id, userId), ne(users.highestRole, ROLE_OF[highest])))
    .returning({ id: users.id });
  return changed.length > 0;
}

async function putMember(
  tx: Writer,
  classId: string,
  userId: string,
  role: ClassRole,
  joinedAt: Date,
  /** The class admin adding them; null for a SYS_ADMIN, who also vouches for someone already there. */
  addedBy: string | null,
): Promise<void> {
  await tx
    .insert(classMembers)
    .values({ classId, userId, role, joinedAt, addedBy })
    .onConflictDoUpdate({
      target: [classMembers.classId, classMembers.userId],
      set: { role, ...(addedBy === null ? { addedBy } : {}) },
    });
}

/**
 * Gives an account a role from the SYS_ADMIN's user form: in `classId` if given, else in the user's one class, or
 * the only class there is. A role in one of several is set on that class's page. A student needs no class: they
 * still have Everyone. Answers the class's name, or null when nothing changed.
 */
export async function placeUser(
  tx: Writer,
  userId: string,
  role: HighestRole,
  now: Date,
  classId?: string,
): Promise<string | null> {
  const target = CLASS_ROLE[role];
  const mine = await membershipsOf(tx, userId);
  let place = classId;
  if (place === undefined && mine.size === 1) place = [...mine.keys()][0];
  const all = await tx
    .select({ id: classes.id, name: classes.name, archived: isArchived })
    .from(classes);
  const real = all.filter((c) => c.id !== EVERYONE_CLASS_ID);
  const open = real.filter((c) => !c.archived);
  if (place === undefined && mine.size === 0 && open.length === 1) place = open[0]?.id;
  if (place === undefined) {
    const highest = Math.max(0, ...[...mine.values()].map((r) => RANK.indexOf(r)));
    if (RANK[highest] === target) return null;
    throw new HttpError(400, ErrorCode.ValidationFailed, 'Set the role in one of the classes');
  }
  const chosen = real.find((c) => c.id === place);
  if (!chosen) throw classNotFound();
  await putMember(tx, chosen.id, userId, target, now, null);
  return mine.get(chosen.id) === target ? null : chosen.name;
}

// ---------------------------------------------------------------------------------------------------------
// Managing classes

/** Every class but Everyone, by name, with how many live members of each role it has. */
export async function listClasses(ctx: AppContext): Promise<AdminClass[]> {
  const n = (role: ClassRole) =>
    sql<number>`(count(${users.id}) FILTER (WHERE ${classMembers.role} = ${role}))::int`;
  return ctx.db
    .select({
      id: classes.id,
      name: classes.name,
      archived: isArchived,
      leaders: n('leader'),
      tas: n('ta'),
      students: n('student'),
    })
    .from(classes)
    .leftJoin(classMembers, eq(classMembers.classId, classes.id))
    .leftJoin(users, and(eq(users.id, classMembers.userId), sql`${users.deletedAt} IS NULL`))
    .where(ne(classes.id, EVERYONE_CLASS_ID))
    .groupBy(classes.id)
    .orderBy(asc(sql`lower(${classes.name})`));
}

const nameTaken = () =>
  new HttpError(409, ErrorCode.ClassNameTaken, 'Another class already has this name');

export async function createClass(ctx: AppContext, name: string): Promise<AdminClass> {
  const id = randomUUID();
  try {
    await ctx.db.insert(classes).values({ id, name, createdAt: ctx.clock() });
  } catch (err) {
    if (isUniqueViolation(err, 'classes_name_lower_key')) throw nameTaken();
    throw err;
  }
  return { id, name, archived: false, leaders: 0, tas: 0, students: 0 };
}

export async function renameClass(ctx: AppContext, id: string, name: string): Promise<void> {
  // Everyone's name is the app's own, in each reader's language.
  if (id === EVERYONE_CLASS_ID) throw classNotFound();
  try {
    const [row] = await ctx.db
      .update(classes)
      .set({ name })
      .where(eq(classes.id, id))
      .returning({ id: classes.id });
    if (!row) throw classNotFound();
  } catch (err) {
    if (isUniqueViolation(err, 'classes_name_lower_key')) throw nameTaken();
    throw err;
  }
}

/**
 * Archives a class, or brings it back. Its members keep their roles, and go on reading what is there. Archiving closes its
 * invite link (D55).
 */
export async function archiveClass(ctx: AppContext, id: string, archived: boolean): Promise<void> {
  if (id === EVERYONE_CLASS_ID) throw classNotFound();
  const now = ctx.clock();
  await ctx.db.transaction(async (tx) => {
    const [row] = await tx
      .update(classes)
      .set({ archivedAt: archived ? sql`coalesce(${classes.archivedAt}, ${now})` : null })
      .where(eq(classes.id, id))
      .returning({ id: classes.id });
    if (!row) throw classNotFound();
    if (!archived) return;
    await tx
      .update(classInvites)
      .set({ closedAt: now })
      .where(and(eq(classInvites.classId, id), isNull(classInvites.closedAt)));
  });
}

/**
 * Deletes a class made by mistake. Only an empty one: 409 class_not_empty if anyone has written anything there,
 * drafts included, since that is theirs; such a class is archived instead. Members' roles there go with it.
 */
export async function deleteClass(ctx: AppContext, id: string): Promise<RoleChange[]> {
  if (id === EVERYONE_CLASS_ID) throw classNotFound();
  const { signOut, changes } = await ctx.db.transaction(async (tx) => {
    // The lock also holds back anyone posting there meanwhile (their row's foreign key needs the class).
    const [row] = await tx
      .select({ id: classes.id, name: classes.name })
      .from(classes)
      .where(eq(classes.id, id))
      .for('update');
    if (!row) throw classNotFound();
    const [entry] = await tx
      .select({ id: documents.id })
      .from(documents)
      .where(eq(documents.classId, id))
      .limit(1);
    const [announcement] = await tx
      .select({ id: announcements.id })
      .from(announcements)
      .where(eq(announcements.classId, id))
      .limit(1);
    if (entry || announcement) {
      throw new HttpError(409, ErrorCode.ClassNotEmpty, 'Something is written there; archive it');
    }
    const members = await tx
      .delete(classMembers)
      .where(eq(classMembers.classId, id))
      .returning({ userId: classMembers.userId });
    await tx.delete(classes).where(eq(classes.id, id));
    const signOut: string[] = [];
    for (const { userId } of members) {
      if (await syncRole(tx, userId, ctx.clock())) signOut.push(userId);
    }
    const left = await tx
      .select({ id: users.id, username: users.username })
      .from(users)
      .where(
        inArray(
          users.id,
          members.map((m) => m.userId),
        ),
      );
    const changes = left.map((user) => ({ user, role: 'none' as const, className: row.name }));
    return { signOut, changes };
  });
  for (const userId of signOut) await revokeUserSessions(ctx, userId);
  return changes;
}

/** The class, for someone who manages its members: a SYS_ADMIN, or one of its admins. 404 otherwise. */
export async function managedClass(db: Reader, actor: Actor, id: string) {
  const [row] = await db
    .select({ id: classes.id, name: classes.name, archived: isArchived })
    .from(classes)
    .where(and(eq(classes.id, id), ne(classes.id, EVERYONE_CLASS_ID)));
  if (!row || (!actor.isSysAdmin && !isAdminIn(actor, id))) throw classNotFound();
  return row;
}

/** A class's live members: leaders, TAs, then students, by name. */
export async function classMembersOf(ctx: AppContext, actor: Actor, id: string) {
  const row = await managedClass(ctx.db, actor, id);
  const found = await ctx.db
    .select({
      userId: classMembers.userId,
      role: classMembers.role,
      joinedAt: classMembers.joinedAt,
      inviteId: classMembers.inviteId,
      addedBy: classMembers.addedBy,
      highestRole: users.highestRole,
      isSysAdmin: users.isSysAdmin,
      resetPending: users.resetPending,
      resetRequestedAt: users.resetRequestedAt,
      emailVerifiedAt: users.emailVerifiedAt,
    })
    .from(classMembers)
    .innerJoin(users, eq(users.id, classMembers.userId))
    .where(and(eq(classMembers.classId, id), sql`${users.deletedAt} IS NULL`));
  const people = await peopleByIds(
    ctx,
    found.map((m) => m.userId),
  );
  const members: ClassMember[] = found.flatMap((m) => {
    const person = people.get(m.userId);
    if (!person) return [];
    const { role, joinedAt, inviteId } = m;
    const canIssueCode = classAdminMayIssue(m, m);
    return [
      {
        person,
        city: person.city,
        role,
        joinedAt: joinedAt.toISOString(),
        byLink: inviteId !== null,
        canIssueCode,
        helpRequested: canIssueCode && m.resetRequestedAt !== null,
      },
    ];
  });
  members.sort(
    (a, b) =>
      RANK.indexOf(b.role) - RANK.indexOf(a.role) || a.person.name.localeCompare(b.person.name),
  );
  return { ...row, members };
}

/**
 * Adds an account by exact username, or changes a member's role. Class admins only add students: naming a leader
 * or TA, or changing one, is a SYS_ADMIN's. A changed highest role signs the person out, as any role change does.
 */
export async function addMember(
  ctx: AppContext,
  actor: Actor,
  classId: string,
  input: { username: string; role: ClassRole },
): Promise<{ userId: string; changes: RoleChange[] }> {
  const { name: className } = await managedClass(ctx.db, actor, classId);
  const admin = actor.isSysAdmin;
  if (!admin && input.role !== 'student') throw forbidden();
  const result = await ctx.db.transaction(async (tx) => {
    const [user] = await tx
      .select({ id: users.id, username: users.username })
      .from(users)
      .where(
        and(
          sql`lower(${users.username}) = lower(${input.username})`,
          sql`${users.deletedAt} IS NULL`,
        ),
      )
      .for('update');
    if (!user) throw new HttpError(404, ErrorCode.NotFound, 'No such user');
    const current = (await membershipsOf(tx, user.id)).get(classId);
    if (current !== undefined && current !== input.role && !admin) {
      throw new HttpError(409, ErrorCode.AlreadyMember, 'Already in the class with another role');
    }
    const now = ctx.clock();
    await putMember(tx, classId, user.id, input.role, now, admin ? null : actor.id);
    const changes = current === input.role ? [] : [{ user, role: input.role, className }];
    return { userId: user.id, changes, roleChanged: await syncRole(tx, user.id, now) };
  });
  const { userId, changes } = result;
  if (result.roleChanged) await revokeUserSessions(ctx, userId);
  return { userId, changes };
}

/**
 * Takes someone out of a class. Class admins may only take out students. What they shared with the class stays
 * there; what they sent to leaders is no longer read by this class's.
 */
export async function removeMember(
  ctx: AppContext,
  actor: Actor,
  classId: string,
  userId: string,
): Promise<RoleChange[]> {
  const { name: className } = await managedClass(ctx.db, actor, classId);
  const { user, roleChanged } = await ctx.db.transaction(async (tx) => {
    const [user] = await tx
      .select({ id: users.id, username: users.username })
      .from(users)
      .where(eq(users.id, userId))
      .for('update');
    const role = (await membershipsOf(tx, userId)).get(classId);
    if (!user || role === undefined)
      throw new HttpError(404, ErrorCode.NotFound, 'Not in this class');
    if (role !== 'student' && !actor.isSysAdmin) throw forbidden();
    await tx
      .delete(classMembers)
      .where(and(eq(classMembers.classId, classId), eq(classMembers.userId, userId)));
    return { user, roleChanged: await syncRole(tx, userId, ctx.clock()) };
  });
  if (roleChanged) await revokeUserSessions(ctx, userId);
  return [{ user, role: 'none', className }];
}
