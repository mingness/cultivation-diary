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
} as const;
export type Capability = (typeof Capability)[keyof typeof Capability];

const C = Capability;

// Leaders may keep their own diary too (D19). TAs run the class as leaders do (D41); which entries they reach
// is narrower, and that is `documentView`'s job, not a capability.
const CLASS_ADMIN: ReadonlySet<Capability> = new Set([
  C.WriteDiary,
  C.ReadOpenDiaries,
  C.LeaderReview,
  C.Count,
  C.SetRecitation,
  C.Translate,
]);

const ROLE_CAPABILITIES: Readonly<Record<Role, ReadonlySet<Capability>>> = {
  NORMAL_USER: new Set([C.WriteDiary, C.ReadOpenDiaries, C.Count, C.Translate]),
  TA: CLASS_ADMIN,
  COURSE_LEADER: CLASS_ADMIN,
  // SYS_ADMIN never gets anything that reads diary content: no diary, no open diaries, no translation.
  SYS_ADMIN: new Set([
    C.ManageUsers,
    C.ManagePasswordResets,
    C.ManageDocuments,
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
 * The submitted entries a TA reviews as a class admin (D41): never one sent to leaders and not shared.
 * `reviewableBy` in services/leader.ts is the same rule in SQL; change them together.
 */
export function taReaches(doc: DocumentFacts): boolean {
  return doc.submitted && sharedWithReader(doc.access);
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
  /** Write or update one's own comment. */
  Comment: 'comment',
  /** Share the entry, or change who it's shared with. The author's choice alone. */
  Share: 'share',
  /** Take a shared entry back to private. */
  Unshare: 'unshare',
  Delete: 'delete',
  /** Add a voice note (D35): leaders only, on their own entries. Removing one is `Edit`. */
  RecordAudio: 'record_audio',
  /** Pin to the top of 開放日記 (D36): leaders only, on their own entries. Unpinning is `Edit`. */
  Pin: 'pin',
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
    case DocumentAction.Comment:
      return asLeader;
    case DocumentAction.RecordAudio:
      // Students can't record (D35); a leader made a NORMAL_USER keeps their notes and may remove them (Edit).
      return isOwner && isClassAdmin(actor.role);
    case DocumentAction.Pin:
      // Pinning is a class admin's notice to the class (D36); one made a NORMAL_USER may still unpin (Edit).
      return isOwner && isClassAdmin(actor.role);
    case DocumentAction.Delete:
      // The spec gives deleting entries to SYS_ADMIN (§6.5), which needs no access to content.
      return actor.role === 'SYS_ADMIN';
    default:
      return false;
  }
}
