/**
 * Several classes and Everyone (D53, docs/ARCHITECTURE.md §8.20): what each tab shows to whom, one entry a day in
 * each, and who manages members. Who may read which kind of entry is proved exhaustively in the unit tests; this
 * checks that the lists, writes and routes ask those rules with the right classes.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AdminClassList,
  AnnouncementList,
  AnnouncementView,
  ClassMemberList,
  ErrorBody,
  EVERYONE_CLASS_ID,
  LeaderDocumentList,
  MeResponse,
  OpenDocumentList,
  OpenHomeworkList,
  OwnDocument,
  OwnerEntryView,
  UnreadAnnouncements,
  type ClassRole,
} from '@diary/shared';
import { currentTotpCode } from '../../src/domain/auth/totp.js';
import { EMPTY_PROFILE } from '../../src/services/profiles.js';
import { createUser } from '../../src/services/users.js';
import {
  as,
  createTestApp,
  login,
  MINUTE,
  shiftEntriesBack,
  signedInAdmin,
  TEST_PASSWORD,
  type Signin,
  type TestApp,
} from '../helpers/app.js';

let t: TestApp;
let admin: Awaited<ReturnType<typeof signedInAdmin>>;
let A: string;
let B: string;

type Who = Pick<Signin, 'cookie' | 'csrf'>;
const call = (
  who: Who,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  payload?: object,
) => t.app.inject({ method, url, headers: as(who), ...(payload ? { payload } : {}) });
const code = (res: { json: () => unknown }) => ErrorBody.parse(res.json()).code;

let n = 0;
/** Someone with these roles; joined by the SYS_ADMIN, then signed in. */
async function person(roles: { a?: ClassRole; b?: ClassRole }) {
  const username = `c${++n}x${Date.now() % 10000}`;
  const user = await createUser(t.ctx, {
    username,
    password: TEST_PASSWORD,
    role: 'NORMAL_USER',
    profile: { ...EMPTY_PROFILE, name: `Person ${n}` },
  });
  for (const [classId, role] of [
    [A, roles.a],
    [B, roles.b],
  ] as const) {
    if (!role) continue;
    const res = await call(admin, 'POST', `/api/classes/${classId}/members`, { username, role });
    expect(res.statusCode, res.body).toBe(200);
  }
  return { ...(await login(t.app, username, TEST_PASSWORD)), id: user.id, username };
}
/** Signs a SYS_ADMIN in again, with a fresh authenticator code. */
async function signInWithCode(who: { username: string; secret: string }): Promise<Signin> {
  t.clock.advance(MINUTE);
  const signin = await login(t.app, who.username);
  const res = await call(signin, 'POST', '/api/auth/totp', {
    code: currentTotpCode(who.secret, t.clock.now()),
  });
  expect(res.statusCode, res.body).toBe(200);
  return { ...signin, csrf: res.json().csrfToken };
}
type Person = Awaited<ReturnType<typeof person>>;

async function write(who: Who, title: string, input: object = {}) {
  const res = await call(who, 'POST', '/api/documents', { title, body: '<p>x</p>', ...input });
  expect(res.statusCode, res.body).toBe(201);
  const { id } = OwnDocument.parse(res.json());
  const sent = await call(who, 'POST', `/api/documents/${id}/submit`, { title, body: '<p>x</p>' });
  expect(sent.statusCode, sent.body).toBe(200);
  return id;
}
const announce = async (who: Who, title: string, classId: string, extra: object = {}) =>
  call(who, 'POST', '/api/announcements', {
    title,
    body: '<p>x</p>',
    state: 'published',
    classId,
    ...extra,
  });
const share = (who: Who, id: string, classId: string) =>
  call(who, 'POST', `/api/documents/${id}/access`, { action: 'share', scope: 'course', classId });
const open = async (who: Who, classId: string) =>
  OpenDocumentList.parse(
    (await call(who, 'GET', `/api/documents/open?month=2026-10&classId=${classId}`)).json(),
  ).documents.map((d) => d.id);
const review = async (who: Who, classId: string, query: string) =>
  LeaderDocumentList.parse(
    (await call(who, 'GET', `/api/leader/documents?${query}&classId=${classId}`)).json(),
  ).documents.map((d) => d.id);

let leaderA: Person;
let leaderB: Person;
let taA: Person;
let both: Person;
let onlyB: Person;

beforeAll(async () => {
  t = await createTestApp();
  admin = await signedInAdmin(t);
  const [first] = AdminClassList.parse(
    (await call(admin, 'GET', '/api/admin/classes')).json(),
  ).classes;
  A = first?.id ?? '';
  B = (await call(admin, 'POST', '/api/admin/classes', { name: 'Class B' })).json().id;
  leaderA = await person({ a: 'leader' });
  leaderB = await person({ b: 'leader' });
  taA = await person({ a: 'ta' });
  both = await person({ a: 'student', b: 'student' });
  onlyB = await person({ b: 'student' });
  t.clock.advance(MINUTE);
});
afterAll(async () => {
  await t?.close();
});

describe('what each tab shows', () => {
  it('/api/me lists my classes by name with my role in each, then Everyone', async () => {
    const tabs = async (who: Who) =>
      MeResponse.parse((await call(who, 'GET', '/api/me')).json()).classes.map((c) => [
        c.id,
        c.role,
      ]);
    expect(await tabs(both)).toEqual([
      [A, 'student'],
      [B, 'student'],
      [EVERYONE_CLASS_ID, 'student'],
    ]);
    expect(await tabs(leaderB)).toEqual([
      [B, 'leader'],
      [EVERYONE_CLASS_ID, 'leader'],
    ]);
    // In no class, a SYS_ADMIN is an ordinary member of Everyone (D50).
    expect(await tabs(admin)).toEqual([[EVERYONE_CLASS_ID, 'student']]);
  });

  it('an announcement reaches its own class: list, badge, reading and seen count', async () => {
    const inA = AnnouncementView.parse((await announce(leaderA, 'for A', A)).json());
    const all = AnnouncementView.parse((await announce(taA, 'for all', EVERYONE_CLASS_ID)).json());
    const titles = async (who: Who, classId: string) =>
      AnnouncementList.parse(
        (await call(who, 'GET', `/api/announcements?month=2026-10&classId=${classId}`)).json(),
      ).announcements.map((a) => a.title);
    expect(await titles(both, A)).toEqual(['for A']);
    expect(await titles(both, B)).toEqual([]);
    expect(await titles(onlyB, EVERYONE_CLASS_ID)).toEqual(['for all']);
    const unread = async (who: Who) =>
      UnreadAnnouncements.parse((await call(who, 'GET', '/api/announcements/unread')).json());
    expect(await unread(both)).toEqual({ count: 2, byClass: { [A]: 1, [EVERYONE_CLASS_ID]: 1 } });
    expect(await unread(onlyB)).toEqual({ count: 1, byClass: { [EVERYONE_CLASS_ID]: 1 } });
    // Outside the class it doesn't exist, for its list as for itself.
    expect((await call(onlyB, 'GET', `/api/announcements/${inA.id}`)).statusCode).toBe(404);
    expect(
      (await call(onlyB, 'GET', `/api/announcements?month=2026-10&classId=${A}`)).statusCode,
    ).toBe(404);
    // A: its TA and one student. Everyone: all but the author.
    expect(inA.seenBy?.of).toBe(2);
    expect(all.seenBy?.of).toBe(5);
  });

  it('homework belongs to a class: only its members see and answer it, never in Everyone', async () => {
    const prompt = AnnouncementView.parse(
      (await announce(leaderA, 'homework A', A, { kind: 'homework' })).json(),
    );
    const todo = async (who: Who, classId: string) =>
      OpenHomeworkList.parse(
        (await call(who, 'GET', `/api/homework/open?classId=${classId}`)).json(),
      ).homework.map((h) => h.title);
    expect(await todo(both, A)).toEqual(['homework A']);
    expect(await todo(both, B)).toEqual([]);
    const answer = { title: 'x', body: '<p>x</p>', homeworkId: prompt.id };
    expect((await call(onlyB, 'POST', '/api/documents', answer)).statusCode).toBe(404);
    const id = await write(both, 'answer', { homeworkId: prompt.id });
    expect((await call(taA, 'GET', `/api/documents/${id}`)).statusCode).toBe(200);
    expect((await call(leaderB, 'GET', `/api/documents/${id}`)).statusCode).toBe(404);
    expect((await call(leaderB, 'GET', `/api/homework/${prompt.id}/responses`)).statusCode).toBe(
      404,
    );
    expect(code(await announce(leaderA, 'no', EVERYONE_CLASS_ID, { kind: 'homework' }))).toBe(
      'validation_failed',
    );
  });

  it('running one class gives no say in another', async () => {
    expect((await announce(leaderB, 'no', A)).statusCode).toBe(404);
    // A leader in one class and a student in the other: a student there.
    const mixed = await person({ a: 'student', b: 'leader' });
    expect((await announce(mixed, 'no', A)).statusCode).toBe(403);
    expect(
      (await call(mixed, 'GET', `/api/leader/documents?unread=true&classId=${A}`)).statusCode,
    ).toBe(403);
  });
});

describe('a SYS_ADMIN with a class role (D50)', () => {
  it('reads what that role reads and no more, and the activity log says who gave it to them', async () => {
    const maintainer = await signedInAdmin(t);
    const before = await call(maintainer, 'POST', `/api/classes/${A}/members`, {
      username: maintainer.username,
      role: 'ta',
    });
    expect(before.statusCode).toBe(200);
    // Their own role changed, so they sign in again, still with the authenticator.
    expect((await call(maintainer, 'GET', '/api/me')).statusCode).toBe(401);
    const again = await signInWithCode(maintainer);

    const toLeaders = await write(await person({ a: 'student' }), 'to leaders');
    const author = await person({ a: 'student' });
    const shared = await write(author, 'shared');
    await share(author, shared, A);
    const inB = await write(onlyB, 'in B', { origin: 'class', classId: B });
    const read = async (id: string) =>
      (await call(again, 'GET', `/api/documents/${id}`)).statusCode;
    expect(await read(shared)).toBe(200);
    expect(await read(toLeaders)).toBe(404);
    expect(await read(inB)).toBe(404);
    // And the management screens still open.
    expect((await call(again, 'GET', '/api/admin/users')).statusCode).toBe(200);

    const log = await call(
      admin,
      'GET',
      `/api/admin/activity?userId=${maintainer.id}&kind=role_changed`,
    );
    expect(log.json().events.map((e: { detail: unknown }) => e.detail)).toEqual([
      { role: 'ta', class: expect.any(String), byUser: maintainer.username },
    ]);
  });
});

describe('entries', () => {
  it('sent to leaders: every leader of my classes, nobody else', async () => {
    const id = await write(both, 'to leaders');
    for (const [who, classId] of [
      [leaderA, A],
      [leaderB, B],
    ] as const) {
      expect(await review(who, classId, 'month=2026-10&audience=leaders')).toContain(id);
      expect(await review(who, classId, 'unread=true')).toContain(id);
    }
    expect(await review(leaderA, EVERYONE_CLASS_ID, 'unread=true')).not.toContain(id);
    expect((await call(taA, 'GET', `/api/documents/${id}`)).statusCode).toBe(404);
    // Read once is read, whichever tab it is looked for in.
    await call(leaderA, 'GET', `/api/documents/${id}`);
    expect(await review(leaderA, A, 'unread=true')).not.toContain(id);

    // Shared with one class, then moved to Everyone: one place at a time.
    expect((await share(both, id, B)).statusCode).toBe(200);
    expect(await open(onlyB, B)).toContain(id);
    expect(await open(both, A)).not.toContain(id);
    expect((await call(taA, 'GET', `/api/documents/${id}`)).statusCode).toBe(404);
    // A's leader still has it, as sent to them, but doesn't run B.
    expect(await review(leaderA, A, 'month=2026-10&audience=leaders')).toContain(id);
    expect(
      (await call(leaderA, 'POST', `/api/documents/${id}/access`, { action: 'unshare' }))
        .statusCode,
    ).toBe(403);
    expect((await share(both, id, EVERYONE_CLASS_ID)).statusCode).toBe(200);
    expect(await open(onlyB, B)).not.toContain(id);
    expect(await open(taA, EVERYONE_CLASS_ID)).toContain(id);
  });

  it('one entry a day in each class, and in Everyone', async () => {
    const w = await person({ a: 'student', b: 'student' });
    const inClass = (classId: string) => ({ origin: 'class', classId });
    const a = await write(w, 'a', inClass(A));
    await write(w, 'b', inClass(B));
    await write(w, 'all', inClass(EVERYONE_CLASS_ID));
    const again = await call(w, 'POST', '/api/documents', { title: 'a2', ...inClass(A) });
    expect(ErrorBody.parse(again.json())).toMatchObject({
      code: 'day_has_entry',
      details: { documentId: a },
    });
    const today = (classId: string) => call(w, 'GET', `/api/documents/today?classId=${classId}`);
    expect((await today(A)).json().class).toBe(a);
    // So today's Diary entry can go to none of them, and its who-can-read choice says so.
    const diary = await write(w, 'diary');
    const view = OwnerEntryView.parse((await call(w, 'GET', `/api/documents/${diary}`)).json());
    expect([...view.classesTaken].sort()).toEqual([A, B, EVERYONE_CLASS_ID].sort());
    expect(code(await share(w, diary, B))).toBe('day_has_shared_entry');
  });

  it('with several classes a write must say which, and only one of mine', async () => {
    expect(code(await call(both, 'POST', '/api/documents', { title: 'x', origin: 'class' }))).toBe(
      'validation_failed',
    );
    expect(
      (await call(onlyB, 'POST', '/api/documents', { title: 'x', origin: 'class', classId: A }))
        .statusCode,
    ).toBe(404);
  });
});

describe('members', () => {
  const members = (who: Who, classId: string) =>
    call(who, 'GET', `/api/classes/${classId}/members`);
  const add = (who: Who, classId: string, username: string, role?: ClassRole) =>
    call(who, 'POST', `/api/classes/${classId}/members`, { username, ...(role ? { role } : {}) });
  const remove = (who: Who, classId: string, id: string) =>
    call(who, 'DELETE', `/api/classes/${classId}/members/${id}`);

  it('class admins add and remove students in their own class only', async () => {
    const newcomer = await person({});
    for (const who of [leaderA, taA]) {
      expect((await add(who, A, newcomer.username)).statusCode).toBe(200);
      const list = ClassMemberList.parse((await members(who, A)).json()).members;
      expect(list.find((m) => m.person.id === newcomer.id)?.role).toBe('student');
      expect((await remove(who, A, newcomer.id)).statusCode).toBe(200);
    }
    expect((await add(leaderA, B, newcomer.username)).statusCode).toBe(404);
    expect((await members(leaderA, B)).statusCode).toBe(404);
    expect((await add(both, A, newcomer.username)).statusCode).toBe(404);
    expect((await add(leaderA, A, 'nobody.here')).statusCode).toBe(404);
    // Everyone has no list to manage.
    expect((await add(leaderA, EVERYONE_CLASS_ID, newcomer.username)).statusCode).toBe(404);
  });

  it('leaders and TAs are a SYS_ADMIN’s to assign, change and remove', async () => {
    const newcomer = await person({});
    expect((await add(leaderA, A, newcomer.username, 'ta')).statusCode).toBe(403);
    expect(code(await add(leaderA, A, taA.username))).toBe('already_member');
    expect((await remove(leaderA, A, taA.id)).statusCode).toBe(403);

    // The account's own role follows the highest it has anywhere.
    const roleOf = async () =>
      (await call(admin, 'GET', `/api/admin/users/${newcomer.id}`)).json().role as string;
    await add(admin, A, newcomer.username, 'ta');
    await add(admin, B, newcomer.username, 'leader');
    expect(await roleOf()).toBe('COURSE_LEADER');
    await remove(admin, B, newcomer.id);
    expect(await roleOf()).toBe('TA');
    // In one class again, the user form can set it; in several, it can't say which.
    const set = (role: string) => call(admin, 'PATCH', `/api/admin/users/${newcomer.id}`, { role });
    expect((await set('NORMAL_USER')).statusCode).toBe(200);
    await add(admin, B, newcomer.username);
    expect(code(await set('TA'))).toBe('validation_failed');
  });

  it('leaving a class: its leaders lose what was sent to them, its members keep what was shared', async () => {
    const w = await person({ a: 'student', b: 'student' });
    const toLeaders = await write(w, 'to leaders');
    const shared = await write(w, 'shared', { origin: 'class', classId: A });
    await remove(leaderA, A, w.id);
    expect((await call(leaderA, 'GET', `/api/documents/${toLeaders}`)).statusCode).toBe(404);
    expect((await call(leaderB, 'GET', `/api/documents/${toLeaders}`)).statusCode).toBe(200);
    expect((await call(both, 'GET', `/api/documents/${shared}`)).statusCode).toBe(200);
  });

  it('only SYS_ADMINs create and rename classes; names are unique', async () => {
    expect((await call(leaderA, 'POST', '/api/admin/classes', { name: 'X' })).statusCode).toBe(403);
    expect(code(await call(admin, 'POST', '/api/admin/classes', { name: 'class b' }))).toBe(
      'class_name_taken',
    );
    expect(
      (await call(admin, 'PUT', `/api/admin/classes/${A}`, { name: 'Class A' })).statusCode,
    ).toBe(200);
    expect(
      (await call(admin, 'PUT', `/api/admin/classes/${EVERYONE_CLASS_ID}`, { name: 'X' }))
        .statusCode,
    ).toBe(404);
  });
});

describe('archiving and deleting', () => {
  const create = async (name: string) =>
    (await call(admin, 'POST', '/api/admin/classes', { name })).json().id as string;
  const archive = (who: Who, id: string, archived: boolean) =>
    call(who, 'PUT', `/api/admin/classes/${id}/archive`, { archived });
  const join = async (classId: string, username: string, role: ClassRole) =>
    expect(
      (await call(admin, 'POST', `/api/classes/${classId}/members`, { username, role })).statusCode,
    ).toBe(200);

  it('an archived class is still read and commented on, but nothing new is posted; it can come back', async () => {
    const old = await create('Old class');
    const leader = await person({});
    await join(old, leader.username, 'leader');
    const student = await person({ a: 'student' });
    await join(old, student.username, 'student');
    // Joining as a leader signed them out: their role changed.
    const lead = { ...leader, ...(await login(t.app, leader.username, TEST_PASSWORD)) };

    const prompt = AnnouncementView.parse(
      (await announce(lead, 'prompt', old, { kind: 'homework' })).json(),
    );
    const draftNotice = (await announce(lead, 'draft', old, { state: 'draft' })).json().id;
    const posted = await write(lead, 'posted', { origin: 'class', classId: old });
    const waiting = OwnDocument.parse(
      (
        await call(student, 'POST', '/api/documents', {
          title: 'w',
          body: '<p>x</p>',
          origin: 'class',
          classId: old,
        })
      ).json(),
    ).id;
    const diary = await write(student, 'diary');

    expect((await archive(lead, old, true)).statusCode).toBe(403);
    expect((await archive(admin, old, true)).statusCode).toBe(200);

    const tab = MeResponse.parse((await call(student, 'GET', '/api/me')).json()).classes;
    expect(tab.find((c) => c.id === old)?.archived).toBe(true);
    expect(await open(student, old)).toEqual([posted]);
    const comment = await call(student, 'PUT', `/api/documents/${posted}/comments/mine`, {
      body: '<p>thanks</p>',
      state: 'submitted',
    });
    expect(comment.statusCode, comment.body).toBe(200);
    const unread = (await call(student, 'GET', '/api/announcements/unread')).json();
    expect(unread.byClass[old]).toBeUndefined();

    const x = { title: 'x', body: '<p>x</p>' };
    const refused = [
      await call(lead, 'POST', '/api/documents', { ...x, origin: 'class', classId: old }),
      await call(student, 'POST', '/api/documents', { ...x, homeworkId: prompt.id }),
      await call(student, 'POST', `/api/documents/${waiting}/submit`, x),
      await share(student, diary, old),
      await announce(lead, 'new', old),
      await call(lead, 'PUT', `/api/announcements/${draftNotice}`, { ...x, state: 'published' }),
    ];
    expect(refused.map(code)).toEqual(refused.map(() => 'class_archived'));
    // It no longer counts as a choice: with one class left, a request needn't name it.
    expect((await call(student, 'GET', '/api/announcements?month=2026-10')).statusCode).toBe(200);

    expect((await archive(admin, old, false)).statusCode).toBe(200);
    expect((await share(student, diary, old)).statusCode).toBe(200);
  });

  it('leaders of an archived class keep what they were sent, and get nothing new while it is archived', async () => {
    const old = await create('Finished class');
    const leader = await person({});
    await join(old, leader.username, 'leader');
    const student = await person({ a: 'student' });
    await join(old, student.username, 'student');
    const lead = { ...leader, ...(await login(t.app, leader.username, TEST_PASSWORD)) };
    const before = await write(student, 'before');
    t.clock.advance(MINUTE);
    await archive(admin, old, true);
    t.clock.advance(MINUTE);
    await shiftEntriesBack(t, student.id);
    const after = await write(student, 'after');

    // The entry itself and the review list are separate code for one rule. The list first: opening marks it read.
    const reads = async (who: Who, id: string) =>
      (await call(who, 'GET', `/api/documents/${id}`)).statusCode;
    expect(await reads(lead, before)).toBe(200);
    expect(await reads(lead, after)).toBe(404);
    expect(await review(lead, old, 'unread=true')).not.toContain(after);
    // Their other class's leaders still get it.
    expect(await review(leaderA, A, 'unread=true')).toContain(after);
    expect(await reads(leaderA, after)).toBe(200);

    await archive(admin, old, false);
    expect(await review(lead, old, 'unread=true')).toContain(after);
    expect(await reads(lead, after)).toBe(200);
  });

  it('/api/me says whether anyone would read what I send to my leaders', async () => {
    const small = await create('Small class');
    const student = await person({});
    const leader = await person({});
    const has = async (who: Who) =>
      MeResponse.parse((await call(who, 'GET', '/api/me')).json()).hasLeaders;
    // Everyone's leaders are not theirs.
    expect(await has(student)).toBe(false);
    await join(small, student.username, 'student');
    await join(small, (await person({})).username, 'ta');
    expect(await has(student)).toBe(false);
    await join(small, leader.username, 'leader');
    expect(await has(student)).toBe(true);
    // A leader is not their own leader.
    expect(await has(await login(t.app, leader.username, TEST_PASSWORD))).toBe(false);
    await archive(admin, small, true);
    expect(await has(student)).toBe(false);
    await archive(admin, small, false);
    await call(admin, 'DELETE', `/api/admin/users/${leader.id}`);
    expect(await has(student)).toBe(false);
  });

  it('only an empty class can be deleted, and its roles go with it', async () => {
    const mistake = await create('Mistake');
    const someone = await person({});
    await join(mistake, someone.username, 'leader');
    const del = (who: Who, id: string) => call(who, 'DELETE', `/api/admin/classes/${id}`);
    expect((await del(leaderA, mistake)).statusCode).toBe(403);
    expect(code(await del(admin, A))).toBe('class_not_empty');
    expect((await del(admin, EVERYONE_CLASS_ID)).statusCode).toBe(404);

    expect((await del(admin, mistake)).statusCode).toBe(200);
    const user = (await call(admin, 'GET', `/api/admin/users/${someone.id}`)).json();
    expect(user.role).toBe('NORMAL_USER');
    expect((await del(admin, mistake)).statusCode).toBe(404);
  });
});
