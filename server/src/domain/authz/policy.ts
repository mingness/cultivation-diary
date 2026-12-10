/**
 * Who may see and do what (docs/ARCHITECTURE.md §7). Pure functions over plain facts, so every rule is
 * unit-tested directly and every route asks the same questions. Default deny: anything not granted here is
 * refused.
 *
 * Two kinds of question:
 *  - Role capabilities, for whole areas of the app (e.g. "can open the SYS_ADMIN user list").
 *  - Document rules, which also depend on the actor's relation to one entry and that entry's state.
 */
import { isClassAdmin, type Access, type Role } from '@diary/shared';

export interface Actor {
  readonly id: string;
  readonly role: Role;
}

/** The facts about a diary entry that permissions depend on. Never includes content. */
export interface DocumentFacts {
  readonly ownerId: string;
  /** True once the owner has submitted at least once. Leaders never see a never-submitted entry. */
  readonly submitted: boolean;
  readonly access: Access;
  /** It answers a homework prompt (D41): leaders and TAs read it once it's sent. */
  readonly homework: boolean;
}

/** The facts from an entry's stored columns; every service builds them here, so none is forgotten. */
export function documentFacts(row: {
  readonly ownerId: string;
  readonly firstSubmittedAt: Date | null;
  readonly access: Access;
  readonly homeworkId: string | null;
}): DocumentFacts {
  return {
    ownerId: row.ownerId,
    submitted: row.firstSubmittedAt !== null,
    access: row.access,
    homework: row.homeworkId !== null,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Role capabilities

export const Capability = {
  /** Write one's own diary entries. */
  WriteDiary: 'diary.write',
  /** List and read entries their authors have shared (開放日記). */
  ReadOpenDiaries: 'diary.read_open',
  /** The review screens: calendar, day lists, comments, unsharing (class admins; what a TA sees is narrower). */
  LeaderReview: 'leader.review',
  ManageUsers: 'admin.users',
  ManagePasswordResets: 'admin.password_resets',
  /** Document metadata only: title, date, owner, state. Never content. */
  ManageDocuments: 'admin.documents',
  ManageCount: 'admin.count',
  /** Activity log, summary and Attention list: metadata only (spec §6.5.5). */
  ReviewActivity: 'admin.activity',
  /** Report and view 報數. */
  Count: 'count.participate',
  /** Set what is recited, the goal, and start counting again (spec §7.5, D40). */
  SetRecitation: 'count.recitation',
  /** Translate text the actor is already allowed to read. */
  Translate: 'translate',
  /** Read the class's announcements and reply to them (課堂, D32). */
  ReadAnnouncements: 'announcements.read',
  /** Write, publish, pin and delete announcements, and delete any reply (moderation). */
  PostAnnouncements: 'announcements.post',
  /** Announcement metadata only: title, author, state, times. Never bodies or replies. */
  ManageAnnouncements: 'admin.announcements',
} as const;
export type Capability = (typeof Capability)[keyof typeof Capability];

const C = Capability;

// Leaders may keep their own diary too (D19). TAs run the class as leaders do (D41); which entries they reach
// is narrower, and that is `documentView`'s job, not a capability.
const CLASS_ADMIN: ReadonlySet<Capability> = new Set([
  C.WriteDiary,
  C.ReadOpenDiaries,
  C.LeaderReview,
  C.ReadAnnouncements,
  C.PostAnnouncements,
  C.Count,
  C.SetRecitation,
  C.Translate,
]);

const ROLE_CAPABILITIES: Readonly<Record<Role, ReadonlySet<Capability>>> = {
  NORMAL_USER: new Set([
    C.WriteDiary,
    C.ReadOpenDiaries,
    C.ReadAnnouncements,
    C.Count,
    C.Translate,
  ]),
  TA: CLASS_ADMIN,
  COURSE_LEADER: CLASS_ADMIN,
  // SYS_ADMIN never gets anything that reads diary content: no diary, no open diaries, no translation.
  SYS_ADMIN: new Set([
    C.ManageUsers,
    C.ManagePasswordResets,
    C.ManageDocuments,
    C.ManageAnnouncements,
    C.ManageCount,
    C.ReviewActivity,
    C.Count,
    C.SetRecitation,
  ]),
};

export function hasCapability(actor: Actor, capability: Capability): boolean {
  return ROLE_CAPABILITIES[actor.role].has(capability);
}

// ---------------------------------------------------------------------------------------------------------
// Documents

/**
 * How much of an entry the actor may see:
 *  - `owner`: everything, including the unsubmitted draft and history.
 *  - `leader`: the last submitted content, history, all submitted comments and their own draft comment. A
 *    class admin's view: a leader gets it on every submitted entry, a TA only on entries they reach
 *    (`taReaches`).
 *  - `reader`: a shared entry's submitted content and submitted comments.
 *  - `metadata`: title, date, owner and state only (SYS_ADMIN).
 *  - `null`: nothing; the entry doesn't exist as far as this actor is concerned.
 */
export type DocumentView = 'owner' | 'leader' | 'reader' | 'metadata';

export function documentView(actor: Actor, doc: DocumentFacts): DocumentView | null {
  if (actor.role === 'SYS_ADMIN') return 'metadata';
  if (actor.id === doc.ownerId) return 'owner';
  if (!doc.submitted) return null;
  if (actor.role === 'COURSE_LEADER') return 'leader';
  if (actor.role === 'TA' && taReaches(doc)) return 'leader';
  if (sharedWithReader(doc.access) && hasCapability(actor, C.ReadOpenDiaries)) return 'reader';
  return null;
}

/**
 * The submitted entries a TA reviews as a class admin (D41): homework responses and shared entries, never an
 * ordinary entry sent to leaders only. `reviewableBy` in services/leader.ts is the same rule in SQL; change
 * them together.
 */
export function taReaches(doc: DocumentFacts): boolean {
  return doc.submitted && (doc.homework || sharedWithReader(doc.access));
}

/**
 * Whether a shared entry reaches a signed-in reader who is neither its author nor a leader. There is only one
 * class for now, so everyone is in the author's class and `course` reaches the same people as `everyone`.
 * When classes arrive, `course` must compare the reader's class with the author's here and in the 開放日記
 * list query.
 */
export function sharedWithReader(access: Access): boolean {
  return access === 'course' || access === 'everyone';
}

export const DocumentAction = {
  /** Save a draft or submit. */
  Edit: 'edit',
  ReadVersions: 'read_versions',
  /** Write or update my one comment as a reader (D44: anyone who can read a sent entry but its author; D48: not a homework response). */
  Comment: 'comment',
  /** Add, change or delete my own comments on my sent entry (D44: any number). */
  CommentAsOwner: 'comment_as_owner',
  /** Send a submitted comment back to its writer as a draft (D44): class admins who reach the entry. */
  UnpublishComment: 'unpublish_comment',
  /** Share the entry, or change who it's shared with. The author's choice alone. */
  Share: 'share',
  /** Take a shared entry back to private. */
  Unshare: 'unshare',
  Delete: 'delete',
  /** Add a voice note (D35): leaders only, on their own entries. Removing one is `Edit`. */
  RecordAudio: 'record_audio',
} as const;
export type DocumentAction = (typeof DocumentAction)[keyof typeof DocumentAction];

/**
 * Whether the actor may perform `action` on the entry. This checks WHO may act; whether the entry's current
 * state allows the change (e.g. unsharing a private entry) is the sharing state machine's job.
 */
export function canOnDocument(actor: Actor, action: DocumentAction, doc: DocumentFacts): boolean {
  const isOwner = actor.id === doc.ownerId && actor.role !== 'SYS_ADMIN';
  // Class admins act on every submitted entry they reach, their own included (agreed 2026-10-15; D41).
  const asLeader =
    isClassAdmin(actor.role) && doc.submitted && (isOwner || documentView(actor, doc) === 'leader');

  switch (action) {
    case DocumentAction.Edit:
    case DocumentAction.Share:
      return isOwner;
    case DocumentAction.ReadVersions:
    case DocumentAction.Unshare:
      return isOwner || asLeader;
    // A homework response takes no comments (D48): answering it is a new entry, so nothing piles up under it.
    case DocumentAction.Comment: {
      if (isOwner || !doc.submitted || doc.homework) return false;
      const view = documentView(actor, doc);
      return view === 'leader' || view === 'reader';
    }
    case DocumentAction.CommentAsOwner:
      return isOwner && doc.submitted && !doc.homework;
    case DocumentAction.UnpublishComment:
      return asLeader;
    case DocumentAction.RecordAudio:
      // Students can't record (D35); a leader made a NORMAL_USER keeps their notes and may remove them (Edit).
      return isOwner && isClassAdmin(actor.role);
    case DocumentAction.Delete:
      // The spec gives deleting entries to SYS_ADMIN (§6.5), which needs no access to content.
      return actor.role === 'SYS_ADMIN';
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------------------------------------
// Announcements (spec §6.7, D32)

/** The facts about an announcement that permissions depend on. Never includes content. */
export interface AnnouncementFacts {
  /** Null once the leader's account is deleted. */
  readonly authorId: string | null;
  readonly published: boolean;
}

/**
 * Whether the actor may read the announcement: its author always (a draft is visible only to them), and
 * once it's published, every diary member. SYS_ADMIN gets metadata through the admin list only, never here.
 */
export function canReadAnnouncement(actor: Actor, a: AnnouncementFacts): boolean {
  if (!hasCapability(actor, C.ReadAnnouncements)) return false;
  return a.published || a.authorId === actor.id;
}

export const AnnouncementAction = {
  /** Change the title, body, state or pin. The author's alone. */
  Edit: 'edit',
  /** Moderation: any class admin, whoever wrote it. */
  Delete: 'delete',
  Reply: 'reply',
} as const;
export type AnnouncementAction = (typeof AnnouncementAction)[keyof typeof AnnouncementAction];

export function canOnAnnouncement(
  actor: Actor,
  action: AnnouncementAction,
  a: AnnouncementFacts,
): boolean {
  const poster = hasCapability(actor, C.PostAnnouncements);
  switch (action) {
    case AnnouncementAction.Edit:
      return poster && a.authorId === actor.id;
    case AnnouncementAction.Delete:
      return poster;
    case AnnouncementAction.Reply:
      return a.published && canReadAnnouncement(actor, a);
    default:
      return false;
  }
}

/** Replies: their author edits or deletes them; any class admin may delete one (moderation). */
export function canOnReply(
  actor: Actor,
  action: 'edit' | 'delete',
  reply: { readonly authorId: string },
): boolean {
  if (!hasCapability(actor, C.ReadAnnouncements)) return false;
  const mine = reply.authorId === actor.id;
  return action === 'edit' ? mine : mine || hasCapability(actor, C.PostAnnouncements);
}
