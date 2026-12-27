/**
 * Sharing changes on an entry (spec §5.3, docs/ARCHITECTURE.md §7.2): the author shares or unshares; a leader
 * can only unshare, on their own entries too. Metadata only; no content.
 */
import { eq } from 'drizzle-orm';
import { ErrorCode, type Access } from '@diary/shared';
import type { AppContext } from '../context.js';
import { documents } from '../db/schema.js';
import { canOnDocument, documentView, DocumentAction, type Actor } from '../domain/authz/policy.js';
import { transitionAccess, type AccessEvent } from '../domain/diary/sharing.js';
import { forbidden, HttpError } from '../http-errors.js';
import { classToPostIn, loadFacts } from './classes.js';
import { classPlaceHolder, dayHasSharedEntry, lockWriter } from './diary/documents.js';

/**
 * Applies one sharing change and returns the new state. 404 if the actor can't see the entry, 403 if they may
 * not make this kind of change, 409 if the entry's state doesn't allow it (e.g. unsharing a private entry, or
 * sharing one a leader unshared before the author has updated it). The entry row is locked, so an author
 * sharing while a leader unshares can't leave the lock and the state disagreeing. Sharing also needs the
 * class's place for the entry's day (D43): 409 day_has_shared_entry names the entry that has it.
 */
export async function changeAccess(
  ctx: AppContext,
  actor: Actor,
  documentId: string,
  event: AccessEvent,
): Promise<Access> {
  return ctx.db.transaction(async (tx) => {
    // Only the author shares, so the writer to lock (before the entry, as every day's-place write does) is the
    // actor; for anyone else the policy refuses below.
    if (event.kind === 'share') await lockWriter(tx, actor.id);
    const [doc] = await tx
      .select({
        ownerId: documents.ownerId,
        firstSubmittedAt: documents.firstSubmittedAt,
        access: documents.access,
        homeworkId: documents.homeworkId,
        unsharedByLeaderAt: documents.unsharedByLeaderAt,
        origin: documents.origin,
        classId: documents.classId,
        diaryDate: documents.diaryDate,
      })
      .from(documents)
      .where(eq(documents.id, documentId))
      .for('update');
    if (!doc) throw new HttpError(404, ErrorCode.NotFound, 'No such entry');
    const facts = await loadFacts(tx, doc);
    const view = documentView(actor, facts);
    if (view === null) throw new HttpError(404, ErrorCode.NotFound, 'No such entry');
    const action = event.kind === 'share' ? DocumentAction.Share : DocumentAction.Unshare;
    if (!canOnDocument(actor, action, facts)) throw forbidden();

    // A response goes to its prompt's class; a Diary entry to the class its author names, which they must be in.
    const target =
      event.kind !== 'share'
        ? null
        : doc.origin === 'homework' && doc.classId !== null
          ? await classToPostIn(tx, doc.ownerId, doc.classId)
          : await classToPostIn(tx, doc.ownerId, event.classId);
    // A leader unsharing their own entry acts as its author, so nothing stops them sharing it again.
    const party = view === 'owner' ? 'owner' : 'leader';
    const result = transitionAccess(
      {
        ...facts,
        unsharedByLeader: doc.unsharedByLeaderAt !== null,
        classEntry: doc.origin === 'class',
        sameClass: target === doc.classId,
      },
      event,
      party,
    );
    if (!result.ok) {
      if (result.reason === 'not_submitted') {
        throw new HttpError(409, ErrorCode.NotSubmitted, 'Only a submitted entry can be shared');
      }
      if (result.reason === 'unshared_by_leader') {
        throw new HttpError(
          409,
          ErrorCode.UnsharedByLeader,
          'A leader stopped sharing this entry; update it to share it again',
        );
      }
      throw new HttpError(
        409,
        ErrorCode.InvalidTransition,
        `Can't ${event.kind} from ${doc.access}`,
        {
          access: doc.access,
        },
      );
    }
    if (target !== null && doc.origin !== 'homework') {
      const holder = await classPlaceHolder(tx, doc.ownerId, doc.diaryDate, target, documentId);
      if (holder) throw dayHasSharedEntry(holder);
    }
    const now = ctx.clock();
    await tx
      .update(documents)
      .set({
        access: result.next,
        // Shared: the class named. Its author taking back a Diary entry frees the class's place; a leader's
        // unshare keeps it (D43).
        ...(target !== null
          ? { classId: target }
          : doc.origin === 'diary' && !result.unsharedByLeader
            ? { classId: null }
            : {}),
        accessDecidedBy: actor.id,
        accessDecidedAt: now,
        ...(result.unsharedByLeader ? { unsharedByLeaderAt: now } : {}),
      })
      .where(eq(documents.id, documentId));
    return result.next;
  });
}
