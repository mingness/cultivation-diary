/**
 * Downloading writing as a Word file (D63). The server only lists what matches and hands over one item at a time;
 * the app builds the file, so no request grows with the size of the download.
 */
import { z } from 'zod';
import { EntryHomework, Month, SubmittedComment } from './diary.js';
import { AnnouncementKind, Reply } from './announcements.js';
import { Practice } from './practices.js';

/** `GET /api/downloads/mine`: my own entries; every month if `month` is left out. */
export const MyDownloadQuery = z.object({
  month: Month.optional(),
  /** `diary`: written in the Diary. `all`: my Class entries and homework responses too. */
  show: z.enum(['diary', 'all']).default('diary'),
});

/** What Community's type filter shows (D42); `leaders` is a class leader's To leaders. */
export const ClassDownloadType = z.enum(['all', 'announcements', 'homework', 'diaries', 'leaders']);
export type ClassDownloadType = z.infer<typeof ClassDownloadType>;

/** `GET /api/downloads/class`: Community's filters; every month if neither `month` nor `date` is given. */
export const ClassDownloadQuery = z
  .object({
    classId: z.uuid(),
    type: ClassDownloadType.default('all'),
    month: Month.optional(),
    /** One of the reader's days, instead of a month. */
    date: z.iso.date().optional(),
    /** Only this author's entries; announcements aren't narrowed, as in Community. */
    user: z.uuid().optional(),
  })
  .refine((q) => q.month === undefined || q.date === undefined, {
    message: 'Give a month or a date, not both',
  });

/** What matches, in the order it was posted, oldest first. */
export const DownloadList = z.object({
  items: z.array(z.object({ kind: z.enum(['entry', 'announcement']), id: z.uuid() })),
});
export type DownloadList = z.infer<typeof DownloadList>;

export const DownloadEntryQuery = z.object({
  /** For my own file: my entry as my Diary shows it, with unpublished changes. Ignored for anyone else's. */
  own: z.stringbool().default(false),
});

/** One entry's part of the file. */
export const DownloadEntry = z.object({
  id: z.uuid(),
  authorName: z.string(),
  title: z.string(),
  body: z.string(),
  practices: z.array(Practice),
  /** When it was first posted or, for one never sent, started. */
  at: z.iso.datetime(),
  homework: EntryHomework,
  /** How many voice notes it has; a document can't hold them, so the file says so. */
  voiceNotes: z.number().int(),
  /** Everyone's submitted comments, the author's included, oldest first. */
  comments: z.array(
    SubmittedComment.pick({
      authorName: true,
      authorColour: true,
      authorTa: true,
      authorFormer: true,
      submittedAt: true,
      body: true,
    }),
  ),
});
export type DownloadEntry = z.infer<typeof DownloadEntry>;

/** One announcement's part of the file. */
export const DownloadAnnouncement = z.object({
  id: z.uuid(),
  authorName: z.string().nullable(),
  title: z.string(),
  body: z.string(),
  kind: AnnouncementKind,
  dueOn: z.iso.date().nullable(),
  at: z.iso.datetime(),
  /** Plain text, oldest first. */
  replies: z.array(
    Reply.pick({
      authorName: true,
      authorFormer: true,
      authorAdmin: true,
      createdAt: true,
      body: true,
    }),
  ),
});
export type DownloadAnnouncement = z.infer<typeof DownloadAnnouncement>;
