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
  dayStart,
  ENTRY_LIMITS,
  ErrorCode,
  type ActivityKind,
  type AnnouncementSummary,
  type MyHomeworkResponse,
  type AnnouncementView,
} from '@diary/shared';
import type { AppContext } from '../../../context.js';
import { announcementReads, announcements, documents, users } from '../../../db/schema.js';
import {
  AnnouncementAction,
  canOnAnnouncement,
  canReadAnnouncement,
  Capability,
  hasCapability,
  type Actor,
} from '../../../domain/authz/policy.js';
import { openText, sealText } from '../../../domain/crypto/aead.js';
import { fieldAad } from '../../../domain/crypto/contexts.js';
import { monthDates } from '../../../domain/count/schedule.js';
import { todayOf } from '../../day.js';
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

const DIARY_MEMBER_ROLES = sql`('NORMAL_USER', 'TA', 'COURSE_LEADER')`;

/**
 * The outer row's columns, spelt out: inside a correlated subquery Drizzle writes a column as plain "id",
 * which would bind to the subquery's own table.
 */
const A = { id: sql.raw('"announcements"."id"'), authorId: sql.raw('"announcements"."author_id"') };

/** When the actor's account was created: announcements published before it aren't unread for them. */
const joinedAt = (actorId: string) =>
  sql`(SELECT u.created_at FROM users u WHERE u.id = ${actorId})`;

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
      reviewed: sql<boolean>`EXISTS (
        SELECT 1 FROM homework_reviews hr
         WHERE hr.document_id = documents.id AND hr.read_at >= documents.last_submitted_at)`,
      commentCount: sql<number>`(
        SELECT count(*)::int FROM comments c
         WHERE c.document_id = documents.id AND c.state = 'submitted')`,
      hasUnseenComment: sql<boolean>`EXISTS (
        SELECT 1 FROM comments c
         WHERE c.document_id = documents.id AND c.state = 'submitted' AND c.seen_by_owner_at IS NULL)`,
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
                state: !r.firstSubmittedAt
                  ? ('draft' as const)
                  : r.reviewed
                    ? ('reviewed' as const)
                    : ('sent' as const),
                commentCount: r.commentCount,
                hasUnseenComment: r.hasUnseenComment,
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
         WHERE ar.announcement_id = ${A.id}
           AND u.role IN ${DIARY_MEMBER_ROLES} AND u.deleted_at IS NULL
           AND u.id IS DISTINCT FROM ${A.authorId})`,
      seenOf: sql<number>`(
        SELECT count(*)::int FROM users u
         WHERE u.role IN ${DIARY_MEMBER_ROLES} AND u.deleted_at IS NULL
           AND u.id IS DISTINCT FROM ${A.authorId})`,
    })
    .from(announcements)
    .where(where)
    .orderBy(...orderBy);
  const authors = await peopleByIds(
    ctx,
    rows.flatMap((r) => (r.authorId ? [r.authorId] : [])),
  );
  const leader = hasCapability(actor, Capability.PostAnnouncements);
  const mine = await myResponses(
    ctx,
    actor,
    rows.filter((r) => r.kind === 'homework').map((r) => r.id),
  );
  return rows.map((r) => ({
    id: r.id,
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
    ...(leader && r.state === 'published' ? { seenBy: { read: r.seenRead, of: r.seenOf } } : {}),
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
 * The class page's list for a month of the reader's days (by publish time, in their zone, D45), newest first;
 * pinned announcements separately (every month, left out of the month's list); and a leader's own drafts. A
 * homework prompt stays pinned through its due date, as the reader's day.
 */
export async function listAnnouncements(ctx: AppContext, actor: Actor, month: string) {
  const { first, next } = monthDates(month);
  const { day: today, timeZone } = await todayOf(ctx, ctx.db, actor.id);
  const from = dayStart(first, timeZone);
  const to = dayStart(next, timeZone);
  const published = eq(announcements.state, 'published');
  const newest = [desc(announcements.publishedAt), desc(announcements.id)];
  const top = pinnedNow(today) ?? sql`false`;
  const [pinned, inMonth, drafts] = await Promise.all([
    summaries(ctx, actor, and(published, top), newest),
    summaries(
      ctx,
      actor,
      and(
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
          and(eq(announcements.state, 'draft'), eq(announcements.authorId, actor.id)),
          [desc(announcements.updatedAt)],
        )
      : Promise.resolve([]),
  ]);
  return { pinned, announcements: inMonth, drafts };
}

/** The 課堂 tab's badge: how many announcements are unread for the actor. */
export async function unreadCount(ctx: AppContext, actor: Actor): Promise<number> {
  const [row] = await ctx.db
    .select({ n: sql<number>`count(*)::int` })
    .from(announcements)
    .where(unreadCondition(actor.id));
  return row?.n ?? 0;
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
async function readBaseline(ctx: AppContext, actor: Actor, id: string): Promise<Date | null> {
  const [read] = await ctx.db
    .select({ at: announcementReads.lastReadAt })
    .from(announcementReads)
    .where(and(eq(announcementReads.announcementId, id), eq(announcementReads.userId, actor.id)));
  if (read) return read.at;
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
  const baseline = await readBaseline(ctx, actor, id);
  const view = await viewOf(ctx, actor, row, baseline);
  if (row.state === 'published') {
    await markRead(ctx.db, id, actor.id, ctx.clock());
    return { ...view, unread: false };
  }
  return view;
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

/** Creates an announcement as a draft, or publishes it at once. */
export async function createAnnouncement(
  ctx: AppContext,
  leader: Actor,
  saved: SaveInput,
): Promise<AnnouncementWritten> {
  if (!hasCapability(leader, Capability.PostAnnouncements)) throw forbidden();
  const input = settled(saved);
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
