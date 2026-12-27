/**
 * Class admins' lists in Class (D42, docs/ARCHITECTURE.md §8.17; formerly the review screen, spec §6.3).
 */
import { z } from 'zod';
import { Access } from './roles.js';
import { EntryAuthor, Month } from './diary.js';

/**
 * One of: a month's entries sent to leaders only (`month` and `audience=leaders`, all of them, newest first),
 * or the entries this class admin hasn't read yet (`unread=true`, paged).
 */
export const LeaderDocumentsQuery = z
  .object({
    month: Month.optional(),
    audience: z.literal('leaders').optional(),
    unread: z.literal('true').optional(),
    /** Which class (D53); the caller's only one if left out. */
    classId: z.uuid().optional(),
    page: z.coerce.number().int().min(1).default(1),
    size: z.coerce.number().int().min(1).max(100).default(20),
  })
  .refine((q) => (q.unread !== undefined) !== (q.month !== undefined && q.audience !== undefined), {
    message: 'Give one of: month and audience=leaders; unread=true',
  });

/**
 * - none: this leader hasn't written anything.
 * - draft: this leader has a saved, unsubmitted comment (尚未提交).
 * - submitted: this leader's comment is visible to the owner.
 */
export const MyCommentState = z.enum(['none', 'draft', 'submitted']);

export const LeaderDocumentRow = z.object({
  id: z.uuid(),
  /** The submitted title; a pending title change stays hidden until the owner's 更新. */
  title: z.string(),
  diaryDate: z.iso.date(),
  author: EntryAuthor,
  access: Access,
  myCommentState: MyCommentState,
  /** Another leader has submitted a comment. */
  otherLeaderCommented: z.boolean(),
  /**
   * Submitted (or updated) since this leader last opened it, or never opened by them; always false for the
   * leader's own entries. Based on the read audit, so entries older than its 90 days don't count.
   */
  unread: z.boolean(),
  /** When it was first submitted, which orders a month's list; a later update doesn't move it. */
  postedAt: z.iso.datetime(),
  /** When it was last submitted or updated. */
  submittedAt: z.iso.datetime(),
});

export const LeaderDocumentList = z.object({
  documents: z.array(LeaderDocumentRow),
  /** Rows matching the query, for page navigation. */
  total: z.number().int(),
  page: z.number().int(),
  size: z.number().int(),
});
