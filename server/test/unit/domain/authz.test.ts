/**
 * Exhaustive permission tests. The expected results below are written out by hand from
 * docs/ARCHITECTURE.md §7, independently of the implementation, and every combination is checked.
 */
import { describe, expect, it } from 'vitest';
import { EVERYONE_CLASS_ID, type Access, type ClassRole } from '@diary/shared';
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
/** Roles by class ID. Everyone in the tables below is in one class, `A`, which the entry is for. */
const in_ = (roles: Record<string, ClassRole>) => new Map(Object.entries(roles));
const ACTORS = {
  owner: { id: OWNER_ID, role: 'NORMAL_USER', isSysAdmin: false, classes: in_({ A: 'student' }) },
  ownerLeader: {
    id: OWNER_ID,
    role: 'COURSE_LEADER',
    isSysAdmin: false,
    classes: in_({ A: 'leader' }),
  },
  otherUser: {
    id: 'someone-else',
    role: 'NORMAL_USER',
    isSysAdmin: false,
    classes: in_({ A: 'student' }),
  },
  otherLeader: {
    id: 'a-leader',
    role: 'COURSE_LEADER',
    isSysAdmin: false,
    classes: in_({ A: 'leader' }),
  },
  ownerTa: { id: OWNER_ID, role: 'TA', isSysAdmin: false, classes: in_({ A: 'ta' }) },
  otherTa: { id: 'a-ta', role: 'TA', isSysAdmin: false, classes: in_({ A: 'ta' }) },
  /** Only that: in no class, so an ordinary member of Everyone (D50). */
  sysAdmin: { id: 'an-admin', role: 'NORMAL_USER', isSysAdmin: true, classes: in_({}) },
} as const satisfies Record<string, Actor>;
type ActorName = keyof typeof ACTORS;

const ACCESS: readonly Access[] = ['private', 'course', 'everyone'];
const doc = (submitted: boolean, access: Access, homework = false): DocumentFacts => ({
  ownerId: OWNER_ID,
  submitted,
  access,
  homework,
  origin: homework ? 'homework' : 'diary',
  classId: 'A',
  ownerClasses: ['A'],
});

describe('documentView', () => {
  // [actor, submitted, access, homework, expected view]
  const expected: [ActorName, boolean, Access, boolean, DocumentView | null][] = [];
  for (const access of ACCESS) {
    for (const submitted of [false, true]) {
      for (const homework of [false, true]) {
        const row = (actor: ActorName, view: DocumentView | null) =>
          expected.push([actor, submitted, access, homework, view]);
        row('owner', 'owner');
        row('ownerLeader', 'owner');
        row('sysAdmin', null);
        row('ownerTa', 'owner');
        row('otherLeader', submitted ? 'leader' : null);
        // D41: a TA reaches sent homework responses and shared entries, never one sent to leaders only.
        row('otherTa', submitted && (homework || access !== 'private') ? 'leader' : null);
        // Homework doesn't widen what classmates read: only sharing does.
        row('otherUser', submitted && access !== 'private' ? 'reader' : null);
      }
    }
  }

  it.each(expected)(
    '%s, submitted=%s, %s, homework=%s → %s',
    (actor, submitted, access, hw, view) => {
      expect(documentView(ACTORS[actor], doc(submitted, access, hw))).toBe(view);
    },
  );
});

describe('canOnDocument', () => {
  const A = DocumentAction;
  // Who may perform each action, by [actor kind][submitted]. Access state doesn't change WHO may act, except
  // for a TA (D41): `reached` means only a homework response or an entry shared with the class; and for a
  // classmate's comment (D44): `shared` means only an entry shared with the class.
  const allowed: Record<
    DocumentAction,
    Record<ActorName, [notSubmitted: boolean, submitted: boolean | 'reached' | 'shared']>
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
      otherTa: [false, 'reached'],
    },
    [A.Unshare]: {
      owner: [true, true],
      ownerLeader: [true, true],
      otherUser: [false, false],
      otherLeader: [false, true],
      sysAdmin: [false, false],
      ownerTa: [true, true],
      otherTa: [false, 'reached'],
    },
    // D44: every reader but the author, once it's sent; a classmate only on a shared entry.
    [A.Comment]: {
      owner: [false, false],
      ownerLeader: [false, false],
      otherUser: [false, 'shared'],
      otherLeader: [false, true],
      sysAdmin: [false, false],
      ownerTa: [false, false],
      otherTa: [false, 'reached'],
    },
    [A.CommentAsOwner]: {
      owner: [false, true],
      ownerLeader: [false, true],
      otherUser: [false, false],
      otherLeader: [false, false],
      sysAdmin: [false, false],
      ownerTa: [false, true],
      otherTa: [false, false],
    },
    [A.UnpublishComment]: {
      owner: [false, false],
      ownerLeader: [false, true],
      otherUser: [false, false],
      otherLeader: [false, true],
      sysAdmin: [false, false],
      ownerTa: [false, true],
      otherTa: [false, 'reached'],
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

  const cases: [DocumentAction, ActorName, boolean, Access, boolean, boolean][] = [];
  // D48: a homework response takes no comments, whoever would write them.
  const NO_COMMENTS = new Set<DocumentAction>([A.Comment, A.CommentAsOwner]);
  // `reached`: what a TA reviews (a homework response or a shared entry); `shared`: what a classmate reads.
  const resolve = (rule: boolean | 'reached' | 'shared', access: Access, homework: boolean) =>
    rule === 'reached'
      ? homework || access !== 'private'
      : rule === 'shared'
        ? access !== 'private'
        : rule;
  for (const [action, byActor] of Object.entries(allowed) as [
    DocumentAction,
    (typeof allowed)[DocumentAction],
  ][]) {
    for (const [actor, [whenDraft, whenSubmitted]] of Object.entries(byActor) as [
      ActorName,
      [boolean, boolean | 'reached' | 'shared'],
    ][]) {
      for (const access of ACCESS) {
        for (const homework of [false, true]) {
          cases.push([action, actor, false, access, homework, whenDraft]);
          cases.push([
            action,
            actor,
            true,
            access,
            homework,
            resolve(whenSubmitted, access, homework) && !(homework && NO_COMMENTS.has(action)),
          ]);
        }
      }
    }
  }

  it('the table covers every action', () => {
    expect(Object.keys(allowed).sort()).toEqual(Object.values(DocumentAction).sort());
  });

  it.each(cases)(
    '%s by %s (submitted=%s, %s, homework=%s) → %s',
    (action, actor, submitted, access, homework, result) => {
      expect(canOnDocument(ACTORS[actor], action, doc(submitted, access, homework))).toBe(result);
    },
  );

  it('denies unknown actions (default deny)', () => {
    expect(canOnDocument(ACTORS.owner, 'publish' as DocumentAction, doc(true, 'course'))).toBe(
      false,
    );
  });

  it('the SYS_ADMIN switch changes nothing anyone reads or does with an entry, except deleting it (D50)', () => {
    for (const actor of Object.values(ACTORS)) {
      const switched: Actor = { ...actor, isSysAdmin: true };
      const plain: Actor = { ...actor, isSysAdmin: false };
      for (const [, , submitted, access, homework] of cases) {
        const entry = doc(submitted, access, homework);
        expect(documentView(switched, entry)).toBe(documentView(plain, entry));
        for (const action of Object.values(A)) {
          expect(canOnDocument(switched, action, entry)).toBe(
            action === A.Delete || canOnDocument(plain, action, entry),
          );
        }
      }
    }
  });
});

// The rules the spec states about roles, rather than a copy of the grant table.
describe('role capabilities', () => {
  const C = Capability;
  const ROLES: Actor['role'][] = ['NORMAL_USER', 'TA', 'COURSE_LEADER'];
  const actor = (role: Actor['role'], isSysAdmin: boolean): Actor => ({
    id: 'x',
    role,
    isSysAdmin,
    classes: in_({}),
  });
  const rolesWith = (capability: Capability, isSysAdmin = false) =>
    ROLES.filter((role) => hasCapability(actor(role, isSysAdmin), capability));

  it('the SYS_ADMIN switch adds nothing that can reach diary content', () => {
    for (const contentCapability of [
      C.WriteDiary,
      C.ReadOpenDiaries,
      C.LeaderReview,
      C.Translate,
      C.ReadAnnouncements,
      C.PostAnnouncements,
    ]) {
      expect(rolesWith(contentCapability, true)).toEqual(rolesWith(contentCapability));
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
  ])('only the SYS_ADMIN switch gives %s, whatever the class role', (capability) => {
    expect(rolesWith(capability)).toEqual([]);
    expect(rolesWith(capability, true)).toEqual(ROLES);
  });

  it('every role can take part in 報數', () => {
    expect(rolesWith(C.Count)).toEqual(ROLES);
  });
});

describe('announcements (spec §6.7, D32)', () => {
  // The announcement's author is `ownerLeader`; `owner` is a student who shares its id but not its role.
  const AUTHOR = OWNER_ID;
  const announcement = (published: boolean) => ({ authorId: AUTHOR, published, classId: 'A' });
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
    const orphan = { authorId: null, published: true, classId: 'A' };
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
        [
          canOnReply(ACTORS[actor], 'edit', reply, 'A'),
          canOnReply(ACTORS[actor], 'delete', reply, 'A'),
        ],
        actor,
      ).toEqual([edit, del]);
    }
  });
});

describe('several classes (D53)', () => {
  // The author studies in A and B, but not C.
  const person = (id: string, role: Actor['role'], roles: Record<string, ClassRole>): Actor => ({
    id,
    role,
    isSysAdmin: false,
    classes: in_(roles),
  });
  const people = {
    leaderA: person('la', 'COURSE_LEADER', { A: 'leader' }),
    leaderB: person('lb', 'COURSE_LEADER', { B: 'leader' }),
    leaderC: person('lc', 'COURSE_LEADER', { C: 'leader' }),
    taB: person('tb', 'TA', { B: 'ta' }),
    /** Leads elsewhere, studies here: a student in A whatever they are in C. */
    leaderCinA: person('lca', 'COURSE_LEADER', { C: 'leader', A: 'student' }),
    studentA: person('sa', 'NORMAL_USER', { A: 'student' }),
    studentB: person('sb', 'NORMAL_USER', { B: 'student' }),
  };
  type Who = keyof typeof people;
  const base = { ownerId: OWNER_ID, submitted: true, ownerClasses: ['A', 'B'], homework: false };
  const entries = {
    toLeaders: { ...base, origin: 'diary', access: 'private', classId: null },
    sharedWithA: { ...base, origin: 'diary', access: 'course', classId: 'A' },
    writtenInA: { ...base, origin: 'class', access: 'course', classId: 'A' },
    homeworkInA: {
      ...base,
      origin: 'homework',
      access: 'private',
      classId: 'A',
      homework: true,
    },
    writtenInEveryone: {
      ...base,
      origin: 'class',
      access: 'course',
      classId: EVERYONE_CLASS_ID,
    },
  } as const satisfies Record<string, DocumentFacts>;

  const L = 'leader';
  const R = 'reader';
  // [leaderA, leaderB, leaderC, taB, leaderCinA, studentA, studentB]
  const views: Record<keyof typeof entries, (DocumentView | null)[]> = {
    toLeaders: [L, L, null, null, null, null, null],
    sharedWithA: [L, L, null, null, R, R, null],
    writtenInA: [L, null, null, null, R, R, null],
    homeworkInA: [L, null, null, null, null, null, null],
    writtenInEveryone: [L, L, L, L, L, R, R],
  };
  it.each(Object.keys(entries) as (keyof typeof entries)[])('who reads %s', (entry) => {
    expect(Object.values(people).map((who) => documentView(who, entries[entry]))).toEqual(
      views[entry],
    );
  });

  it('only a class’s own admins stop sharing or unpublish comments there', () => {
    const may = (who: Who, entry: keyof typeof entries) =>
      [DocumentAction.Unshare, DocumentAction.UnpublishComment].map((action) =>
        canOnDocument(people[who], action, entries[entry]),
      );
    expect(may('leaderA', 'sharedWithA')).toEqual([true, true]);
    // B's leader reads it (they lead its author) without running A.
    expect(may('leaderB', 'sharedWithA')).toEqual([false, false]);
    expect(may('leaderCinA', 'sharedWithA')).toEqual([false, false]);
    expect(may('taB', 'writtenInEveryone')).toEqual([true, true]);
    // The author leads C, but is a student where their entry is shared.
    const author = person(OWNER_ID, 'COURSE_LEADER', { C: 'leader', A: 'student' });
    expect(canOnDocument(author, DocumentAction.UnpublishComment, entries.sharedWithA)).toBe(false);
  });

  it('an announcement is for its class: read by its members, moderated by its admins', () => {
    const inA = { authorId: 'la', published: true, classId: 'A' };
    const readers = (Object.keys(people) as Who[]).filter((w) =>
      canReadAnnouncement(people[w], inA),
    );
    expect(readers).toEqual(['leaderA', 'leaderCinA', 'studentA']);
    const moderators = (Object.keys(people) as Who[]).filter((w) =>
      canOnAnnouncement(people[w], AnnouncementAction.Delete, inA),
    );
    expect(moderators).toEqual(['leaderA']);
    expect(canOnReply(people.leaderB, 'delete', { authorId: 'sa' }, 'A')).toBe(false);
  });
});
