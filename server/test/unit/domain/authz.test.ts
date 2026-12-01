/**
 * Exhaustive permission tests. The expected results below are written out by hand from
 * docs/ARCHITECTURE.md §7, independently of the implementation, and every combination is checked.
 */
import { describe, expect, it } from 'vitest';
import type { Access } from '@diary/shared';
import {
  AnnouncementAction,
  canOnAnnouncement,
  canOnDocument,
  canOnReply,
  canReadAnnouncement,
  Capability,
  documentView,
  DocumentAction,
  hasCapability,
  type Actor,
  type DocumentFacts,
  type DocumentView,
} from '../../../src/domain/authz/policy.js';

const OWNER_ID = 'owner';
const ACTORS = {
  owner: { id: OWNER_ID, role: 'NORMAL_USER' },
  ownerLeader: { id: OWNER_ID, role: 'COURSE_LEADER' },
  otherUser: { id: 'someone-else', role: 'NORMAL_USER' },
  otherLeader: { id: 'a-leader', role: 'COURSE_LEADER' },
  ownerTa: { id: OWNER_ID, role: 'TA' },
  otherTa: { id: 'a-ta', role: 'TA' },
  sysAdmin: { id: 'an-admin', role: 'SYS_ADMIN' },
} as const satisfies Record<string, Actor>;
type ActorName = keyof typeof ACTORS;

const ACCESS: readonly Access[] = ['private', 'course', 'everyone'];
const doc = (submitted: boolean, access: Access): DocumentFacts => ({
  ownerId: OWNER_ID,
  submitted,
  access,
});

describe('documentView', () => {
  // [actor, submitted, access, expected view]
  const expected: [ActorName, boolean, Access, DocumentView | null][] = [];
  for (const access of ACCESS) {
    for (const submitted of [false, true]) {
      expected.push(['owner', submitted, access, 'owner']);
      expected.push(['ownerLeader', submitted, access, 'owner']);
      expected.push(['sysAdmin', submitted, access, 'metadata']);
      expected.push(['ownerTa', submitted, access, 'owner']);
      expected.push(['otherLeader', submitted, access, submitted ? 'leader' : null]);
      // D41: a TA never sees an entry sent to leaders only.
      expected.push([
        'otherTa',
        submitted,
        access,
        submitted && access !== 'private' ? 'leader' : null,
      ]);
      expected.push([
        'otherUser',
        submitted,
        access,
        submitted && access !== 'private' ? 'reader' : null,
      ]);
    }
  }

  it.each(expected)('%s, submitted=%s, %s → %s', (actor, submitted, access, view) => {
    expect(documentView(ACTORS[actor], doc(submitted, access))).toBe(view);
  });
});

describe('canOnDocument', () => {
  const A = DocumentAction;
  // Who may perform each action, by [actor kind][submitted]. Access state doesn't change WHO may act, except
  // for a TA (D41): `shared` means only once the entry is shared with the class.
  const allowed: Record<
    DocumentAction,
    Record<ActorName, [notSubmitted: boolean, submitted: boolean | 'shared']>
  > = {
    [A.Edit]: {
      owner: [true, true],
      ownerLeader: [true, true],
      otherUser: [false, false],
      otherLeader: [false, false],
      sysAdmin: [false, false],
      ownerTa: [true, true],
      otherTa: [false, false],
    },
    [A.Share]: {
      owner: [true, true],
      ownerLeader: [true, true],
      otherUser: [false, false],
      otherLeader: [false, false],
      sysAdmin: [false, false],
      ownerTa: [true, true],
      otherTa: [false, false],
    },
    [A.ReadVersions]: {
      owner: [true, true],
      ownerLeader: [true, true],
      otherUser: [false, false],
      otherLeader: [false, true],
      sysAdmin: [false, false],
      ownerTa: [true, true],
      otherTa: [false, 'shared'],
    },
    [A.Unshare]: {
      owner: [true, true],
      ownerLeader: [true, true],
      otherUser: [false, false],
      otherLeader: [false, true],
      sysAdmin: [false, false],
      ownerTa: [true, true],
      otherTa: [false, 'shared'],
    },
    [A.Comment]: {
      owner: [false, false],
      ownerLeader: [false, true],
      otherUser: [false, false],
      otherLeader: [false, true],
      sysAdmin: [false, false],
      ownerTa: [false, true],
      otherTa: [false, 'shared'],
    },
    // D35: leaders record on their own entries only; students never.
    [A.RecordAudio]: {
      owner: [false, false],
      ownerLeader: [true, true],
      otherUser: [false, false],
      otherLeader: [false, false],
      sysAdmin: [false, false],
      ownerTa: [true, true],
      otherTa: [false, false],
    },
    // D36: leaders pin their own entries only (whether it is shared is the service's check).
    [A.Pin]: {
      owner: [false, false],
      ownerLeader: [true, true],
      otherUser: [false, false],
      otherLeader: [false, false],
      sysAdmin: [false, false],
      ownerTa: [true, true],
      otherTa: [false, false],
    },
    [A.Delete]: {
      owner: [false, false],
      ownerLeader: [false, false],
      otherUser: [false, false],
      otherLeader: [false, false],
      sysAdmin: [true, true],
      ownerTa: [false, false],
      otherTa: [false, false],
    },
  };

  const cases: [DocumentAction, ActorName, boolean, Access, boolean][] = [];
  const resolve = (rule: boolean | 'shared', access: Access) =>
    rule === 'shared' ? access !== 'private' : rule;
  for (const [action, byActor] of Object.entries(allowed) as [
    DocumentAction,
    (typeof allowed)[DocumentAction],
  ][]) {
    for (const [actor, [whenDraft, whenSubmitted]] of Object.entries(byActor) as [
      ActorName,
      [boolean, boolean | 'shared'],
    ][]) {
      for (const access of ACCESS) {
        cases.push([action, actor, false, access, whenDraft]);
        cases.push([action, actor, true, access, resolve(whenSubmitted, access)]);
      }
    }
  }

  it('the table covers every action', () => {
    expect(Object.keys(allowed).sort()).toEqual(Object.values(DocumentAction).sort());
  });

  it.each(cases)('%s by %s (submitted=%s, %s) → %s', (action, actor, submitted, access, result) => {
    expect(canOnDocument(ACTORS[actor], action, doc(submitted, access))).toBe(result);
  });

  it('denies unknown actions (default deny)', () => {
    expect(canOnDocument(ACTORS.owner, 'publish' as DocumentAction, doc(true, 'course'))).toBe(
      false,
    );
  });

  it('a SYS_ADMIN who somehow owns an entry still gets no owner powers', () => {
    const adminOwned = { ...doc(true, 'private'), ownerId: ACTORS.sysAdmin.id };
    expect(canOnDocument(ACTORS.sysAdmin, A.Edit, adminOwned)).toBe(false);
    expect(documentView(ACTORS.sysAdmin, adminOwned)).toBe('metadata');
  });
});

// The rules the spec states about roles, rather than a copy of the grant table.
describe('role capabilities', () => {
  const C = Capability;
  const ROLES: Actor['role'][] = ['NORMAL_USER', 'TA', 'COURSE_LEADER', 'SYS_ADMIN'];
  const rolesWith = (capability: Capability) =>
    ROLES.filter((role) => hasCapability({ id: 'x', role }, capability));

  it('SYS_ADMIN has no capability that can reach diary content', () => {
    for (const contentCapability of [
      C.WriteDiary,
      C.ReadOpenDiaries,
      C.LeaderReview,
      C.Translate,
      C.ReadAnnouncements,
      C.PostAnnouncements,
    ]) {
      expect(hasCapability(ACTORS.sysAdmin, contentCapability)).toBe(false);
    }
  });

  it('only class admins can review', () => {
    expect(rolesWith(C.LeaderReview)).toEqual(['TA', 'COURSE_LEADER']);
  });

  it('a TA runs the class with every capability a leader has (D41)', () => {
    for (const capability of Object.values(C)) {
      expect(hasCapability(ACTORS.otherTa, capability)).toBe(
        hasCapability(ACTORS.otherLeader, capability),
      );
    }
  });

  it('only class admins post announcements; they reach diary members only', () => {
    expect(rolesWith(C.PostAnnouncements)).toEqual(['TA', 'COURSE_LEADER']);
    expect(rolesWith(C.ReadAnnouncements)).toEqual(['NORMAL_USER', 'TA', 'COURSE_LEADER']);
  });

  it.each([
    C.ManageUsers,
    C.ManagePasswordResets,
    C.ManageDocuments,
    C.ManageAnnouncements,
    C.ManageCount,
    C.ReviewActivity,
  ])('only SYS_ADMIN has %s', (capability) => {
    expect(rolesWith(capability)).toEqual(['SYS_ADMIN']);
  });

  it('every role can take part in 報數', () => {
    expect(rolesWith(C.Count)).toEqual(ROLES);
  });
});

describe('announcements (spec §6.7, D32)', () => {
  // The announcement's author is `ownerLeader`; `owner` is a student who shares its id but not its role.
  const AUTHOR = OWNER_ID;
  const announcement = (published: boolean) => ({ authorId: AUTHOR, published });
  const A = AnnouncementAction;
  // [actor, published] → [read, edit, delete, reply]
  const expected: Record<
    ActorName,
    Record<'draft' | 'published', [boolean, boolean, boolean, boolean]>
  > = {
    ownerLeader: { draft: [true, true, true, false], published: [true, true, true, true] },
    otherLeader: { draft: [false, false, true, false], published: [true, false, true, true] },
    otherUser: { draft: [false, false, false, false], published: [true, false, false, true] },
    // A student with the author's id is still not a poster.
    owner: { draft: [true, false, false, false], published: [true, false, false, true] },
    // TAs post and moderate as leaders do (D41).
    ownerTa: { draft: [true, true, true, false], published: [true, true, true, true] },
    otherTa: { draft: [false, false, true, false], published: [true, false, true, true] },
    sysAdmin: { draft: [false, false, false, false], published: [false, false, false, false] },
  };
  const cases = (Object.keys(expected) as ActorName[]).flatMap((actor) =>
    (['draft', 'published'] as const).map((state) => [actor, state] as const),
  );

  it.each(cases)('%s on a %s announcement', (actor, state) => {
    const facts = announcement(state === 'published');
    const who = ACTORS[actor];
    expect([
      canReadAnnouncement(who, facts),
      canOnAnnouncement(who, A.Edit, facts),
      canOnAnnouncement(who, A.Delete, facts),
      canOnAnnouncement(who, A.Reply, facts),
    ]).toEqual(expected[actor][state]);
  });

  it('a former leader’s announcement (no author) can be read and moderated, never edited', () => {
    const orphan = { authorId: null, published: true };
    expect(canReadAnnouncement(ACTORS.otherUser, orphan)).toBe(true);
    expect(canOnAnnouncement(ACTORS.otherLeader, A.Edit, orphan)).toBe(false);
    expect(canOnAnnouncement(ACTORS.otherLeader, A.Delete, orphan)).toBe(true);
  });

  it('replies: the author edits and deletes; a class admin may also delete; nobody else', () => {
    const reply = { authorId: ACTORS.otherUser.id };
    const table: [ActorName, boolean, boolean][] = [
      ['otherUser', true, true],
      ['owner', false, false],
      ['otherLeader', false, true],
      ['otherTa', false, true],
      ['sysAdmin', false, false],
    ];
    for (const [actor, edit, del] of table) {
      expect(
        [canOnReply(ACTORS[actor], 'edit', reply), canOnReply(ACTORS[actor], 'delete', reply)],
        actor,
      ).toEqual([edit, del]);
    }
  });
});
