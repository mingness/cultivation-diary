/**
 * Course announcements (公告, spec §6.7, D32): leaders post to the whole class; diary members read them and
 * reply in one thread everyone in the class sees.
 */
import { z } from 'zod';
import { InClass } from './classes.js';
import { DocumentBody, DocumentTitle, EntryAuthor, Month } from './diary.js';
import { ANNOUNCEMENT_LIMITS, visibleCharCount } from './limits.js';

export const AnnouncementState = z.enum(['draft', 'published']);
export type AnnouncementState = z.infer<typeof AnnouncementState>;

/** A notice, or a homework prompt students answer with an entry (D41). Fixed once published. */
export const AnnouncementKind = z.enum(['notice', 'homework']);
export type AnnouncementKind = z.infer<typeof AnnouncementKind>;

/**
 * The caller's own response to a homework prompt (D41): `draft` until sent, then `sent`. Whether a class admin
 * has read it isn't shown to its author, and responses take no comments (D48). Nobody sees anyone else's.
 */
/**
 * The caller's own response to a homework prompt, and who can read it (D37): `me` (never sent, or taken back),
 * `admins` (the leaders and TAs) or `class` (shared with the class too). Saved but unsent is a private answer,
 * not a draft: nothing more is asked of it.
 */
export const MyHomeworkResponse = z.object({
  documentId: z.uuid(),
  audience: z.enum(['me', 'admins', 'class']),
});
export type MyHomeworkResponse = z.infer<typeof MyHomeworkResponse>;

export const AnnouncementIdParams = z.object({ id: z.uuid() });
export const ReplyIdParams = z.object({ id: z.uuid() });

/**
 * Create (`POST /api/announcements`) or save (`PUT /api/announcements/:id`) an announcement. The body is rich
 * text, sanitised like an entry. Publishing needs a title; a published announcement can't go back to a draft.
 */
export const SaveAnnouncementRequest = z.object({
  title: DocumentTitle,
  body: DocumentBody,
  state: AnnouncementState,
  pinned: z.boolean().default(false),
  kind: AnnouncementKind.default('notice'),
  /** Homework only: a date; once the reader's day is past it, the prompt leaves Class's pinned section. */
  dueOn: z.iso.date().nullable().default(null),
  /** The class it is posted to (D53), fixed at creation; the author's only class if left out. */
  classId: z.uuid().optional(),
});

/**
 * A reply: plain text, never markup. Up to `ANNOUNCEMENT_LIMITS.replyChars` visible characters; the raw cap
 * only stops oversized requests before they are counted.
 */
export const ReplyBody = z
  .string()
  .trim()
  .min(1)
  .max(ANNOUNCEMENT_LIMITS.replyChars * 4)
  .refine((text) => visibleCharCount(text) <= ANNOUNCEMENT_LIMITS.replyChars, {
    message: `At most ${ANNOUNCEMENT_LIMITS.replyChars} characters`,
  });
export const SaveReplyRequest = z.object({ body: ReplyBody });

/** How many of the class have opened an announcement (leaders only; never who, in the spirit of D14). */
export const SeenBy = z.object({
  read: z.number().int(),
  /** The diary members other than the author. */
  of: z.number().int(),
});

/** An announcement in a list: everything but the body and the replies. */
export const AnnouncementSummary = z.object({
  id: z.uuid(),
  /** The class it was posted to (D53). */
  classId: z.uuid(),
  title: z.string(),
  state: AnnouncementState,
  /** "family given", or the username without a name; null only for one from before D47 kept no author. */
  authorName: z.string().nullable(),
  /** Posted by a TA rather than a leader (D41). */
  authorTa: z.boolean(),
  /** The author's account was deleted (D47): shown greyed, with Former. */
  authorFormer: z.boolean(),
  /** The caller wrote it (only its author may edit it). */
  mine: z.boolean(),
  publishedAt: z.iso.datetime().nullable(),
  /** Set when the author changed a published announcement's title or body (shown as 已編輯). */
  editedAt: z.iso.datetime().nullable(),
  pinned: z.boolean(),
  kind: AnnouncementKind,
  dueOn: z.iso.date().nullable(),
  /** Homework: the caller's own response, or null if they haven't started one. Null for notices. */
  myResponse: MyHomeworkResponse.nullable(),
  /** Homework: responses their authors shared with the class. 0 for notices. */
  sharedResponses: z.number().int(),
  replyCount: z.number().int(),
  /** Never opened, or replies from others since the caller last opened it. Always false for drafts. */
  unread: z.boolean(),
  /** Leaders only, and only for published announcements. */
  seenBy: SeenBy.optional(),
});
export type AnnouncementSummary = z.infer<typeof AnnouncementSummary>;

export const Reply = z.object({
  id: z.uuid(),
  authorName: z.string(),
  /** The writer's account was deleted (D47): shown greyed, with Former. */
  authorFormer: z.boolean(),
  /** The writer is a class admin now, so their answer is marked as a leader's or a TA's; null for students. */
  authorAdmin: z.enum(['leader', 'ta']).nullable(),
  mine: z.boolean(),
  /** Plain text: show it as text, never as HTML. */
  body: z.string(),
  createdAt: z.iso.datetime(),
  editedAt: z.iso.datetime().nullable(),
  /** From someone else, since the caller last opened the announcement. */
  isNew: z.boolean(),
});
export type Reply = z.infer<typeof Reply>;

/** `GET /api/announcements/:id`: the announcement with its body and replies, oldest reply first. */
export const AnnouncementView = AnnouncementSummary.extend({
  body: z.string(),
  replies: z.array(Reply),
});
export type AnnouncementView = z.infer<typeof AnnouncementView>;

export const AnnouncementsQuery = InClass.extend({ month: Month });

/**
 * `GET /api/announcements?month=`: the class page's announcements for one month of the reader's days (by publish time, D45),
 * newest first. Pinned ones come back in `pinned` whatever the month, and are left out of `announcements`;
 * a leader's own drafts come back in `drafts` (empty for everyone else).
 */
export const AnnouncementList = z.object({
  pinned: z.array(AnnouncementSummary),
  announcements: z.array(AnnouncementSummary),
  drafts: z.array(AnnouncementSummary),
});

/** `GET /api/announcements/unread`: the 課堂 tab's badge. */
export const UnreadAnnouncements = z.object({
  count: z.number().int(),
  /** The same count per class ID (D53), for the tabs; a class with none is left out. */
  byClass: z.record(z.string(), z.number().int()),
});

/** SYS_ADMIN's announcement list (spec §6.5.2): metadata only, never bodies, recordings or replies. */
export const AdminAnnouncementQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(100).default(20),
});
export const AdminAnnouncementList = z.object({
  announcements: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      /** The class it was posted to (D53). */
      className: z.string(),
      /** Null once the leader's account is deleted. */
      authorUsername: z.string().nullable(),
      authorName: z.string().nullable(),
      state: AnnouncementState,
      kind: AnnouncementKind,
      pinned: z.boolean(),
      publishedAt: z.iso.datetime().nullable(),
      replyCount: z.number().int(),
      createdAt: z.iso.datetime(),
      updatedAt: z.iso.datetime(),
    }),
  ),
  total: z.number().int(),
  page: z.number().int(),
  size: z.number().int(),
});

/**
 * `GET /api/homework/open`: published prompts, not the caller's own, that they haven't sent a response to or
 * hidden (D41, D42), newest first, due date or not. `draftId` is their unsent response, if they started one.
 */
export const OpenHomeworkList = z.object({
  homework: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      dueOn: z.iso.date().nullable(),
      publishedAt: z.iso.datetime(),
      draftId: z.uuid().nullable(),
    }),
  ),
});
export type OpenHomeworkList = z.infer<typeof OpenHomeworkList>;

/**
 * `GET /api/homework/:id/responses` (class admins only, D41): every student, and anyone else who responded,
 * with where their response stands. A draft counts as `not_sent` (drafts are the owner's alone), so
 * `documentId` is set only once it's sent. `reviewers` are the class admins who opened the version last sent.
 */
export const HomeworkResponses = z.object({
  responses: z.array(
    z.object({
      person: EntryAuthor,
      state: z.enum(['not_sent', 'sent', 'reviewed']),
      documentId: z.uuid().nullable(),
      reviewers: z.array(z.string()),
    }),
  ),
});
export type HomeworkResponses = z.infer<typeof HomeworkResponses>;
