/**
 * Course announcements (公告, spec §6.7, docs/ARCHITECTURE.md §8.12, D32). A leader writes a draft (only they
 * see it) and publishes it to the class; diary members read it and reply (replies.ts). Bodies are sanitised
 * like entries, sealed with the announcement's own DEK and bound to its ID. Titles are plaintext.
 *
 * Unread state: an announcement is unread for a member who hasn't opened it since it was published, or who
 * has replies from others since they last opened it. Announcements published before the member's account
 * existed don't count as unread (a new student isn't greeted by a badge for every old notice), though their
 * later replies do.
 */
import { randomUUID } from 'node:crypto';
import { and, desc, eq, gte, inArray, isNull, lt, not, or, sql, type SQL } from 'drizzle-orm';
import {
  ENTRY_LIMITS,
  ErrorCode,
  EVERYONE_CLASS_ID,
  type ActivityKind,
  type AnnouncementSummary,
  type MyHomeworkResponse,
  type AnnouncementView,
  type DownloadAnnouncement,
} from '@diary/shared';
import type { AppContext } from '../../../context.js';
import {
  announcementReads,
  announcements,
  classMembers,
  documents,
  users,
} from '../../../db/schema.js';
import {
  AnnouncementAction,
  canOnAnnouncement,
  canReadAnnouncement,
  Capability,
  hasCapability,
  isAdminIn,
  type Actor,
} from '../../../domain/authz/policy.js';
import { openText, sealText } from '../../../domain/crypto/aead.js';
import { fieldAad } from '../../../domain/crypto/contexts.js';
import { classFor, classToPostIn, placesOf } from '../../classes.js';
import { monthSpan, todayOf } from '../../day.js';
import { inspectBody } from '../../../domain/diary/sanitize.js';
import { forbidden, HttpError } from '../../../http-errors.js';
import { peopleByIds } from '../../people.js';
import { checkSize } from '../documents.js';
import { announcementKey, newAnnouncementKey } from '../keys.js';
import { consumeDaily, LimitReachedError, type Elevated } from '../usage.js';
import {
  announcementNotFound,
  factsOf,
  loadRow,
  markRead,
  type AnnouncementRow,
} from './common.js';
import { repliesFor } from './replies.js';

/** What a write returns: the announcement, and the activity for the route to record once committed. */
export interface AnnouncementWritten {
  readonly announcement: AnnouncementView;
  readonly activity: ActivityKind | null;
  readonly elevated: Elevated | null;
}

export function openBody(dek: Buffer, row: AnnouncementRow): string {
  return openText(
    dek,
    { ciphertext: row.bodyCt, nonce: row.bodyNonce },
    fieldAad.announcementBody(row.id),
  );
}

// ---------------------------------------------------------------------------------------------------------
// Reading

/**
 * The outer row's columns, spelt out: inside a correlated subquery Drizzle writes a column as plain "id",
 * which would bind to the subquery's own table.
 */
const A = {
  id: sql.raw('"announcements"."id"'),
  authorId: sql.raw('"announcements"."author_id"'),
  classId: sql.raw('"announcements"."class_id"'),
};

/** A live account (`u`) of the announcement's class other than its author; Everyone holds them all (D53). */
const AUDIENCE = sql`(u.deleted_at IS NULL
  AND u.id IS DISTINCT FROM ${A.authorId}
  AND (${A.classId} = ${EVERYONE_CLASS_ID} OR EXISTS (
    SELECT 1 FROM class_members m WHERE m.class_id = ${A.classId} AND m.user_id = u.id)))`;

/** When the actor joined the class (or the app, for Everyone): announcements from before aren't unread for them. */
const joinedAt = (actorId: string) =>
  sql`coalesce(
    (SELECT m.joined_at FROM class_members m WHERE m.class_id = ${A.classId} AND m.user_id = ${actorId}),
    (SELECT u.created_at FROM users u WHERE u.id = ${actorId}))`;

const lastReadAt = (actorId: string) => sql`(
  SELECT ar.last_read_at FROM announcement_reads ar
   WHERE ar.announcement_id = ${A.id} AND ar.user_id = ${actorId})`;

/**
 * True when the actor should see the announcement as unread (see the module comment). Drafts never are.
 * The SQL also drives the badge count, so the two always agree.
 */
function unreadCondition(actorId: string): SQL {
  return sql`(${announcements.state} = 'published' AND (
    (${lastReadAt(actorId)} IS NULL AND ${announcements.publishedAt} > ${joinedAt(actorId)})
    OR EXISTS (
      SELECT 1 FROM announcement_replies r
       WHERE r.announcement_id = ${A.id}
         AND r.author_id <> ${actorId}
         AND r.created_at > coalesce(${lastReadAt(actorId)}, ${joinedAt(actorId)}))))`;
}

/** The actor's own responses to these homework prompts (D41), by prompt. Only ever their own. */
async function myResponses(
  ctx: AppContext,
  actor: Actor,
  promptIds: readonly string[],
): Promise<Map<string, MyHomeworkResponse>> {
  if (promptIds.length === 0) return new Map();
  const rows = await ctx.db
    .select({
      id: documents.id,
      homeworkId: documents.homeworkId,
      firstSubmittedAt: documents.firstSubmittedAt,
      access: documents.access,
    })
    .from(documents)
    .where(and(eq(documents.ownerId, actor.id), inArray(documents.homeworkId, [...promptIds])));
  return new Map(
    rows.flatMap((r) =>
      r.homeworkId
        ? [
            [
              r.homeworkId,
              {
                documentId: r.id,
                audience: !r.firstSubmittedAt
                  ? ('me' as const)
                  : r.access === 'private'
                    ? ('admins' as const)
                    : ('class' as const),
              },
            ],
          ]
        : [],
    ),
  );
}

/** Summaries of the announcements matching `where`, in `orderBy` order, as `actor` sees them. */
async function summaries(
  ctx: AppContext,
  actor: Actor,
  where: SQL | undefined,
  orderBy: SQL[],
): Promise<AnnouncementSummary[]> {
  const rows = await ctx.db
    .select({
      id: announcements.id,
      classId: announcements.classId,
      title: announcements.title,
      state: announcements.state,
      authorId: announcements.authorId,
      publishedAt: announcements.publishedAt,
      editedAt: announcements.editedAt,
      pinned: announcements.pinned,
      kind: announcements.kind,
      dueOn: announcements.dueOn,
      sharedResponses: sql<number>`(
        SELECT count(*)::int FROM documents d
         WHERE d.homework_id = ${A.id} AND d.access IN ('course', 'everyone'))`,
      replyCount: sql<number>`(
        SELECT count(*)::int FROM announcement_replies r WHERE r.announcement_id = ${A.id})`,
      unread: sql<boolean>`${unreadCondition(actor.id)}`,
      // The diary members other than the author who have opened it (never who: D14's spirit). Deleted
      // accounts (D47) are no longer of the class, so count neither way.
      seenRead: sql<number>`(
        SELECT count(*)::int FROM announcement_reads ar JOIN users u ON u.id = ar.user_id
         WHERE ar.announcement_id = ${A.id} AND ${AUDIENCE})`,
      seenOf: sql<number>`(
        SELECT count(*)::int FROM users u WHERE ${AUDIENCE})`,
    })
    .from(announcements)
    .where(where)
    .orderBy(...orderBy);
  const authors = await peopleByIds(
    ctx,
    rows.flatMap((r) => (r.authorId ? [r.authorId] : [])),
  );
  const mine = await myResponses(
    ctx,
    actor,
    rows.filter((r) => r.kind === 'homework').map((r) => r.id),
  );
  return rows.map((r) => ({
    id: r.id,
    classId: r.classId,
    title: r.title,
    state: r.state,
    authorName: (r.authorId && authors.get(r.authorId)?.name) ?? null,
    authorTa: r.authorId ? (authors.get(r.authorId)?.ta ?? false) : false,
    authorFormer: r.authorId ? (authors.get(r.authorId)?.former ?? true) : true,
    mine: r.authorId === actor.id,
    publishedAt: r.publishedAt?.toISOString() ?? null,
    editedAt: r.editedAt?.toISOString() ?? null,
    pinned: r.pinned,
    kind: r.kind,
    dueOn: r.dueOn,
    myResponse: mine.get(r.id) ?? null,
    sharedResponses: r.kind === 'homework' ? r.sharedResponses : 0,
    replyCount: r.replyCount,
    unread: r.unread,
    ...(isAdminIn(actor, r.classId) && r.state === 'published'
      ? { seenBy: { read: r.seenRead, of: r.seenOf } }
      : {}),
  }));
}

/**
 * Pinned and still current: a homework prompt leaves the pinned section once its due date has passed (D41),
 * and is then listed in its month like any other.
 */
const pinnedNow = (today: string): SQL | undefined =>
  and(
    eq(announcements.pinned, true),
    or(isNull(announcements.dueOn), gte(announcements.dueOn, today)),
  );

/**
 * The class page's list for a month (by publish time, in the reader's zone, D45), newest first;
 * pinned announcements separately (every month, left out of the month's list); and a leader's own drafts. A
 * homework prompt stays pinned through its due date, as the reader's day.
 */
export async function listAnnouncements(
  ctx: AppContext,
  actor: Actor,
  month: string,
  asked?: string,
) {
  const classId = await classFor(ctx.db, actor.id, asked);
  const inClass = eq(announcements.classId, classId);
  const { day: today } = await todayOf(ctx, ctx.db, actor.id);
  const { from, to } = await monthSpan(ctx.db, actor.id, month);
  const published = eq(announcements.state, 'published');
  const newest = [desc(announcements.publishedAt), desc(announcements.id)];
  const top = pinnedNow(today) ?? sql`false`;
  const [pinned, inMonth, drafts] = await Promise.all([
    summaries(ctx, actor, and(inClass, published, top), newest),
    summaries(
      ctx,
      actor,
      and(
        inClass,
        published,
        not(top),
        gte(announcements.publishedAt, from),
        lt(announcements.publishedAt, to),
      ),
      newest,
    ),
    hasCapability(actor, Capability.PostAnnouncements)
      ? summaries(
          ctx,
          actor,
          and(inClass, eq(announcements.state, 'draft'), eq(announcements.authorId, actor.id)),
          [desc(announcements.updatedAt)],
        )
      : Promise.resolve([]),
  ]);
  return { pinned, announcements: inMonth, drafts };
}

/** Community's badge, and each tab's (D53): how many announcements are unread for the actor. */
export async function unreadCount(ctx: AppContext, actor: Actor) {
  const rows = await ctx.db
    .select({ classId: announcements.classId, n: sql<number>`count(*)::int` })
    .from(announcements)
    .where(
      and(
        inArray(announcements.classId, placesOf(actor)),
        // An archived class has no tab to show a count on.
        sql`NOT EXISTS (
          SELECT 1 FROM classes c WHERE c.id = "announcements"."class_id" AND c.archived_at IS NOT NULL)`,
        unreadCondition(actor.id),
      ),
    )
    .groupBy(announcements.classId);
  return {
    count: rows.reduce((sum, r) => sum + r.n, 0),
    byClass: Object.fromEntries(rows.map((r) => [r.classId, r.n])),
  };
}

/**
 * The full announcement as the actor sees it, without side effects. `readBefore` is when the actor last
 * opened it, which decides which replies are new.
 */
async function viewOf(
  ctx: AppContext,
  actor: Actor,
  row: AnnouncementRow,
  readBefore: Date | null,
): Promise<AnnouncementView> {
  const [summary] = await summaries(ctx, actor, eq(announcements.id, row.id), []);
  if (!summary) throw announcementNotFound();
  const dek = announcementKey(ctx, row.id, row.dekWrapped);
  return {
    ...summary,
    body: openBody(dek, row),
    replies: await repliesFor(ctx, actor, row.id, dek, readBefore),
  };
}

/** The actor's last read of the announcement, or their join date if they never opened it. */
async function readBaseline(
  ctx: AppContext,
  actor: Actor,
  { id, classId }: AnnouncementRow,
): Promise<Date | null> {
  const [read] = await ctx.db
    .select({ at: announcementReads.lastReadAt })
    .from(announcementReads)
    .where(and(eq(announcementReads.announcementId, id), eq(announcementReads.userId, actor.id)));
  if (read) return read.at;
  const [member] = await ctx.db
    .select({ at: classMembers.joinedAt })
    .from(classMembers)
    .where(and(eq(classMembers.classId, classId), eq(classMembers.userId, actor.id)));
  if (member) return member.at;
  const [user] = await ctx.db
    .select({ at: users.createdAt })
    .from(users)
    .where(eq(users.id, actor.id));
  return user?.at ?? null;
}

/**
 * `GET /api/announcements/:id`: the announcement, its body and replies (those from others since the actor
 * last opened it marked new), then records the read. Reading a draft (its author's) records nothing.
 */
export async function readAnnouncement(
  ctx: AppContext,
  actor: Actor,
  id: string,
): Promise<AnnouncementView> {
  const row = await loadRow(ctx.db, id);
  if (!row || !canReadAnnouncement(actor, factsOf(row))) throw announcementNotFound();
  const baseline = await readBaseline(ctx, actor, row);
  const view = await viewOf(ctx, actor, row, baseline);
  if (row.state === 'published') {
    await markRead(ctx.db, id, actor.id, ctx.clock());
    return { ...view, unread: false };
  }
  return view;
}

/** A published announcement for a class admin's download (D63), which doesn't count as having read it. */
export async function downloadAnnouncement(
  ctx: AppContext,
  actor: Actor,
  id: string,
): Promise<DownloadAnnouncement> {
  const row = await loadRow(ctx.db, id);
  if (!row?.publishedAt || row.state !== 'published' || !isAdminIn(actor, row.classId)) {
    throw announcementNotFound();
  }
  const author = row.authorId ? (await peopleByIds(ctx, [row.authorId])).get(row.authorId) : null;
  const dek = announcementKey(ctx, row.id, row.dekWrapped);
  return {
    id,
    authorName: author ? author.name || author.username : null,
    title: row.title,
    body: openBody(dek, row),
    kind: row.kind,
    dueOn: row.dueOn,
    at: row.publishedAt.toISOString(),
    // The response schema keeps only what a file shows of each.
    replies: await repliesFor(ctx, actor, id, dek, null),
  };
}

// ---------------------------------------------------------------------------------------------------------
// Writing (leaders)

interface SaveInput {
  readonly title: string;
  readonly body: string;
  readonly state: 'draft' | 'published';
  readonly pinned: boolean;
  /** Defaults to a notice with no due date. */
  readonly kind?: 'notice' | 'homework';
  readonly dueOn?: string | null;
  /** Where to post it (D53), read when it's created; the author's only class if left out. */
  readonly classId?: string | undefined;
}

/** The input with its defaults filled in. */
const settled = (input: SaveInput) => ({
  ...input,
  kind: input.kind ?? 'notice',
  dueOn: input.dueOn ?? null,
});

/**
 * Checks the per-announcement limits (the entry limits, spec §5.5). A draft may run long; publishing needs a
 * title and at most 5,000 visible characters.
 */
function inspect(input: ReturnType<typeof settled>) {
  if (input.dueOn !== null && input.kind !== 'homework') {
    throw new HttpError(400, ErrorCode.ValidationFailed, 'Only homework has a due date');
  }
  const body = inspectBody(input.body);
  checkSize(body);
  if (input.state === 'published') {
    if (input.title.trim() === '') {
      throw new HttpError(400, ErrorCode.ValidationFailed, 'An announcement needs a title');
    }
    if (body.visibleChars > ENTRY_LIMITS.chars) throw new LimitReachedError('chars');
  }
  return body;
}

/** Homework stays inside a class (D53), where its leaders know the students. */
function checkHomeworkPlace(kind: 'notice' | 'homework', classId: string): void {
  if (kind === 'homework' && classId === EVERYONE_CLASS_ID) {
    throw new HttpError(400, ErrorCode.ValidationFailed, 'Homework belongs to a class');
  }
}

/** Creates an announcement as a draft, or publishes it at once. */
export async function createAnnouncement(
  ctx: AppContext,
  leader: Actor,
  saved: SaveInput,
): Promise<AnnouncementWritten> {
  if (!hasCapability(leader, Capability.PostAnnouncements)) throw forbidden();
  const input = settled(saved);
  const classId = await classToPostIn(ctx.db, leader.id, input.classId);
  if (!isAdminIn(leader, classId)) throw forbidden();
  checkHomeworkPlace(input.kind, classId);
  const body = inspect(input);
  const id = randomUUID();
  const { dek, dekWrapped, keyVersion } = newAnnouncementKey(ctx, id);
  const sealed = sealText(dek, body.html, fieldAad.announcementBody(id));
  const publish = input.state === 'published';
  const elevated = await ctx.db.transaction(async (tx) => {
    const reached = publish ? await consumeDaily(tx, ctx, leader.id, 'announce') : null;
    const now = ctx.clock();
    await tx.insert(announcements).values({
      id,
      authorId: leader.id,
      classId,
      title: input.title.trim(),
      bodyCt: sealed.ciphertext,
      bodyNonce: sealed.nonce,
      state: input.state,
      publishedAt: publish ? now : null,
      pinned: input.pinned,
      kind: input.kind,
      dueOn: input.dueOn,
      dekWrapped,
      keyVersion,
      createdAt: now,
      updatedAt: now,
    });
    // The author has read what they publish, so it isn't unread for them.
    if (publish) await markRead(tx, id, leader.id, now);
    return reached;
  });
  const row = await loadRow(ctx.db, id);
  if (!row) throw new Error('announcement insert returned no row');
  return {
    announcement: await viewOf(ctx, leader, row, null),
    activity: publish ? 'announcement_published' : null,
    elevated,
  };
}

/**
 * Saves the author's announcement: a draft's changes, publishing it, or editing a published one (shown as
 * 已編輯). A published announcement can't go back to a draft. Saving exactly what is stored changes nothing.
 */
export async function saveAnnouncement(
  ctx: AppContext,
  leader: Actor,
  id: string,
  saved: SaveInput,
): Promise<AnnouncementWritten> {
  const input = settled(saved);
  const body = inspect(input);
  const title = input.title.trim();
  const result = await ctx.db.transaction(async (tx) => {
    const row = await loadRow(tx, id, true);
    if (!row || !canReadAnnouncement(leader, factsOf(row))) throw announcementNotFound();
    if (!canOnAnnouncement(leader, AnnouncementAction.Edit, factsOf(row))) throw forbidden();
    if (row.state === 'published' && input.state === 'draft') {
      throw new HttpError(
        409,
        ErrorCode.InvalidTransition,
        'A published announcement cannot go back to a draft',
      );
    }
    checkHomeworkPlace(input.kind, row.classId);
    if (row.state === 'draft' && input.state === 'published') {
      await classToPostIn(tx, leader.id, row.classId);
    }
    // Students may already be answering it (D41), so what it is can't change once the class has seen it.
    if (row.state === 'published' && input.kind !== row.kind) {
      throw new HttpError(
        409,
        ErrorCode.InvalidTransition,
        'A published announcement cannot change between notice and homework',
      );
    }
    const dek = announcementKey(ctx, id, row.dekWrapped);
    const textChanged = row.title !== title || openBody(dek, row) !== body.html;
    const publishing = row.state === 'draft' && input.state === 'published';
    const settingsChanged =
      row.pinned !== input.pinned || row.kind !== input.kind || row.dueOn !== input.dueOn;
    if (!textChanged && !publishing && !settingsChanged) {
      return { activity: null, elevated: null };
    }
    const elevated = publishing ? await consumeDaily(tx, ctx, leader.id, 'announce') : null;
    const now = ctx.clock();
    const sealed = textChanged ? sealText(dek, body.html, fieldAad.announcementBody(id)) : null;
    await tx
      .update(announcements)
      .set({
        title,
        ...(sealed ? { bodyCt: sealed.ciphertext, bodyNonce: sealed.nonce } : {}),
        state: input.state,
        pinned: input.pinned,
        kind: input.kind,
        dueOn: input.dueOn,
        ...(publishing ? { publishedAt: now } : {}),
        // Only a change readers already saw is an edit; pinning or the due date isn't one.
        ...(row.state === 'published' && textChanged ? { editedAt: now } : {}),
        updatedAt: now,
      })
      .where(eq(announcements.id, id));
    if (publishing) await markRead(tx, id, leader.id, now);
    return {
      activity: publishing ? ('announcement_published' as const) : null,
      elevated,
    };
  });
  const row = await loadRow(ctx.db, id);
  if (!row) throw announcementNotFound();
  return { announcement: await viewOf(ctx, leader, row, null), ...result };
}

/** Deletes an announcement with its replies and reads. Any leader may (moderation). */
export async function deleteAnnouncement(ctx: AppContext, actor: Actor, id: string): Promise<void> {
  const row = await loadRow(ctx.db, id);
  if (!row || !canReadAnnouncement(actor, factsOf(row))) throw announcementNotFound();
  if (!canOnAnnouncement(actor, AnnouncementAction.Delete, factsOf(row))) throw forbidden();
  await ctx.db.delete(announcements).where(eq(announcements.id, id));
}

/** An announcement the actor may read, with its key, for translation (nothing is marked read). */
export async function readableAnnouncement(
  ctx: AppContext,
  actor: Actor,
  id: string,
): Promise<{ row: AnnouncementRow; dek: Buffer }> {
  const row = await loadRow(ctx.db, id);
  if (!row || !canReadAnnouncement(actor, factsOf(row))) throw announcementNotFound();
  return { row, dek: announcementKey(ctx, id, row.dekWrapped) };
}
