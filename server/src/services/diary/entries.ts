/**
 * Reading one entry, for whoever may (docs/ARCHITECTURE.md §7.1):
 *  - the owner sees everything, plus submitted comments, which are then marked seen;
 *  - a leader sees the last submitted version only, never the owner's draft, and each read is written to the
 *    read audit, which owners never see (spec §5.4);
 *  - anyone else signed in sees an open entry's submitted version and submitted comments.
 */
import { randomUUID } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { DownloadEntry, EntryHomework, EntryView } from '@diary/shared';
import type { AppContext } from '../../context.js';
import {
  announcements,
  comments,
  documents,
  documentVersions,
  homeworkReviews,
  readAudit,
} from '../../db/schema.js';
import {
  canOnDocument,
  documentView,
  DocumentAction,
  type Actor,
} from '../../domain/authz/policy.js';
import { openText } from '../../domain/crypto/aead.js';
import { fieldAad } from '../../domain/crypto/contexts.js';
import { forbidden } from '../../http-errors.js';
import { loadFacts } from '../classes.js';
import { peopleByIds } from '../people.js';
import { ownAudioNotes, submittedAudioNotes } from './audio.js';
import { myComment, ownComments, submittedComments } from './comments.js';
import { classesTaken, notFound, toOwnDocument, type DocumentRow } from './documents.js';
import { documentKey } from './keys.js';

/** Who is reading: the actor plus a username for the audit record. */
export type Reader = Actor & { readonly username: string };

async function loadDocument(ctx: AppContext, id: string): Promise<DocumentRow> {
  const [row] = await ctx.db.select().from(documents).where(eq(documents.id, id)).limit(1);
  if (!row) throw notFound();
  return row;
}

async function audit(ctx: AppContext, reader: Reader, documentId: string): Promise<void> {
  await ctx.db.insert(readAudit).values({
    id: randomUUID(),
    leaderId: reader.id,
    leaderUsername: reader.username,
    documentId,
    readAt: ctx.clock(),
  });
}

/** The prompt a homework response answers (D41); its title is plaintext, like an entry's. */
async function homeworkOf(ctx: AppContext, row: DocumentRow): Promise<EntryHomework> {
  if (!row.homeworkId) return null;
  const [prompt] = await ctx.db
    .select({ id: announcements.id, title: announcements.title })
    .from(announcements)
    .where(eq(announcements.id, row.homeworkId));
  return prompt ?? null;
}

/**
 * A class admin opened a sent homework response (D41): reviewed means read. Their latest opening is kept, so
 * a response published again counts as reviewed once someone opens the new version.
 */
async function recordReview(ctx: AppContext, reader: Reader, documentId: string): Promise<void> {
  const readAt = ctx.clock();
  await ctx.db
    .insert(homeworkReviews)
    .values({ documentId, reviewerId: reader.id, readAt })
    .onConflictDoUpdate({
      target: [homeworkReviews.documentId, homeworkReviews.reviewerId],
      set: { readAt },
    });
}

/** One entry as the reader may see it; 404 when they may not see it at all, so existence isn't revealed. */
export async function readEntry(ctx: AppContext, reader: Reader, id: string): Promise<EntryView> {
  const row = await loadDocument(ctx, id);
  const facts = await loadFacts(ctx.db, row);
  const view = documentView(reader, facts);
  if (view === null) throw notFound();
  const dek = documentKey(ctx, id, row.dekWrapped);

  if (view === 'owner') {
    // Everyone else's comments; the author's own come separately, in every state (D44).
    const shown = await submittedComments(ctx, id, dek, { withoutOwners: true });
    const now = ctx.clock();
    // Mark seen exactly what was shown: a comment resubmitted meanwhile has a new submitted_at and stays new.
    for (const c of shown.filter((c) => c.seenByOwnerAt === null)) {
      await ctx.db
        .update(comments)
        .set({ seenByOwnerAt: now })
        .where(
          and(
            eq(comments.id, c.id),
            eq(comments.submittedAt, c.submittedAtDate),
            isNull(comments.seenByOwnerAt),
          ),
        );
    }
    const audio = await ownAudioNotes(ctx, id);
    return {
      view: 'owner',
      ...toOwnDocument(
        ctx,
        row,
        audio.some((a) => a.pending !== null),
      ),
      comments: shown.map(({ seenByOwnerAt, submittedAtDate: _at, ...comment }) => ({
        ...comment,
        isNew: seenByOwnerAt === null,
      })),
      ownComments: await ownComments(ctx, id, dek, reader.id),
      audio,
      homework: await homeworkOf(ctx, row),
      classesTaken: await classesTaken(ctx, row),
    };
  }

  // Leaders and readers see the same submitted version; `view` was non-null, so the entry is submitted.
  if (!row.contentCt || !row.contentNonce || !row.firstSubmittedAt || !row.lastSubmittedAt)
    throw notFound();
  const author = (await peopleByIds(ctx, [row.ownerId])).get(row.ownerId);
  if (!author) throw notFound();
  const submitted = {
    id,
    diaryDate: row.diaryDate,
    author,
    title: row.title,
    practices: row.practices,
    body: openText(
      dek,
      { ciphertext: row.contentCt, nonce: row.contentNonce },
      fieldAad.documentContent(id),
    ),
    postedAt: row.firstSubmittedAt.toISOString(),
    submittedAt: row.lastSubmittedAt.toISOString(),
    audio: await submittedAudioNotes(ctx, id),
    homework: await homeworkOf(ctx, row),
  };
  // Every submitted comment but the reader's own one, which comes as `myComment` (D44).
  const shownComments = (await submittedComments(ctx, id, dek, { exceptReader: reader.id })).map(
    ({ seenByOwnerAt: _seen, submittedAtDate: _at, ...comment }) => comment,
  );
  const mine = await myComment(ctx, id, dek, reader.id);

  if (view === 'leader') {
    await audit(ctx, reader, id);
    if (row.homeworkId) await recordReview(ctx, reader, id);
    return {
      view: 'leader',
      ...submitted,
      access: row.access,
      classId: row.classId,
      canUnshare: canOnDocument(reader, DocumentAction.Unshare, facts) && row.access !== 'private',
      comments: shownComments,
      myComment: mine,
    };
  }
  return { view: 'reader', ...submitted, comments: shownComments, myComment: mine };
}

/**
 * One entry for a download (D63): the owner's, or one a class admin reviews; for anyone else, a classmate's shared
 * entry included, it doesn't exist. It leaves every reading record alone (read audit, seen comments,
 * homework reviews): a file isn't someone reading.
 */
export async function downloadEntry(
  ctx: AppContext,
  reader: Reader,
  id: string,
  forOwnFile: boolean,
): Promise<DownloadEntry> {
  const row = await loadDocument(ctx, id);
  const view = documentView(reader, await loadFacts(ctx.db, row));
  if (view !== 'owner' && view !== 'leader') throw notFound();
  const own = toOwnDocument(ctx, row, false);
  const shown = view === 'owner' && forOwnFile ? (own.draft ?? own.submitted) : own.submitted;
  const author = (await peopleByIds(ctx, [row.ownerId])).get(row.ownerId);
  if (!shown || !author) throw notFound();
  return {
    id,
    authorName: author.name || author.username,
    title: shown.title,
    body: shown.body,
    practices: shown.practices,
    at: own.postedAt ?? own.createdAt,
    homework: await homeworkOf(ctx, row),
    voiceNotes: (await submittedAudioNotes(ctx, id)).length,
    // The response schema keeps only what a file shows of each.
    comments: await submittedComments(ctx, id, documentKey(ctx, id, row.dekWrapped)),
  };
}

/** Earlier submitted versions, newest first (spec §5.2 历史版本): for the owner and for leaders. */
export async function listVersions(ctx: AppContext, reader: Reader, id: string) {
  const row = await loadDocument(ctx, id);
  const facts = await loadFacts(ctx.db, row);
  if (documentView(reader, facts) === null) throw notFound();
  if (!canOnDocument(reader, DocumentAction.ReadVersions, facts)) throw forbidden();
  if (reader.id !== row.ownerId) await audit(ctx, reader, id);
  const dek = documentKey(ctx, id, row.dekWrapped);
  const rows = await ctx.db
    .select()
    .from(documentVersions)
    .where(eq(documentVersions.documentId, id))
    .orderBy(desc(documentVersions.versionNo));
  return {
    versions: rows.map((v) => ({
      versionNo: v.versionNo,
      createdAt: v.createdAt.toISOString(),
      body: openText(
        dek,
        { ciphertext: v.contentCt, nonce: v.contentNonce },
        fieldAad.documentVersion(id, v.versionNo),
      ),
    })),
  };
}
