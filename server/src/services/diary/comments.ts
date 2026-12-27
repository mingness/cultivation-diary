/**
 * Comments (批注, spec §5.4, D44). Everyone who can read a sent entry may write one comment on it, and its author
 * any number of their own; there are no replies. One set of rules for every comment: no photos, 1,000
 * characters when submitted, 30 submitted a day. A comment is a draft (only its writer sees it) or submitted
 * (everyone who can read the entry sees it). A class admin may unpublish a submitted comment, back to its
 * writer as a draft that goes up again only once changed. Bodies are sanitised like entries, sealed with the
 * entry's DEK and bound to the comment's ID.
 */
import { randomUUID } from 'node:crypto';
import { and, asc, eq, isNull, ne, not, or } from 'drizzle-orm';
import {
  COMMENT_LIMITS,
  ErrorCode,
  type MyComment,
  type OwnComment,
  type SubmittedComment,
} from '@diary/shared';
import type { AppContext } from '../../context.js';
import { comments, documents } from '../../db/schema.js';
import {
  canOnDocument,
  documentView,
  DocumentAction,
  type Actor,
} from '../../domain/authz/policy.js';
import { loadFacts } from '../classes.js';
import { openText, sealText } from '../../domain/crypto/aead.js';
import { fieldAad } from '../../domain/crypto/contexts.js';
import { inspectBody } from '../../domain/diary/sanitize.js';
import { forbidden, HttpError } from '../../http-errors.js';
import { peopleByIds } from '../people.js';
import { checkSize, notFound } from './documents.js';
import { documentKey } from './keys.js';
import { consumeDaily, LimitReachedError, type Elevated, type Tx } from './usage.js';

type CommentRow = typeof comments.$inferSelect;

function openComment(dek: Buffer, row: CommentRow): string {
  return openText(
    dek,
    { ciphertext: row.bodyCt, nonce: row.bodyNonce },
    fieldAad.comment(row.documentId, row.id),
  );
}

export function toMyComment(dek: Buffer, row: CommentRow): MyComment {
  return {
    body: openComment(dek, row),
    state: row.state,
    submittedAt: row.submittedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
    unpublished: row.unpublishedAt !== null,
    needsChange: row.unpublishedBy !== null,
  };
}

function toOwnComment(dek: Buffer, row: CommentRow): OwnComment {
  return { id: row.id, ...toMyComment(dek, row) };
}

/**
 * The entry's submitted comments, oldest first, with their writers' names. `exceptReader` leaves out that
 * reader's one comment (they get it as `myComment`); `withoutOwners` leaves out the author's own (the author
 * gets those as `ownComments`).
 */
export async function submittedComments(
  ctx: AppContext,
  documentId: string,
  dek: Buffer,
  options: { exceptReader?: string; withoutOwners?: boolean } = {},
): Promise<(SubmittedComment & { seenByOwnerAt: Date | null; submittedAtDate: Date })[]> {
  const { exceptReader, withoutOwners = false } = options;
  const rows = await ctx.db
    .select()
    .from(comments)
    .where(
      and(
        eq(comments.documentId, documentId),
        eq(comments.state, 'submitted'),
        withoutOwners ? not(comments.byOwner) : undefined,
        // A former leader's comment has no author, and must still show.
        exceptReader
          ? or(
              isNull(comments.authorId),
              ne(comments.authorId, exceptReader),
              eq(comments.byOwner, true),
            )
          : undefined,
      ),
    )
    .orderBy(asc(comments.submittedAt));
  const authors = await peopleByIds(
    ctx,
    rows.flatMap((r) => (r.authorId ? [r.authorId] : [])),
  );
  return rows.map((r) => {
    const submittedAt = r.submittedAt ?? r.updatedAt;
    const author = r.authorId ? authors.get(r.authorId) : undefined;
    return {
      id: r.id,
      byOwner: r.byOwner,
      authorColour: author?.leaderColour ?? null,
      authorName: author?.name ?? null,
      // A comment kept from before D47 may have no author left: also a former member.
      authorFormer: author ? author.former : true,
      authorTa: author?.ta ?? false,
      submittedAt: submittedAt.toISOString(),
      submittedAtDate: submittedAt,
      body: openComment(dek, r),
      seenByOwnerAt: r.seenByOwnerAt,
    };
  });
}

/** This reader's one comment on the entry (D44), or null. */
export async function myComment(
  ctx: AppContext,
  documentId: string,
  dek: Buffer,
  readerId: string,
): Promise<MyComment | null> {
  const [row] = await ctx.db
    .select()
    .from(comments)
    .where(
      and(
        eq(comments.documentId, documentId),
        eq(comments.authorId, readerId),
        not(comments.byOwner),
      ),
    )
    .limit(1);
  return row ? toMyComment(dek, row) : null;
}

/** The author's own comments on their entry (D44), in any state, oldest first. */
export async function ownComments(
  ctx: AppContext,
  documentId: string,
  dek: Buffer,
  ownerId: string,
): Promise<OwnComment[]> {
  const rows = await ctx.db
    .select()
    .from(comments)
    .where(
      and(
        eq(comments.documentId, documentId),
        eq(comments.authorId, ownerId),
        eq(comments.byOwner, true),
      ),
    )
    .orderBy(asc(comments.createdAt));
  return rows.map((r) => toOwnComment(dek, r));
}

/** A comment's body, checked against the comment limits (D44): no photos; 1,000 characters to submit. */
function inspectComment(input: { body: string; state: 'draft' | 'submitted' }) {
  const body = inspectBody(input.body);
  checkSize(body);
  if (body.imageBytes.length > 0) {
    throw new HttpError(400, ErrorCode.ValidationFailed, 'A comment holds no photos');
  }
  if (input.state === 'submitted') {
    if (body.visibleChars === 0) {
      throw new HttpError(400, ErrorCode.ValidationFailed, 'A submitted comment needs some text');
    }
    if (body.visibleChars > COMMENT_LIMITS.chars) throw new LimitReachedError('chars');
  }
  return body;
}

/**
 * The entry, locked, if the actor may take `action` on it: 404 when they can't see it, 403 when they can but
 * may not. Locking the entry serialises comment writes on it with each other and with taking it back (D37).
 */
async function lockForComment(
  tx: Tx,
  ctx: AppContext,
  actor: Actor,
  documentId: string,
  action: DocumentAction,
) {
  const [doc] = await tx
    .select({
      ownerId: documents.ownerId,
      firstSubmittedAt: documents.firstSubmittedAt,
      access: documents.access,
      homeworkId: documents.homeworkId,
      origin: documents.origin,
      classId: documents.classId,
      dekWrapped: documents.dekWrapped,
    })
    .from(documents)
    .where(eq(documents.id, documentId))
    .for('update');
  if (!doc) throw notFound();
  const facts = await loadFacts(tx, doc);
  if (documentView(actor, facts) === null) throw notFound();
  if (!canOnDocument(actor, action, facts)) throw forbidden();
  return { doc, dek: documentKey(ctx, documentId, doc.dekWrapped) };
}

interface CommentWrite {
  readonly body: string;
  readonly state: 'draft' | 'submitted';
}

/**
 * Writes a new state over `existing` (or a new comment), with the rules every comment shares: saving exactly
 * what's stored changes nothing; an unpublished comment goes up again only once edited; submitting counts toward
 * the daily cap and marks it new for the entry's author (unless they wrote it). Saving a submitted comment as
 * a draft takes it out of view again, since a comment has one body and one state.
 */
async function writeComment(
  tx: Tx,
  ctx: AppContext,
  writer: Actor,
  target: { documentId: string; ownerId: string; dek: Buffer; byOwner: boolean },
  existing: CommentRow | undefined,
  input: CommentWrite,
  html: string,
): Promise<{ row: CommentRow; elevated: Elevated | null }> {
  const sameBody = existing !== undefined && openComment(target.dek, existing) === html;
  if (existing && sameBody && existing.state === input.state) {
    return { row: existing, elevated: null };
  }
  // Unpublished and not edited since (the writer's first edit clears `unpublished_by`): the same words would
  // simply go back up.
  const untouched = existing?.unpublishedBy != null;
  if (untouched && sameBody && input.state === 'submitted') {
    throw new HttpError(
      409,
      ErrorCode.CommentUnpublished,
      'A class admin unpublished this comment; change it to send it again',
    );
  }
  const elevated =
    input.state === 'submitted' ? await consumeDaily(tx, ctx, writer.id, 'comment') : null;
  const now = ctx.clock();
  const id = existing?.id ?? randomUUID();
  const sealed = sealText(target.dek, html, fieldAad.comment(target.documentId, id));
  const values = {
    bodyCt: sealed.ciphertext,
    bodyNonce: sealed.nonce,
    state: input.state,
    submittedAt: input.state === 'submitted' ? now : null,
    // Anything (re)submitted is new to the entry's author, unless they wrote it.
    seenByOwnerAt: writer.id === target.ownerId ? now : null,
    // Sent again, changed: no longer unpublished. A draft keeps the mark, so its writer still sees why, but
    // being edited is what lets it go up again (the admin stays in the activity log).
    ...(input.state === 'submitted'
      ? { unpublishedBy: null, unpublishedAt: null }
      : sameBody
        ? {}
        : { unpublishedBy: null }),
    updatedAt: now,
  };
  const [row] = existing
    ? await tx.update(comments).set(values).where(eq(comments.id, id)).returning()
    : await tx
        .insert(comments)
        .values({
          id,
          documentId: target.documentId,
          authorId: writer.id,
          byOwner: target.byOwner,
          createdAt: now,
          ...values,
        })
        .returning();
  if (!row) throw new Error('comment write returned no row');
  return { row, elevated };
}

/** A saved comment, and the daily warning level it reached, if any (for the route to record). */
export interface SavedComment<C = MyComment> {
  readonly comment: C;
  readonly activity: null;
  readonly elevated: Elevated | null;
}

/** 暫存 or 提交 my one comment as a reader of a sent entry (D44). */
export async function saveMyComment(
  ctx: AppContext,
  reader: Actor,
  documentId: string,
  input: CommentWrite,
): Promise<SavedComment> {
  const body = inspectComment(input);
  return ctx.db.transaction(async (tx) => {
    const { doc, dek } = await lockForComment(tx, ctx, reader, documentId, DocumentAction.Comment);
    const [existing] = await tx
      .select()
      .from(comments)
      .where(
        and(
          eq(comments.documentId, documentId),
          eq(comments.authorId, reader.id),
          not(comments.byOwner),
        ),
      );
    const { row, elevated } = await writeComment(
      tx,
      ctx,
      reader,
      { documentId, ownerId: doc.ownerId, dek, byOwner: false },
      existing,
      input,
      body.html,
    );
    return { comment: toMyComment(dek, row), activity: null, elevated };
  });
}

/** Adds one of my own comments to my sent entry (D44: any number, none a reply to anyone's). */
export async function addOwnComment(
  ctx: AppContext,
  owner: Actor,
  documentId: string,
  input: CommentWrite,
): Promise<SavedComment<OwnComment>> {
  const body = inspectComment(input);
  return ctx.db.transaction(async (tx) => {
    const { dek } = await lockForComment(tx, ctx, owner, documentId, DocumentAction.CommentAsOwner);
    const { row, elevated } = await writeComment(
      tx,
      ctx,
      owner,
      { documentId, ownerId: owner.id, dek, byOwner: true },
      undefined,
      input,
      body.html,
    );
    return { comment: toOwnComment(dek, row), activity: null, elevated };
  });
}

/** One of my own comments on my entry, locked; 404 for any other comment. */
async function lockOwnComment(tx: Tx, owner: Actor, documentId: string, commentId: string) {
  const [row] = await tx
    .select()
    .from(comments)
    .where(
      and(
        eq(comments.id, commentId),
        eq(comments.documentId, documentId),
        eq(comments.authorId, owner.id),
        eq(comments.byOwner, true),
      ),
    )
    .for('update');
  if (!row) throw new HttpError(404, ErrorCode.NotFound, 'No such comment');
  return row;
}

/** Changes, takes back (to a draft) or sends one of my own comments on my entry (D44). */
export async function updateOwnComment(
  ctx: AppContext,
  owner: Actor,
  documentId: string,
  commentId: string,
  input: CommentWrite,
): Promise<SavedComment<OwnComment>> {
  const body = inspectComment(input);
  return ctx.db.transaction(async (tx) => {
    const { dek } = await lockForComment(tx, ctx, owner, documentId, DocumentAction.CommentAsOwner);
    const existing = await lockOwnComment(tx, owner, documentId, commentId);
    const { row, elevated } = await writeComment(
      tx,
      ctx,
      owner,
      { documentId, ownerId: owner.id, dek, byOwner: true },
      existing,
      input,
      body.html,
    );
    return { comment: toOwnComment(dek, row), activity: null, elevated };
  });
}

/** Deletes one of my own comments on my entry (D44). */
export async function deleteOwnComment(
  ctx: AppContext,
  owner: Actor,
  documentId: string,
  commentId: string,
): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    await lockForComment(tx, ctx, owner, documentId, DocumentAction.CommentAsOwner);
    await lockOwnComment(tx, owner, documentId, commentId);
    await tx.delete(comments).where(eq(comments.id, commentId));
  });
}

/**
 * A class admin who reaches the entry sends a submitted comment back to its writer as a draft (D44). It
 * leaves everyone's view at once; its writer finds it marked unpublished, and it goes up again only changed.
 * 409 invalid_transition for a comment that isn't submitted.
 */
export async function unpublishComment(
  ctx: AppContext,
  admin: Actor,
  documentId: string,
  commentId: string,
): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    await lockForComment(tx, ctx, admin, documentId, DocumentAction.UnpublishComment);
    const [row] = await tx
      .select({ state: comments.state })
      .from(comments)
      .where(and(eq(comments.id, commentId), eq(comments.documentId, documentId)))
      .for('update');
    if (!row) throw new HttpError(404, ErrorCode.NotFound, 'No such comment');
    if (row.state !== 'submitted') {
      throw new HttpError(409, ErrorCode.InvalidTransition, 'Only a submitted comment');
    }
    const now = ctx.clock();
    await tx
      .update(comments)
      .set({
        state: 'draft',
        submittedAt: null,
        unpublishedBy: admin.id,
        unpublishedAt: now,
        updatedAt: now,
      })
      .where(eq(comments.id, commentId));
  });
}
