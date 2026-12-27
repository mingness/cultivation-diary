/**
 * Who may see and do what (docs/ARCHITECTURE.md §7). Pure functions over plain facts, so every rule is
 * unit-tested directly and every route asks the same questions. Default deny: anything not granted here is
 * refused.
 *
 * Two kinds of question:
 *  - Role capabilities, for whole areas of the app (e.g. "can open the SYS_ADMIN user list").
 *  - Document rules, which also depend on the actor's relation to one entry and that entry's state.
 */
import {
  EVERYONE_CLASS_ID,
  isClassAdmin,
  type Access,
  type ClassRole,
  type Origin,
} from '@diary/shared';
import type { HighestRole } from './roles.js';

export interface Actor {
  readonly id: string;
  /** The highest role they have in any class. */
  readonly role: HighestRole;
  /** The switch beside it (D50): adds the management screens, and nothing that reads content. */
  readonly isSysAdmin: boolean;
  /** Their role in each class they belong to (D53), by class ID; Everyone isn't listed (see `roleIn`). */
  readonly classes: ReadonlyMap<string, ClassRole>;
}

/**
 * The actor's role in a class, or null outside it. Everyone holds every diary member, and whoever leads or helps
 * in any class does the same there (D53).
 */
export function roleIn(actor: Actor, classId: string | null): ClassRole | null {
  if (classId === null) return null;
  if (classId !== EVERYONE_CLASS_ID) return actor.classes.get(classId) ?? null;
  if (actor.role === 'COURSE_LEADER') return 'leader';
  return actor.role === 'TA' ? 'ta' : 'student';
}

/** Whether the actor runs this class: its leader or TA. */
export function isAdminIn(actor: Actor, classId: string | null): boolean {
  const role = roleIn(actor, classId);
  return role === 'leader' || role === 'ta';
}

/** The facts about a diary entry that permissions depend on. Never includes content. */
export interface DocumentFacts {
  readonly ownerId: string;
  /** True once the owner has submitted at least once. Leaders never see a never-submitted entry. */
  readonly submitted: boolean;
  readonly access: Access;
  /** It answers a homework prompt (D41): leaders and TAs read it once it's sent. */
  readonly homework: boolean;
  readonly origin: Origin;
  /** The class it is for (D53): see `documents.class_id`. */
  readonly classId: string | null;
  /**
   * The classes its author is in, without Everyone or any archived before the entry was sent: the leaders of a
   * finished class get nothing new.
   */
  readonly ownerClasses: readonly string[];
}

/** The facts from an entry's stored columns and its author's classes; services load them with `loadFacts`. */
export function documentFacts(row: {
  readonly ownerId: string;
  readonly firstSubmittedAt: Date | null;
  readonly access: Access;
  readonly homeworkId: string | null;
  readonly origin: Origin;
  readonly classId: string | null;
  readonly ownerClasses: readonly string[];
}): DocumentFacts {
  return {
    ownerId: row.ownerId,
    submitted: row.firstSubmittedAt !== null,
    access: row.access,
    homework: row.homeworkId !== null,
    origin: row.origin,
    classId: row.classId,
    ownerClasses: row.ownerClasses,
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

const ROLE_CAPABILITIES: Readonly<Record<HighestRole, ReadonlySet<Capability>>> = {
  NORMAL_USER: new Set([
    C.WriteDiary,
    C.ReadOpenDiaries,
    C.ReadAnnouncements,
    C.Count,
    C.Translate,
  ]),
  TA: CLASS_ADMIN,
  COURSE_LEADER: CLASS_ADMIN,
};

/** What the SYS_ADMIN switch adds to the class role (D50): never anything that reads diary content. */
const SYS_ADMIN_CAPABILITIES: ReadonlySet<Capability> = new Set([
  C.ManageUsers,
  C.ManagePasswordResets,
  C.ManageDocuments,
  C.ManageAnnouncements,
  C.ManageCount,
  C.ReviewActivity,
  C.SetRecitation,
]);

export function hasCapability(actor: Actor, capability: Capability): boolean {
  return (
    ROLE_CAPABILITIES[actor.role].has(capability) ||
    (actor.isSysAdmin && SYS_ADMIN_CAPABILITIES.has(capability))
  );
}

// ---------------------------------------------------------------------------------------------------------
// Documents

/**
 * How much of an entry the actor may see. The class role alone decides: a SYS_ADMIN's switch adds nothing here, and
 * the metadata they manage entries by comes from the admin list only (services/admin-documents.ts).
 *  - `owner`: everything, including the unsubmitted draft and history.
 *  - `leader`: the last submitted content, history, all submitted comments and their own draft comment. A
 *    class admin's view: a leader gets it on what their classes' members sent (`leadersOf`), a TA only on
 *    entries they reach in their class (`taReaches`).
 *  - `reader`: a shared entry's submitted content and submitted comments.
 *  - `null`: nothing; the entry doesn't exist as far as this actor is concerned.
 */
export type DocumentView = 'owner' | 'leader' | 'reader';

export function documentView(actor: Actor, doc: DocumentFacts): DocumentView | null {
  if (actor.id === doc.ownerId) return 'owner';
  if (!doc.submitted) return null;
  if (leadersOf(doc).some((id) => roleIn(actor, id) === 'leader')) return 'leader';
  const role = roleIn(actor, doc.classId);
  if (role === null) return null;
  if (isAdminIn(actor, doc.classId) && taReaches(doc)) return 'leader';
  return sharedWithReader(doc.access) ? 'reader' : null;
}

/**
 * The classes whose leaders read the entry once it's sent (D46, D53): for a Diary entry, every class its author is
 * in, but for those already archived ("my leaders" asks nothing about classes); for one written in a class or answering its homework, that
 * class alone. Leading a class never opens what someone outside it sent to their own leaders.
 */
function leadersOf(doc: DocumentFacts): readonly string[] {
  if (doc.origin === 'diary') return doc.ownerClasses;
  return doc.classId === null ? [] : [doc.classId];
}

/**
 * The submitted entries a TA reviews in their class (D41): homework responses and shared entries, never an
 * ordinary entry sent to leaders only. `reviewableBy` in services/leader.ts is `documentView`'s rule in SQL;
 * change them together.
 */
export function taReaches(doc: DocumentFacts): boolean {
  return doc.submitted && (doc.homework || sharedWithReader(doc.access));
}

/** Whether the entry is shared with its class (`classId`), so everyone in that class reads it. */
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
  const isOwner = actor.id === doc.ownerId;
  // Class admins act on every submitted entry they reach, their own included (agreed 2026-10-15; D41).
  const asLeader =
    isClassAdmin(actor.role) && doc.submitted && (isOwner || documentView(actor, doc) === 'leader');
  // What an entry's class sees is for that class's admins (D53): a leader may read a student's entry shared with
  // another class, or be a student where their own entry is shared, without running that class.
  const runsItsClass =
    asLeader &&
    (doc.classId === null ||
      isAdminIn(actor, doc.classId) ||
      (!isOwner && !sharedWithReader(doc.access)));

  switch (action) {
    case DocumentAction.Edit:
    case DocumentAction.Share:
      return isOwner;
    case DocumentAction.ReadVersions:
      return isOwner || asLeader;
    case DocumentAction.Unshare:
      return isOwner || runsItsClass;
    // A homework response takes no comments (D48): answering it is a new entry, so nothing piles up under it.
    case DocumentAction.Comment: {
      if (isOwner || !doc.submitted || doc.homework) return false;
      const view = documentView(actor, doc);
      return view === 'leader' || view === 'reader';
    }
    case DocumentAction.CommentAsOwner:
      return isOwner && doc.submitted && !doc.homework;
    case DocumentAction.UnpublishComment:
      return runsItsClass;
    case DocumentAction.RecordAudio:
      // Students can't record (D35); a leader made a NORMAL_USER keeps their notes and may remove them (Edit).
      return isOwner && isClassAdmin(actor.role);
    case DocumentAction.Delete:
      // The spec gives deleting entries to SYS_ADMIN (§6.5), which needs no access to content.
      return actor.isSysAdmin;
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
  /** The class it was posted to (D53). */
  readonly classId: string;
}

/**
 * Whether the actor may read the announcement: its author always (a draft is visible only to them), and
 * once it's published, everyone in its class. The SYS_ADMIN switch adds nothing: metadata comes through the admin list only.
 */
export function canReadAnnouncement(actor: Actor, a: AnnouncementFacts): boolean {
  if (!hasCapability(actor, C.ReadAnnouncements)) return false;
  return a.published ? roleIn(actor, a.classId) !== null : a.authorId === actor.id;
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
  const poster = isAdminIn(actor, a.classId);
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
  /** The class of the announcement it answers. */
  classId: string,
): boolean {
  if (!hasCapability(actor, C.ReadAnnouncements)) return false;
  const mine = reply.authorId === actor.id;
  return action === 'edit' ? mine : mine || isAdminIn(actor, classId);
}
