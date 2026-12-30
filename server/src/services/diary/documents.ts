/**
 * Diary entries for their owner (spec §5). Every body is sanitised before it's stored, encrypted with the
 * entry's DEK, and bound to its place (content, draft, or version N) so ciphertexts can't be moved around.
 *
 * Writes that count toward a daily limit do so inside their transaction (usage.ts). Each function returns the
 * activity it caused, for the route to record after the transaction has committed.
 */
import { randomUUID } from 'node:crypto';
import { and, desc, eq, gte, isNull, lt, ne, or, sql } from 'drizzle-orm';
import {
  ENTRY_LIMITS,
  ErrorCode,
  inListOrder,
  MAX_VERSIONS,
  samePractices,
  type ActivityKind,
  type Origin,
  type OwnDocument,
  type Practice,
  type WriteOrigin,
  type TodayEntries,
  type WrittenOffline,
} from '@diary/shared';
import type { AppContext } from '../../context.js';
import {
  announcements,
  comments,
  documentAudio,
  documents,
  documentVersions,
  users,
} from '../../db/schema.js';
import { openText, sealText } from '../../domain/crypto/aead.js';
import { fieldAad } from '../../domain/crypto/contexts.js';
import { classFor, classToPostIn } from '../classes.js';
import { monthSpan, todayOf, writtenDay } from '../day.js';
import { inspectBody, type InspectedBody } from '../../domain/diary/sanitize.js';
import { HttpError } from '../../http-errors.js';
import { applyPendingAudio, hasPendingAudio, pendingAudioExists } from './audio-pending.js';
import { documentKey, newDocumentKey } from './keys.js';
import { consumeDaily, LimitReachedError, type Elevated, type Tx } from './usage.js';

export type DocumentRow = typeof documents.$inferSelect;

export interface Written {
  readonly document: OwnDocument;
  /** What to record once the write has committed; null when nothing changed. */
  readonly activity: ActivityKind | null;
  /** A daily warning level this write reached, to flag once it has committed. */
  readonly elevated: Elevated | null;
}

export const notFound = () => new HttpError(404, ErrorCode.NotFound, 'No such entry');

/** Per-entry checks that apply to drafts and submissions alike. */
export function checkSize(body: InspectedBody): void {
  if (body.imageBytes.length > ENTRY_LIMITS.images) throw new LimitReachedError('images');
  if (body.imageBytes.some((b) => b > ENTRY_LIMITS.imageBytes)) {
    throw new HttpError(413, ErrorCode.TooLarge, 'An image is too large', {
      maxImageBytes: ENTRY_LIMITS.imageBytes,
    });
  }
  if (body.bodyBytes > ENTRY_LIMITS.bodyBytes) {
    throw new HttpError(413, ErrorCode.TooLarge, 'The entry is too large', {
      maxBodyBytes: ENTRY_LIMITS.bodyBytes,
    });
  }
}

function seal(dek: Buffer, html: string, aad: string) {
  const { ciphertext, nonce } = sealText(dek, html, aad);
  return { ct: ciphertext, nonce };
}

function stateOf(row: DocumentRow, pendingAudio: boolean): OwnDocument['state'] {
  if (!row.firstSubmittedAt) return 'draft';
  return row.draftCt || pendingAudio ? 'submitted_with_draft' : 'submitted';
}

/** The owner's newest choice of practices: the pending one, or what was submitted (D59). */
const workingPractices = (row: DocumentRow): Practice[] => row.draftPractices ?? row.practices;

/**
 * The practices a write leaves on an entry (D59): only a Diary entry has any, and an app from before them sends
 * none, which keeps the owner's newest choice.
 */
function practicesAfter(row: DocumentRow, sent: readonly Practice[] | undefined): Practice[] {
  if (row.origin !== 'diary') return [];
  return sent ? inListOrder(sent) : workingPractices(row);
}

/**
 * The owner's view of an entry row. `pendingAudio`: whether voice notes were added or removed since the last
 * submission (D35), which counts as a pending change like a text draft.
 */
export function toOwnDocument(
  ctx: AppContext,
  row: DocumentRow,
  pendingAudio: boolean,
): OwnDocument {
  const dek = documentKey(ctx, row.id, row.dekWrapped);
  const submitted =
    row.contentCt && row.contentNonce && row.lastSubmittedAt
      ? {
          title: row.title,
          body: openText(
            dek,
            { ciphertext: row.contentCt, nonce: row.contentNonce },
            fieldAad.documentContent(row.id),
          ),
          practices: row.practices,
          at: row.lastSubmittedAt.toISOString(),
        }
      : null;
  const draft =
    row.draftCt && row.draftNonce && row.draftSavedAt
      ? {
          title: row.draftTitle ?? row.title,
          body: openText(
            dek,
            { ciphertext: row.draftCt, nonce: row.draftNonce },
            fieldAad.documentDraft(row.id),
          ),
          practices: workingPractices(row),
          savedAt: row.draftSavedAt.toISOString(),
        }
      : null;
  return {
    id: row.id,
    diaryDate: row.diaryDate,
    state: stateOf(row, pendingAudio),
    origin: row.origin,
    access: row.access,
    classId: row.classId,
    unsharedByLeader: row.unsharedByLeaderAt !== null,
    homeworkId: row.homeworkId,
    submitted,
    postedAt: row.firstSubmittedAt?.toISOString() ?? null,
    draft,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Locks the writer's row. Every write that could take a day's place (D43) does this before anything else, so
 * the checks below and the writes they guard happen one at a time per writer, always locking the writer
 * before the entry. The unique indexes back the checks up.
 */
export async function lockWriter(tx: Tx, ownerId: string): Promise<void> {
  await tx.select({ id: users.id }).from(users).where(eq(users.id, ownerId)).for('update');
}

/** Entries that count toward the day's places (D43): homework responses never do. */
const countsTowardDay = (ownerId: string, date: string) =>
  and(
    eq(documents.ownerId, ownerId),
    eq(documents.diaryDate, date),
    ne(documents.origin, 'homework'),
  );

/**
 * The writer's entry the class has for `date` (D43): one shared with it, or one a leader stopped sharing (it
 * keeps its place). `exceptId` leaves out the entry being shared or posted.
 */
export async function classPlaceHolder(
  db: Pick<Tx, 'select'>,
  ownerId: string,
  date: string,
  classId: string,
  exceptId?: string,
): Promise<string | null> {
  const [row] = await db
    .select({ id: documents.id })
    .from(documents)
    .where(
      and(
        countsTowardDay(ownerId, date),
        eq(documents.classId, classId),
        or(eq(documents.access, 'course'), sql`${documents.unsharedByLeaderAt} IS NOT NULL`),
        exceptId ? ne(documents.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  return row?.id ?? null;
}

/** The writer's entry written on `date` in the Diary, or in `classId` (posted or not). */
async function writtenOn(
  db: Pick<Tx, 'select'>,
  ownerId: string,
  date: string,
  classId: string | null,
): Promise<string | null> {
  const [row] = await db
    .select({ id: documents.id })
    .from(documents)
    .where(
      and(
        countsTowardDay(ownerId, date),
        classId === null
          ? eq(documents.origin, 'diary')
          : and(eq(documents.origin, 'class'), eq(documents.classId, classId)),
      ),
    )
    .limit(1);
  return row?.id ?? null;
}

const dayHasEntry = (documentId: string) =>
  new HttpError(409, ErrorCode.DayHasEntry, 'You already have this entry for the day', {
    documentId,
  });
export const dayHasSharedEntry = (documentId: string) =>
  new HttpError(409, ErrorCode.DayHasSharedEntry, 'The class already has your entry for that day', {
    documentId,
  });

/** The owner's entry, locked for update; 404 for anyone else's, so existence isn't revealed. */
async function lockOwn(tx: Tx, ownerId: string, id: string): Promise<DocumentRow> {
  const [row] = await tx
    .select()
    .from(documents)
    .where(and(eq(documents.id, id), eq(documents.ownerId, ownerId)))
    .for('update');
  if (!row) throw notFound();
  return row;
}

/**
 * The prompt's class, which its response belongs to (D53). A response (D41) needs a published prompt there and none of the owner's own yet: 404 otherwise, or 409
 * homework_answered naming the existing response. The owner's row is locked, so two first taps on Respond
 * can't both pass; the unique index backs this up.
 */
async function checkCanAnswer(tx: Tx, ownerId: string, homeworkId: string): Promise<string> {
  await tx.select({ id: users.id }).from(users).where(eq(users.id, ownerId)).for('update');
  const [prompt] = await tx
    .select({ id: announcements.id, classId: announcements.classId })
    .from(announcements)
    .where(
      and(
        eq(announcements.id, homeworkId),
        eq(announcements.kind, 'homework'),
        eq(announcements.state, 'published'),
      ),
    );
  if (!prompt) throw new HttpError(404, ErrorCode.NotFound, 'No such homework');
  await classToPostIn(tx, ownerId, prompt.classId);
  const [existing] = await tx
    .select({ id: documents.id })
    .from(documents)
    .where(and(eq(documents.ownerId, ownerId), eq(documents.homeworkId, homeworkId)));
  if (existing) {
    throw new HttpError(409, ErrorCode.HomeworkAnswered, 'You already have a response to this', {
      documentId: existing.id,
    });
  }
  return prompt.classId;
}

/**
 * Creates an entry dated the owner's day (D45), or the day it was written if it waited for a connection (D62),
 * holding the first draft. One Diary entry and one Class entry a
 * day (D43): a second is refused with 409 day_has_entry naming the first, and a Class entry with
 * day_has_shared_entry when a Diary entry already shared that day holds the class's place. Homework
 * responses are outside both rules.
 */
export async function createDocument(
  ctx: AppContext,
  ownerId: string,
  input: {
    title: string;
    body: string;
    practices?: readonly Practice[] | undefined;
    homeworkId?: string | undefined;
    origin?: WriteOrigin;
    classId?: string | undefined;
    written?: WrittenOffline | undefined;
  },
): Promise<Written> {
  const body = inspectBody(input.body);
  checkSize(body);
  const homeworkId = input.homeworkId ?? null;
  const origin: Origin = homeworkId ? 'homework' : (input.origin ?? 'diary');
  const row = await ctx.db.transaction(async (tx) => {
    await lockWriter(tx, ownerId);
    const classId = homeworkId
      ? await checkCanAnswer(tx, ownerId, homeworkId)
      : origin === 'class'
        ? await classToPostIn(tx, ownerId, input.classId)
        : null;
    const now = ctx.clock();
    const { at, day } = await writtenDay(ctx, tx, ownerId, input.written);
    if (origin !== 'homework') {
      const existing = await writtenOn(tx, ownerId, day, classId);
      if (existing) throw dayHasEntry(existing);
      const holder = classId ? await classPlaceHolder(tx, ownerId, day, classId) : null;
      if (holder) throw dayHasSharedEntry(holder);
    }
    const id = randomUUID();
    const { dek, dekWrapped, keyVersion } = newDocumentKey(ctx, id);
    const draft = seal(dek, body.html, fieldAad.documentDraft(id));
    const practices = origin === 'diary' ? inListOrder(input.practices ?? []) : [];
    const [inserted] = await tx
      .insert(documents)
      .values({
        id,
        ownerId,
        title: input.title,
        draftTitle: input.title,
        practices,
        draftPractices: practices,
        diaryDate: day,
        draftCt: draft.ct,
        draftNonce: draft.nonce,
        draftSavedAt: now,
        homeworkId,
        origin,
        classId,
        dekWrapped,
        keyVersion,
        createdAt: at,
        updatedAt: now,
      })
      .returning();
    if (!inserted) throw new Error('insert returned no row');
    return inserted;
  });
  return { document: toOwnDocument(ctx, row, false), activity: 'entry_created', elevated: null };
}

/** My entries for my day so far (D43), for + New and + Write: the Diary's, and one class's from me. */
export async function todayEntries(
  ctx: AppContext,
  ownerId: string,
  asked?: string,
): Promise<TodayEntries> {
  const classId = await classFor(ctx.db, ownerId, asked);
  const { day } = await todayOf(ctx, ctx.db, ownerId);
  const [diary, shared, written] = await Promise.all([
    writtenOn(ctx.db, ownerId, day, null),
    classPlaceHolder(ctx.db, ownerId, day, classId),
    writtenOn(ctx.db, ownerId, day, classId),
  ]);
  // A Diary entry shared today is the class's entry even if a Class draft waits behind it.
  return { date: day, diary, class: shared ?? written };
}

/**
 * The entry to open as today's in Class (D43): today's if there is one; otherwise my newest Class draft never
 * posted (one taken back was seen, and keeps its date), which moves to today, text and all, so I carry on with it (only a never-posted Class draft's date
 * may move: nobody has seen it); otherwise null, and the app starts a new one.
 */
export async function openTodayInClass(
  ctx: AppContext,
  ownerId: string,
  asked?: string,
): Promise<string | null> {
  return ctx.db.transaction(async (tx) => {
    await lockWriter(tx, ownerId);
    const classId = await classToPostIn(tx, ownerId, asked);
    const { day } = await todayOf(ctx, tx, ownerId);
    const today =
      (await classPlaceHolder(tx, ownerId, day, classId)) ??
      (await writtenOn(tx, ownerId, day, classId));
    if (today) return today;
    const [waiting] = await tx
      .select({ id: documents.id })
      .from(documents)
      .where(
        and(
          eq(documents.ownerId, ownerId),
          eq(documents.origin, 'class'),
          eq(documents.classId, classId),
          isNull(documents.firstSubmittedAt),
          // Never posted: posting sets this, and taking back leaves it, so an entry once seen keeps its date.
          isNull(documents.accessDecidedAt),
          lt(documents.diaryDate, day),
        ),
      )
      .orderBy(desc(documents.diaryDate), desc(documents.updatedAt))
      .limit(1)
      .for('update');
    if (!waiting) return null;
    await tx
      .update(documents)
      .set({ diaryDate: day, updatedAt: ctx.clock() })
      .where(eq(documents.id, waiting.id));
    return waiting.id;
  });
}

/**
 * The classes where another entry of the writer's has the place on this entry's day (D43), for the owner's
 * who-can-read choice; none for Class entries and homework responses, which that choice doesn't offer.
 */
export async function classesTaken(ctx: AppContext, row: DocumentRow): Promise<string[]> {
  if (row.origin !== 'diary') return [];
  const rows = await ctx.db
    .selectDistinct({ classId: documents.classId })
    .from(documents)
    .where(
      and(
        countsTowardDay(row.ownerId, row.diaryDate),
        or(eq(documents.access, 'course'), sql`${documents.unsharedByLeaderAt} IS NOT NULL`),
        ne(documents.id, row.id),
      ),
    );
  return rows.flatMap((r) => (r.classId ? [r.classId] : []));
}

interface SaveInput {
  title: string;
  body: string;
  practices?: readonly Practice[] | undefined;
  base?: string | null | undefined;
}

/**
 * Refuses writing based on a version that is no longer the saved one (D60), so a phone's late upload can't quietly
 * replace what was since written on a laptop. The same content is let through: that is a save whose answer got lost.
 */
function checkBase(dek: Buffer, row: DocumentRow, input: SaveInput, html: string): void {
  if (input.base === undefined) return;
  const saved = (row.draftSavedAt ?? row.lastSubmittedAt)?.toISOString() ?? null;
  if (saved === input.base) return;
  const body =
    row.draftCt && row.draftNonce
      ? openText(
          dek,
          { ciphertext: row.draftCt, nonce: row.draftNonce },
          fieldAad.documentDraft(row.id),
        )
      : row.contentCt && row.contentNonce
        ? openText(
            dek,
            { ciphertext: row.contentCt, nonce: row.contentNonce },
            fieldAad.documentContent(row.id),
          )
        : '';
  const same =
    body === html &&
    (row.draftTitle ?? row.title) === input.title &&
    samePractices(workingPractices(row), practicesAfter(row, input.practices));
  if (same) return;
  throw new HttpError(409, ErrorCode.EntryChanged, 'The entry was saved from elsewhere since');
}

/**
 * Saves the owner's working copy (暫存). Leaders keep seeing the last submission. A draft identical to what was
 * submitted clears the pending draft instead, so the entry doesn't look changed. Drafts may exceed the
 * character limit (nothing is ever lost at a limit), but not the photo limit.
 */
export async function saveDraft(
  ctx: AppContext,
  ownerId: string,
  id: string,
  input: SaveInput,
): Promise<Written> {
  const body = inspectBody(input.body);
  checkSize(body);
  const row = await ctx.db.transaction(async (tx) => {
    const current = await lockOwn(tx, ownerId, id);
    const dek = documentKey(ctx, id, current.dekWrapped);
    checkBase(dek, current, input, body.html);
    const now = ctx.clock();
    const practices = practicesAfter(current, input.practices);
    const sameAsSubmitted =
      current.contentCt &&
      current.contentNonce &&
      input.title === current.title &&
      samePractices(practices, current.practices) &&
      openText(
        dek,
        { ciphertext: current.contentCt, nonce: current.contentNonce },
        fieldAad.documentContent(id),
      ) === body.html;
    const draft = sameAsSubmitted ? null : seal(dek, body.html, fieldAad.documentDraft(id));
    const [updated] = await tx
      .update(documents)
      .set({
        draftTitle: draft ? input.title : null,
        draftPractices: draft ? practices : null,
        draftCt: draft?.ct ?? null,
        draftNonce: draft?.nonce ?? null,
        draftSavedAt: draft ? now : null,
        // Before the first submission the title is the working title, and so are the practices.
        ...(current.firstSubmittedAt ? {} : { title: input.title, practices }),
        updatedAt: now,
      })
      .where(eq(documents.id, id))
      .returning();
    if (!updated) throw notFound();
    return { updated, pendingAudio: await hasPendingAudio(tx, id) };
  });
  return {
    document: toOwnDocument(ctx, row.updated, row.pendingAudio),
    activity: null,
    elevated: null,
  };
}

/**
 * 提交 the first time, 更新 afterwards (spec §5.2). An update archives the previously submitted body as a
 * history version, keeping the newest 3. Submitting exactly what's already submitted changes nothing and
 * counts nothing, so a double click is harmless.
 */
export async function submitDocument(
  ctx: AppContext,
  ownerId: string,
  id: string,
  input: SaveInput,
): Promise<Written> {
  const body = inspectBody(input.body);
  checkSize(body);
  if (body.visibleChars > ENTRY_LIMITS.chars) throw new LimitReachedError('chars');

  let activity: ActivityKind | null = null;
  let elevated: Elevated | null = null;
  const row = await ctx.db.transaction(async (tx) => {
    await lockWriter(tx, ownerId);
    const current = await lockOwn(tx, ownerId, id);
    const dek = documentKey(ctx, id, current.dekWrapped);
    checkBase(dek, current, input, body.html);
    const now = ctx.clock();
    const content = seal(dek, body.html, fieldAad.documentContent(id));
    // A Class entry (D43) is posted to the class: the first 提交 shares it, and so does the next change after a
    // leader stopped sharing it. Posting needs the class's place for its day.
    const classEntry = current.origin === 'class';
    const firstAnswer = current.origin === 'homework' && !current.firstSubmittedAt;
    if (((classEntry && current.access !== 'course') || firstAnswer) && current.classId) {
      // Posting needs its author still in the class, and the class not archived.
      await classToPostIn(tx, ownerId, current.classId);
    }
    if (classEntry && !current.firstSubmittedAt && current.classId) {
      const holder = await classPlaceHolder(tx, ownerId, current.diaryDate, current.classId, id);
      if (holder) throw dayHasSharedEntry(holder);
    }
    const posting =
      classEntry && current.access !== 'course'
        ? { access: 'course' as const, accessDecidedBy: ownerId, accessDecidedAt: now }
        : {};
    const practices = practicesAfter(current, input.practices);
    const clearDraft = {
      draftTitle: null,
      draftPractices: null,
      draftCt: null,
      draftNonce: null,
      draftSavedAt: null,
    };

    // Voice notes added or removed since the last submission (D35) are a change, like changed text.
    const audioChanged = await hasPendingAudio(tx, id);
    if (!current.firstSubmittedAt) {
      elevated = await consumeDaily(tx, ctx, ownerId, 'submit');
      activity = 'entry_submitted';
    } else {
      const previous = openText(
        dek,
        {
          ciphertext: current.contentCt ?? Buffer.alloc(0),
          nonce: current.contentNonce ?? Buffer.alloc(0),
        },
        fieldAad.documentContent(id),
      );
      const textChanged = previous !== body.html || current.title !== input.title;
      const practicesChanged = !samePractices(practices, current.practices);
      if (!textChanged && !audioChanged && !practicesChanged) {
        const [unchanged] = await tx
          .update(documents)
          .set(clearDraft)
          .where(eq(documents.id, id))
          .returning();
        return unchanged ?? current;
      }
      elevated = await consumeDaily(tx, ctx, ownerId, 'update');
      activity = 'entry_updated';
      // History keeps text only, so an update that changes only voice notes or practices adds no version.
      if (textChanged) await archiveVersion(tx, id, dek, previous, now);
    }
    await applyPendingAudio(tx, id);

    const [updated] = await tx
      .update(documents)
      .set({
        title: input.title,
        practices,
        contentCt: content.ct,
        contentNonce: content.nonce,
        firstSubmittedAt: current.firstSubmittedAt ?? now,
        lastSubmittedAt: now,
        // An update with a change (text, practices or voice notes) is what a leader's unshare waits for (an unchanged
        // 更新 returned above).
        unsharedByLeaderAt: null,
        // That also frees the place a Diary entry held in the class it was taken out of.
        ...(current.origin === 'diary' && current.access === 'private' ? { classId: null } : {}),
        ...posting,
        ...clearDraft,
        updatedAt: now,
      })
      .where(eq(documents.id, id))
      .returning();
    if (!updated) throw notFound();
    return updated;
  });
  // Every pending voice-note change was applied above, or there was none.
  return { document: toOwnDocument(ctx, row, false), activity, elevated };
}

/**
 * Takes a sent entry back to "only me" (D37): leaders and the class stop seeing it, and what was sent becomes
 * the owner's draft again (a pending draft, if there is one, wins, so no writing is lost). Refused with 409
 * has_comments once someone else has sent a comment: it is a conversation then. A leader's unsent comment
 * doesn't count; it stays with them, hidden, and returns if the entry is sent again. Sharing goes;
 * voice notes become pending additions again, and those waiting to be removed are removed. History versions
 * stay with the entry. The entry row is locked, as comment writes lock it, so a comment can't slip in.
 */
export async function withdrawDocument(
  ctx: AppContext,
  ownerId: string,
  id: string,
): Promise<Written> {
  const row = await ctx.db.transaction(async (tx) => {
    const current = await lockOwn(tx, ownerId, id);
    if (!current.firstSubmittedAt || !current.contentCt || !current.contentNonce) {
      throw new HttpError(409, ErrorCode.InvalidTransition, 'Only a sent entry can be taken back');
    }
    const [comment] = await tx
      .select({ id: comments.id })
      .from(comments)
      .where(
        and(
          eq(comments.documentId, id),
          eq(comments.state, 'submitted'),
          or(isNull(comments.authorId), ne(comments.authorId, ownerId)),
        ),
      )
      .limit(1);
    if (comment) {
      throw new HttpError(409, ErrorCode.HasComments, 'Someone has commented on this entry');
    }
    const dek = documentKey(ctx, id, current.dekWrapped);
    const now = ctx.clock();
    // Before the first 提交 an entry's text lives in the draft fields and `title` is the working title.
    const draft =
      current.draftCt && current.draftNonce
        ? { ct: current.draftCt, nonce: current.draftNonce }
        : seal(
            dek,
            openText(
              dek,
              { ciphertext: current.contentCt, nonce: current.contentNonce },
              fieldAad.documentContent(id),
            ),
            fieldAad.documentDraft(id),
          );
    const title = current.draftCt ? (current.draftTitle ?? current.title) : current.title;
    await tx
      .delete(documentAudio)
      .where(and(eq(documentAudio.documentId, id), eq(documentAudio.pending, 'remove')));
    await tx
      .update(documentAudio)
      .set({ pending: 'add' })
      .where(and(eq(documentAudio.documentId, id), isNull(documentAudio.pending)));
    const [updated] = await tx
      .update(documents)
      .set({
        title,
        draftTitle: title,
        practices: workingPractices(current),
        draftPractices: workingPractices(current),
        draftCt: draft.ct,
        draftNonce: draft.nonce,
        draftSavedAt: current.draftSavedAt ?? now,
        contentCt: null,
        contentNonce: null,
        firstSubmittedAt: null,
        lastSubmittedAt: null,
        access: 'private',
        ...(current.origin === 'diary' && !current.unsharedByLeaderAt ? { classId: null } : {}),
        accessDecidedBy: ownerId,
        accessDecidedAt: now,
        updatedAt: now,
      })
      .where(eq(documents.id, id))
      .returning();
    if (!updated) throw notFound();
    return updated;
  });
  return { document: toOwnDocument(ctx, row, false), activity: null, elevated: null };
}

/** Stores the outgoing body as the next version and drops all but the newest MAX_VERSIONS. */
async function archiveVersion(tx: Tx, documentId: string, dek: Buffer, html: string, now: Date) {
  const [last] = await tx
    .select({ no: sql<number>`coalesce(max(${documentVersions.versionNo}), 0)::int` })
    .from(documentVersions)
    .where(eq(documentVersions.documentId, documentId));
  const versionNo = (last?.no ?? 0) + 1;
  const sealed = seal(dek, html, fieldAad.documentVersion(documentId, versionNo));
  await tx.insert(documentVersions).values({
    id: randomUUID(),
    documentId,
    versionNo,
    contentCt: sealed.ct,
    contentNonce: sealed.nonce,
    createdAt: now,
  });
  await tx
    .delete(documentVersions)
    .where(
      and(
        eq(documentVersions.documentId, documentId),
        lt(documentVersions.versionNo, versionNo - MAX_VERSIONS + 1),
      ),
    );
}

/** When an entry was first posted or, until then, started: the date and time the app shows it with. */
export const datedAt = sql<Date>`coalesce(${documents.firstSubmittedAt}, ${documents.createdAt})`;

/**
 * The owner's entries for one month of their days, in the zone they are in now (D45), newest first, with their
 * comment counts (spec §6.1). `diary_date` plays no part: it is only for the one-a-day rule (D43).
 */
export async function listOwnMonth(ctx: AppContext, ownerId: string, month: string) {
  const { from, to } = await monthSpan(ctx.db, ownerId, month);
  const rows = await ctx.db
    .select({
      id: documents.id,
      title: sql<string>`coalesce(${documents.draftTitle}, ${documents.title})`,
      diaryDate: documents.diaryDate,
      firstSubmittedAt: documents.firstSubmittedAt,
      hasDraft: sql<boolean>`${documents.draftCt} IS NOT NULL OR ${pendingAudioExists}`,
      access: documents.access,
      origin: documents.origin,
      classId: documents.classId,
      commentCount: sql<number>`(count(${comments.id}) FILTER (WHERE ${comments.state} = 'submitted'))::int`,
      unseen: sql<number>`(count(${comments.id}) FILTER (WHERE ${comments.state} = 'submitted' AND ${comments.seenByOwnerAt} IS NULL))::int`,
    })
    .from(documents)
    .leftJoin(comments, eq(comments.documentId, documents.id))
    .where(and(eq(documents.ownerId, ownerId), gte(datedAt, from), lt(datedAt, to)))
    .groupBy(documents.id)
    .orderBy(desc(datedAt), desc(documents.id));
  return {
    documents: rows.map((r) => ({
      id: r.id,
      title: r.title,
      diaryDate: r.diaryDate,
      state: !r.firstSubmittedAt
        ? ('draft' as const)
        : r.hasDraft
          ? ('submitted_with_draft' as const)
          : ('submitted' as const),
      access: r.access,
      origin: r.origin,
      classId: r.classId,
      commentCount: r.commentCount,
      hasUnseenComment: r.unseen > 0,
    })),
  };
}
