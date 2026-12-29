/** Diary entries (spec §5): the owner's, leader's and reader's views, comments and sharing. */
import { z } from 'zod';
import { Access, ShareScope } from './roles.js';
import { ENTRY_LIMITS } from './limits.js';
import { Practice, PRACTICES } from './practices.js';

export const DocumentTitle = z.string().trim().max(ENTRY_LIMITS.titleChars);
/** Rich text from the editor. The server sanitises it; anything outside the editor's allowlist is dropped. */
export const DocumentBody = z.string().max(ENTRY_LIMITS.bodyBytes);

/**
 * Where an entry was written (D43): in the Diary (private until its author sends or shares it), in Class
 * (always for the class), or in answer to a homework prompt (D41; outside the one-a-day rules, even once the
 * prompt is deleted). Fixed when the entry is created.
 */
export const Origin = z.enum(['diary', 'class', 'homework']);
export type Origin = z.infer<typeof Origin>;
/** Where a new entry is written; a homework response says so with `homeworkId` instead. */
export const WriteOrigin = z.enum(['diary', 'class']);
export type WriteOrigin = z.infer<typeof WriteOrigin>;

/**
 * The practices a Diary entry touches on (D59), any number. Ignored for Class entries and homework responses. Apps
 * installed before it leave it out, which keeps what is saved.
 */
const ChosenPractices = z.array(Practice).max(PRACTICES.length).optional();

/** How far back an entry written without a connection can be dated (D62). */
export const WRITTEN_BACK_DAYS = 30;

/**
 * When and where the writer pressed Save on an entry that had to wait for a connection (D62): it is dated then,
 * not when it arrives. The zone is the one they were in, as they may have travelled since.
 */
export const WrittenOffline = z.object({
  at: z.iso.datetime(),
  timeZone: z.string().max(64),
});
export type WrittenOffline = z.infer<typeof WrittenOffline>;

export const CreateDocumentRequest = z.object({
  title: DocumentTitle.default(''),
  body: DocumentBody.default(''),
  practices: ChosenPractices,
  /** Written in the Diary or in Class (D43); ignored for a homework response, whose origin is `homework`. */
  origin: WriteOrigin.default('diary'),
  /** The class a Class entry is written in (D53); the writer's only class if left out. Ignored otherwise. */
  classId: z.uuid().optional(),
  /** Answer this homework prompt (D41). Set only here: an entry never becomes a response later. */
  homeworkId: z.uuid().optional(),
  /** Only for an entry that waited for a connection; left out, it is dated now. */
  written: WrittenOffline.optional(),
});

/** The homework prompt an entry answers (D41), so it can be labelled and linked; null for other entries. */
export const EntryHomework = z.object({ id: z.uuid(), title: z.string() }).nullable();
export type EntryHomework = z.infer<typeof EntryHomework>;

export const SaveDocumentRequest = z.object({
  title: DocumentTitle,
  body: DocumentBody,
  practices: ChosenPractices,
  /**
   * The saved version this was written on (D60): the draft's `savedAt`, else the submitted `at`; null for writing
   * that started as a new entry. If the entry was saved from elsewhere since, with other content, the save is refused
   * with 409 `entry_changed`. Apps from before it leave it out, and overwrite as they always did.
   */
  base: z.iso.datetime().nullable().optional(),
});

export const DocumentIdParams = z.object({ id: z.uuid() });

/**
 * - draft: never submitted; only the owner can see it.
 * - submitted: leaders see it; nothing pending.
 * - submitted_with_draft: submitted, and the owner has changes leaders don't see yet (text or voice notes;
 *   their 更新 is pending).
 */
export const DocumentState = z.enum(['draft', 'submitted', 'submitted_with_draft']);

/** The format voice notes are stored in (D35): MP3, which the app records in every browser and every phone plays. */
export const AudioMime = z.enum(['audio/mpeg']);
export type AudioMime = z.infer<typeof AudioMime>;

/** A voice note on a leader's entry (D35), as readers and other leaders get it: part of the submitted entry. */
export const AudioNote = z.object({
  id: z.uuid(),
  durationMs: z.number().int(),
  createdAt: z.iso.datetime(),
});
export type AudioNote = z.infer<typeof AudioNote>;

/**
 * A voice note as its owner sees it. `pending` says what the next 提交/更新 does with it: `add` makes it part
 * of the entry, `remove` takes it out; null means it is already part of the submitted entry and stays.
 */
export const OwnAudioNote = AudioNote.extend({ pending: z.enum(['add', 'remove']).nullable() });
export type OwnAudioNote = z.infer<typeof OwnAudioNote>;

/** `POST /api/documents/:id/audio?durationMs=`: the recording's length, as the recorder measured it. */
export const AudioUploadQuery = z.object({
  durationMs: z.coerce.number().int().min(1).max(ENTRY_LIMITS.audioMs),
});

export const AudioIdParams = z.object({ id: z.uuid(), audioId: z.uuid() });

/** The owner's view of one entry. */
export const OwnDocument = z.object({
  id: z.uuid(),
  /** The writer's day the entry was created (D45), for the one-a-day rule; the app shows `postedAt` or `createdAt`. */
  diaryDate: z.iso.date(),
  state: DocumentState,
  /** Written in the Diary, in Class or for homework (D43). A Class entry is always for the class once posted. */
  origin: Origin,
  access: Access,
  /**
   * The class it is for (D53): where it was written, its prompt's, or the one a Diary entry is shared with (kept
   * while a leader's unshare stands). Null for a Diary entry not shared.
   */
  classId: z.uuid().nullable(),
  /**
   * A leader stopped sharing this entry and it hasn't been updated since; sharing it again waits for the
   * next 更新 with a change.
   */
  unsharedByLeader: z.boolean(),
  /** The homework prompt it answers (D41); null for an ordinary entry. */
  homeworkId: z.uuid().nullable(),
  /** What leaders currently see; null until the first 提交. */
  submitted: z
    .object({
      title: z.string(),
      body: z.string(),
      practices: z.array(Practice),
      at: z.iso.datetime(),
    })
    .nullable(),
  /** When it was first submitted, for its date in Class; null until then. */
  postedAt: z.iso.datetime().nullable(),
  /** The owner's working copy, if it differs from what was submitted; null when there's nothing pending. */
  draft: z
    .object({
      title: z.string(),
      body: z.string(),
      practices: z.array(Practice),
      savedAt: z.iso.datetime(),
    })
    .nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type OwnDocument = z.infer<typeof OwnDocument>;

/** A submitted comment, as everyone who can read the entry sees it (spec §5.4, D44). */
export const SubmittedComment = z.object({
  id: z.uuid(),
  /** Written by the entry's author (D44: any number of their own comments, none a reply to anyone's). */
  byOwner: z.boolean(),
  /** The writing leader's colour number (see `EntryAuthor`); null once they are no longer a leader. */
  authorColour: z.number().int().nullable(),
  /** "family given", or the username without a name; null only for a comment from before D47 kept no author. */
  authorName: z.string().nullable(),
  /** The writer's account was deleted (D47): shown greyed, with Former. */
  authorFormer: z.boolean(),
  /** Written by a TA rather than a leader (D41). */
  authorTa: z.boolean(),
  submittedAt: z.iso.datetime(),
  body: z.string(),
});
export type SubmittedComment = z.infer<typeof SubmittedComment>;

/** My own comment on an entry (D44: one per reader); only I see it while it's a draft. */
export const MyComment = z.object({
  body: z.string(),
  state: z.enum(['draft', 'submitted']),
  submittedAt: z.iso.datetime().nullable(),
  updatedAt: z.iso.datetime(),
  /** A class admin unpublished it back to me (D44); shown until it is sent again. */
  unpublished: z.boolean(),
  /** Unpublished and not edited since: sending it again needs a change first (D44). */
  needsChange: z.boolean(),
});
export type MyComment = z.infer<typeof MyComment>;

/** One of the author's own comments on their entry (D44: any number), in any state. */
export const OwnComment = MyComment.extend({ id: z.uuid() });
export type OwnComment = z.infer<typeof OwnComment>;

export const CommentIdParams = z.object({ id: z.uuid(), commentId: z.uuid() });

/** `GET /api/documents/:id` for the owner: everything, plus submitted comments with a "new" marker. */
export const OwnerEntryView = OwnDocument.extend({
  view: z.literal('owner'),
  /** Everyone else's submitted comments, oldest first. */
  comments: z.array(
    SubmittedComment.extend({
      /** Submitted since the owner last opened the entry (drives the 有新批注 marker). */
      isNew: z.boolean(),
    }),
  ),
  /** My own comments on my entry (D44), in any state, oldest first; never among `comments`. */
  ownComments: z.array(OwnComment),
  /** Voice notes (D35), oldest first, including those waiting for 提交/更新. */
  audio: z.array(OwnAudioNote),
  homework: EntryHomework,
  /**
   * The classes that already have another of my entries for this entry's day (D43: written there, or a Diary
   * entry shared with it), so this one can't be shared with them.
   */
  classesTaken: z.array(z.uuid()),
});

/**
 * `GET /api/documents/today`: my entries for my day so far (D43), so + New and + Write can open them.
 * `class` is the entry the class has from me today: one written there, or a Diary entry shared with it.
 */
export const TodayEntries = z.object({
  date: z.iso.date(),
  diary: z.uuid().nullable(),
  class: z.uuid().nullable(),
});
export type TodayEntries = z.infer<typeof TodayEntries>;

/**
 * `POST /api/documents/today/class`: the entry to open for today in Class. Today's if there is one;
 * otherwise my newest Class draft never posted, moved to today so I can carry on (D43); otherwise null, and
 * the app starts a new one.
 */
export const TodayClassEntry = z.object({ id: z.uuid().nullable() });

/**
 * Whose entry it is, as leaders and readers see it. `leaderColour`: for a COURSE_LEADER, their number in the
 * order leaders were added (0, 1, …), which the app maps to the leader's own colour; null for a student.
 */
export const EntryAuthor = z.object({
  id: z.uuid(),
  username: z.string(),
  name: z.string(),
  leaderColour: z.number().int().nullable(),
  /** A TA rather than a leader (D41); false for students. */
  ta: z.boolean(),
  /** A deleted account (D47): shown greyed, with Former, and without a leader's colour. */
  former: z.boolean(),
  /** Has a profile photo, at `GET /api/people/:id/photo`; otherwise the app shows their initials. */
  hasPhoto: z.boolean(),
});

export const PersonIdParams = z.object({ id: z.uuid() });

/**
 * `GET /api/documents/:id` for a leader (not the owner): the last submitted version only, never the owner's
 * draft; other leaders' submitted comments; and this leader's own comment.
 */
export const LeaderEntryView = z.object({
  view: z.literal('leader'),
  id: z.uuid(),
  diaryDate: z.iso.date(),
  access: Access,
  /** The class it is for (D53), which I may not be in: a leader also reads what their students share elsewhere. */
  classId: z.uuid().nullable(),
  /** Shared with a class I run, so I may stop sharing it (D53); a leader can read more than that. */
  canUnshare: z.boolean(),
  author: EntryAuthor,
  title: z.string(),
  body: z.string(),
  /** The practices it touches on (D59), as last submitted. */
  practices: z.array(Practice),
  /** When it was first submitted; the app dates the entry by it, in the reader's own zone. */
  postedAt: z.iso.datetime(),
  submittedAt: z.iso.datetime(),
  comments: z.array(SubmittedComment),
  myComment: MyComment.nullable(),
  /** The submitted entry's voice notes (D35), oldest first. */
  audio: z.array(AudioNote),
  homework: EntryHomework,
});

/**
 * `GET /api/documents/:id` for any other signed-in user, when the entry is shared with them (spec §5.3): the last
 * submitted version and the submitted comments. Never drafts, history or draft comments.
 */
export const ReaderEntryView = z.object({
  view: z.literal('reader'),
  id: z.uuid(),
  diaryDate: z.iso.date(),
  author: EntryAuthor,
  title: z.string(),
  body: z.string(),
  /** The practices it touches on (D59), as last submitted. */
  practices: z.array(Practice),
  /** When it was first submitted; the app dates the entry by it, in the reader's own zone. */
  postedAt: z.iso.datetime(),
  submittedAt: z.iso.datetime(),
  comments: z.array(SubmittedComment),
  /** My own comment (D44: every reader may write one); never among `comments`. */
  myComment: MyComment.nullable(),
  /** The submitted entry's voice notes (D35), oldest first. */
  audio: z.array(AudioNote),
  homework: EntryHomework,
});

export const EntryView = z.discriminatedUnion('view', [
  OwnerEntryView,
  LeaderEntryView,
  ReaderEntryView,
]);
export type EntryView = z.infer<typeof EntryView>;

/** 暫存 (`draft`) or 提交 (`submitted`) the leader's comment. A submitted comment needs some text or a photo. */
export const SaveCommentRequest = z.object({
  body: DocumentBody,
  state: z.enum(['draft', 'submitted']),
});

/**
 * Sharing changes (spec §5.3, docs/ARCHITECTURE.md §7.2): the author shares or unshares; a leader can only
 * unshare. The server decides who may do which.
 */
export const AccessChangeRequest = z.discriminatedUnion('action', [
  z.object({ action: z.literal('share'), scope: ShareScope, classId: z.uuid().optional() }),
  z.object({ action: z.literal('unshare') }),
]);
export const AccessChangeResponse = z.object({ access: Access });

/** `YYYY-MM`, a calendar month. */
export const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

/** `GET documents/today` and `POST documents/today/class`: which class (D53); my only one if left out. */
export const TodayQuery = z.object({ classId: z.uuid().optional() });

export const MyDocumentsQuery = z.object({ month: Month });

/**
 * `GET /api/documents/open`: the 開放日記 list for one month (of the reader's days, by posting time), or every shared response to one homework
 * prompt (D41), whatever its month.
 */
export const OpenDocumentsQuery = z
  .object({
    month: Month.optional(),
    homework: z.uuid().optional(),
    /** With `month`: which class (D53); the reader's only one if left out. */
    classId: z.uuid().optional(),
  })
  .refine((q) => (q.month === undefined) !== (q.homework === undefined), {
    message: 'Give a month or a homework prompt',
  });

/** One row of 開放日記; content comes from `GET /api/documents/:id` when the row comes into view. */
export const OpenDocumentRow = z.object({
  id: z.uuid(),
  title: z.string(),
  /** The writer's own day (D45). Only for the one-a-day rule: the app shows `postedAt`. */
  diaryDate: z.iso.date(),
  /** When it was first submitted: its order, and its date in the reader's zone; an update doesn't change it. */
  postedAt: z.iso.datetime(),
  author: EntryAuthor,
  /** Submitted comments (spec §6.1's comment mark). */
  commentCount: z.number().int(),
});

/** Entries shared with the reader in one month, last posted first. */
export const OpenDocumentList = z.object({
  documents: z.array(OpenDocumentRow),
});

export const MyDocumentList = z.object({
  documents: z.array(
    z.object({
      id: z.uuid(),
      /** The newest title the owner wrote (the draft's, if there is one). */
      title: z.string(),
      diaryDate: z.iso.date(),
      state: DocumentState,
      access: Access,
      /**
       * Where it was written (D43). The Diary shows `diary` entries by default; Class entries and homework
       * responses only under All my writing (D42). A response keeps `homework` after its prompt is deleted.
       */
      origin: Origin,
      classId: z.uuid().nullable(),
      commentCount: z.number().int(),
      hasUnseenComment: z.boolean(),
    }),
  ),
});

export const DocumentVersions = z.object({
  versions: z.array(
    z.object({ versionNo: z.number().int(), createdAt: z.iso.datetime(), body: z.string() }),
  ),
});

/** SYS_ADMIN document management (spec §6.5.2): metadata only, never content or comments. */
export const AdminDocumentQuery = z.object({
  /** Finds the author by name, username or email, as the user search does (`AdminUserListQuery`). */
  username: z.string().trim().max(64).optional(),
  date: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(100).default(20),
});
export const AdminDocumentList = z.object({
  documents: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      diaryDate: z.iso.date(),
      ownerId: z.uuid(),
      ownerUsername: z.string(),
      ownerName: z.string(),
      state: DocumentState,
      access: Access,
      createdAt: z.iso.datetime(),
      updatedAt: z.iso.datetime(),
    }),
  ),
  total: z.number().int(),
  page: z.number().int(),
  size: z.number().int(),
});
