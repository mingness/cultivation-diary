/**
 * Replies to announcements (spec §6.7, D32): one thread per announcement that everyone who can read the
 * announcement sees. Plain text, sealed with the announcement's DEK and bound to the reply's ID. Their
 * authors edit or delete them; any leader may delete one.
 */
import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { ErrorCode, type ActivityKind, type Reply } from '@diary/shared';
import type { AppContext } from '../../../context.js';
import { announcementReplies } from '../../../db/schema.js';
import {
  AnnouncementAction,
  canOnAnnouncement,
  canOnReply,
  canReadAnnouncement,
  type Actor,
} from '../../../domain/authz/policy.js';
import { openText, sealText } from '../../../domain/crypto/aead.js';
import { fieldAad } from '../../../domain/crypto/contexts.js';
import { forbidden, HttpError } from '../../../http-errors.js';
import { peopleByIds, type Person } from '../../people.js';
import { announcementKey } from '../keys.js';
import { consumeDaily, type Elevated } from '../usage.js';
import { announcementNotFound, factsOf, loadRow, markRead } from './common.js';

type ReplyRow = typeof announcementReplies.$inferSelect;

const replyNotFound = () => new HttpError(404, ErrorCode.NotFound, 'No such reply');

function openReply(dek: Buffer, row: ReplyRow): string {
  return openText(
    dek,
    { ciphertext: row.bodyCt, nonce: row.bodyNonce },
    fieldAad.announcementReply(row.announcementId, row.id),
  );
}

/**
 * The announcement's replies, oldest first, as `actor` sees them. Replies from others created after
 * `readBefore` (the actor's previous visit) are new.
 */
export async function repliesFor(
  ctx: AppContext,
  actor: Actor,
  announcementId: string,
  dek: Buffer,
  readBefore: Date | null,
): Promise<Reply[]> {
  const rows = await ctx.db
    .select()
    .from(announcementReplies)
    .where(eq(announcementReplies.announcementId, announcementId))
    .orderBy(asc(announcementReplies.createdAt), asc(announcementReplies.id));
  const authors = await peopleByIds(
    ctx,
    rows.map((r) => r.authorId),
  );
  return rows.map((r) => toReply(actor, dek, r, authors.get(r.authorId), readBefore));
}

function toReply(
  actor: Actor,
  dek: Buffer,
  row: ReplyRow,
  author: Person | undefined,
  readBefore: Date | null,
): Reply {
  const mine = row.authorId === actor.id;
  return {
    id: row.id,
    authorName: author?.name ?? '',
    authorFormer: author?.former ?? false,
    authorAdmin:
      author && author.leaderColour !== null && !author.former
        ? author.ta
          ? 'ta'
          : 'leader'
        : null,
    mine,
    body: openReply(dek, row),
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt?.toISOString() ?? null,
    isNew: !mine && readBefore !== null && row.createdAt > readBefore,
  };
}

async function readable(ctx: AppContext, actor: Actor, announcementId: string) {
  const row = await loadRow(ctx.db, announcementId);
  if (!row || !canReadAnnouncement(actor, factsOf(row))) throw announcementNotFound();
  return row;
}

async function loadReply(ctx: AppContext, actor: Actor, id: string) {
  const [reply] = await ctx.db
    .select()
    .from(announcementReplies)
    .where(eq(announcementReplies.id, id));
  if (!reply) throw replyNotFound();
  // A reply exists for the actor only if its announcement does.
  const announcement = await readable(ctx, actor, reply.announcementId).catch(() => {
    throw replyNotFound();
  });
  return {
    reply,
    dek: announcementKey(ctx, announcement.id, announcement.dekWrapped),
    classId: announcement.classId,
  };
}

async function authorOf(ctx: AppContext, id: string): Promise<Person | undefined> {
  return (await peopleByIds(ctx, [id])).get(id);
}

export interface ReplyWritten {
  readonly reply: Reply;
  readonly activity: ActivityKind | null;
  readonly elevated: Elevated | null;
}

/** Replies to a published announcement. Counts toward the daily reply limit; replying also marks it read. */
export async function createReply(
  ctx: AppContext,
  actor: Actor,
  announcementId: string,
  body: string,
): Promise<ReplyWritten> {
  const announcement = await readable(ctx, actor, announcementId);
  if (!canOnAnnouncement(actor, AnnouncementAction.Reply, factsOf(announcement))) {
    throw forbidden();
  }
  const dek = announcementKey(ctx, announcementId, announcement.dekWrapped);
  const id = randomUUID();
  const sealed = sealText(dek, body, fieldAad.announcementReply(announcementId, id));
  const { row, elevated } = await ctx.db.transaction(async (tx) => {
    const reached = await consumeDaily(tx, ctx, actor.id, 'reply');
    const now = ctx.clock();
    const [inserted] = await tx
      .insert(announcementReplies)
      .values({
        id,
        announcementId,
        authorId: actor.id,
        bodyCt: sealed.ciphertext,
        bodyNonce: sealed.nonce,
        createdAt: now,
      })
      .returning();
    await markRead(tx, announcementId, actor.id, now);
    return { row: inserted, elevated: reached };
  });
  if (!row) throw new Error('reply insert returned no row');
  return {
    reply: toReply(actor, dek, row, await authorOf(ctx, actor.id), null),
    activity: 'announcement_reply',
    elevated,
  };
}

/** Changes the actor's own reply (shown as 已編輯). Saving the same text changes nothing. */
export async function editReply(
  ctx: AppContext,
  actor: Actor,
  id: string,
  body: string,
): Promise<Reply> {
  const { reply, dek, classId } = await loadReply(ctx, actor, id);
  if (!canOnReply(actor, 'edit', reply, classId)) throw forbidden();
  let row = reply;
  if (openReply(dek, reply) !== body) {
    const sealed = sealText(dek, body, fieldAad.announcementReply(reply.announcementId, id));
    const [updated] = await ctx.db
      .update(announcementReplies)
      .set({ bodyCt: sealed.ciphertext, bodyNonce: sealed.nonce, editedAt: ctx.clock() })
      .where(eq(announcementReplies.id, id))
      .returning();
    if (!updated) throw replyNotFound();
    row = updated;
  }
  return toReply(actor, dek, row, await authorOf(ctx, row.authorId), null);
}

/** Deletes a reply: its author's own, or any reply for a leader (moderation). */
export async function deleteReply(ctx: AppContext, actor: Actor, id: string): Promise<void> {
  const { reply, classId } = await loadReply(ctx, actor, id);
  if (!canOnReply(actor, 'delete', reply, classId)) throw forbidden();
  await ctx.db.delete(announcementReplies).where(eq(announcementReplies.id, id));
}

/** A reply's text for translation, if the actor may read it (nothing is marked read). */
export async function replyText(ctx: AppContext, actor: Actor, id: string): Promise<string> {
  const { reply, dek } = await loadReply(ctx, actor, id);
  return openReply(dek, reply);
}
