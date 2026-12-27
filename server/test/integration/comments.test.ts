/**
 * Comments (spec §5.4, D44) against a real database: everyone who can read a sent entry writes one comment,
 * its author any number of their own; one set of limits for all; class admins unpublish. Every role, allowed
 * and denied.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import {
  COMMENT_LIMITS,
  DAILY_LIMITS,
  DAILY_WARNINGS,
  ErrorBody,
  MyComment,
  OwnComment,
  OwnerEntryView,
  ReaderEntryView,
} from '@diary/shared';
import { activityEvents } from '../../src/db/schema.js';
import { EMPTY_PROFILE } from '../../src/services/profiles.js';
import { createUser } from '../../src/services/users.js';
import {
  as,
  createTestApp,
  login,
  signedInAdmin,
  TEST_PASSWORD,
  type Signin,
  type TestApp,
} from '../helpers/app.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t?.close();
});

type Role = 'NORMAL_USER' | 'TA' | 'COURSE_LEADER';
let n = 0;
async function person(role: Role = 'NORMAL_USER') {
  const username = `c${++n}x${role[0]}`;
  const user = await createUser(t.ctx, {
    username,
    password: TEST_PASSWORD,
    role,
    profile: { ...EMPTY_PROFILE, name: `李${n}` },
  });
  return { ...(await login(t.app, username, TEST_PASSWORD)), id: user.id };
}
type Who = Pick<Signin, 'cookie' | 'csrf'>;

const call = (
  who: Who | null,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  payload?: object,
) => t.app.inject({ method, url, headers: who ? as(who) : {}, ...(payload ? { payload } : {}) });
const code = (res: { json: () => unknown }) => ErrorBody.parse(res.json()).code;
const say = (
  who: Who | null,
  id: string,
  body: string,
  state: 'draft' | 'submitted' = 'submitted',
) => call(who, 'PUT', `/api/documents/${id}/comments/mine`, { body, state });
const addOwn = (who: Who, id: string, body: string, state: 'draft' | 'submitted' = 'submitted') =>
  call(who, 'POST', `/api/documents/${id}/comments`, { body, state });
const unpublish = (who: Who | null, id: string, commentId: string) =>
  call(who, 'POST', `/api/documents/${id}/comments/${commentId}/unpublish`);
const own = async (who: Who, id: string) =>
  OwnerEntryView.parse((await call(who, 'GET', `/api/documents/${id}`)).json());
const asReader = async (who: Who, id: string) =>
  ReaderEntryView.parse((await call(who, 'GET', `/api/documents/${id}`)).json());

/** A sent entry by `owner`: shared with the class, or sent to leaders only. */
async function sent(owner: Who, audience: 'class' | 'leaders' = 'class'): Promise<string> {
  const { id } = (await call(owner, 'POST', '/api/documents', { title: 't', body: '' })).json();
  await call(owner, 'POST', `/api/documents/${id}/submit`, { title: 't', body: '<p>x</p>' });
  if (audience === 'class') {
    await call(owner, 'POST', `/api/documents/${id}/access`, { action: 'share', scope: 'course' });
  }
  return id;
}

describe('who may comment (D44)', () => {
  it('every reader but the author, once: leaders, TAs on what they reach, classmates on shared entries', async () => {
    const [student, classmate, ta, leader] = [
      await person(),
      await person(),
      await person('TA'),
      await person('COURSE_LEADER'),
    ];
    const admin = await signedInAdmin(t);
    const shared = await sent(student, 'class');
    for (const who of [classmate, ta, leader]) {
      expect((await say(who, shared, '<p>well said</p>')).statusCode).toBe(200);
    }
    // The author writes their own instead; a SYS_ADMIN outside the class doesn't see it (D50); nobody signed out.
    expect((await say(student, shared, '<p>me</p>')).statusCode).toBe(403);
    expect((await say(admin, shared, '<p>x</p>')).statusCode).toBe(404);
    expect((await say(null, shared, '<p>x</p>')).statusCode).toBe(401);

    // Sent to leaders only: leaders comment there; a classmate or a TA can't even see it.
    const toLeaders = await sent(await person(), 'leaders');
    expect((await say(leader, toLeaders, '<p>x</p>')).statusCode).toBe(200);
    expect((await say(classmate, toLeaders, '<p>x</p>')).statusCode).toBe(404);
    expect((await say(ta, toLeaders, '<p>x</p>')).statusCode).toBe(404);
  });

  it('one comment each, which its writer edits; the reader gets it as myComment, the others in the list', async () => {
    const [student, classmate, other] = [await person(), await person(), await person()];
    const id = await sent(student);
    await say(classmate, id, '<p>first</p>');
    expect(MyComment.parse((await say(classmate, id, '<p>edited</p>')).json())).toMatchObject({
      body: '<p>edited</p>',
      state: 'submitted',
    });
    const mine = await asReader(classmate, id);
    expect(mine.myComment?.body).toBe('<p>edited</p>');
    expect(mine.comments).toEqual([]);
    const theirs = await asReader(other, id);
    expect(theirs.myComment).toBeNull();
    expect(theirs.comments).toMatchObject([{ body: '<p>edited</p>', byOwner: false }]);
    expect((await own(student, id)).comments).toMatchObject([
      { body: '<p>edited</p>', isNew: true },
    ]);
  });
});

describe('the author’s own comments (D44)', () => {
  it('any number, each changed, taken back or deleted by them alone; readers see them as the author’s', async () => {
    const [student, classmate] = [await person(), await person()];
    const id = await sent(student);
    const first = OwnComment.parse((await addOwn(student, id, '<p>an afterthought</p>')).json());
    await addOwn(student, id, '<p>thank you all</p>');
    const draft = OwnComment.parse((await addOwn(student, id, '<p>not yet</p>', 'draft')).json());
    const view = await own(student, id);
    expect(view.ownComments.map((c) => [c.body, c.state])).toEqual([
      ['<p>an afterthought</p>', 'submitted'],
      ['<p>thank you all</p>', 'submitted'],
      ['<p>not yet</p>', 'draft'],
    ]);
    expect(view.comments).toEqual([]);
    expect((await asReader(classmate, id)).comments).toMatchObject([
      { body: '<p>an afterthought</p>', byOwner: true },
      { body: '<p>thank you all</p>', byOwner: true },
    ]);
    // Taken back, deleted; nobody else can touch them.
    const url = (commentId: string) => `/api/documents/${id}/comments/${commentId}`;
    const back = await call(student, 'PUT', url(first.id), {
      body: '<p>an afterthought</p>',
      state: 'draft',
    });
    expect(OwnComment.parse(back.json()).state).toBe('draft');
    expect((await call(student, 'DELETE', url(draft.id))).statusCode).toBe(200);
    expect((await call(classmate, 'DELETE', url(first.id))).statusCode).toBe(403);
    expect((await asReader(classmate, id)).comments.map((c) => c.body)).toEqual([
      '<p>thank you all</p>',
    ]);
    // Only on a sent entry, and only the author.
    const writer = await person();
    const { id: unsent } = (
      await call(writer, 'POST', '/api/documents', { title: 'u', body: '' })
    ).json();
    expect((await addOwn(writer, unsent, '<p>x</p>')).statusCode).toBe(403);
    expect((await addOwn(classmate, id, '<p>x</p>')).statusCode).toBe(403);
  });

  it('never stop the author taking the entry back; a classmate’s comment does', async () => {
    const [student, classmate] = [await person(), await person()];
    const id = await sent(student);
    await addOwn(student, id, '<p>mine</p>');
    expect((await call(student, 'POST', `/api/documents/${id}/withdraw`)).statusCode).toBe(200);
    await call(student, 'POST', `/api/documents/${id}/submit`, { title: 't', body: '<p>y</p>' });
    await call(student, 'POST', `/api/documents/${id}/access`, {
      action: 'share',
      scope: 'course',
    });
    await say(classmate, id, '<p>hello</p>');
    expect(code(await call(student, 'POST', `/api/documents/${id}/withdraw`))).toBe('has_comments');
  });
});

describe('limits: one set for every comment (D44)', () => {
  it('no photos and 1,000 characters, leaders included; a draft may run long', async () => {
    const leader = await person('COURSE_LEADER');
    const id = await sent(await person());
    const png = `<img src="data:image/png;base64,${Buffer.alloc(10, 1).toString('base64')}">`;
    expect(code(await say(leader, id, `<p>look</p>${png}`))).toBe('validation_failed');
    const long = `<p>${'念'.repeat(COMMENT_LIMITS.chars + 1)}</p>`;
    expect((await say(leader, id, long, 'draft')).statusCode).toBe(200);
    expect(ErrorBody.parse((await say(leader, id, long)).json())).toMatchObject({
      code: 'limit_reached',
      details: { limit: 'chars' },
    });
    expect((await say(leader, id, `<p>${'念'.repeat(COMMENT_LIMITS.chars)}</p>`)).statusCode).toBe(
      200,
    );
  });

  it(`${DAILY_LIMITS.comment} submitted a day, the author's own included; warns at ${DAILY_WARNINGS.comment}`, async () => {
    const writer = await person();
    const id = await sent(writer);
    for (let i = 1; i <= DAILY_LIMITS.comment; i++) {
      expect((await addOwn(writer, id, `<p>${i}</p>`)).statusCode, `comment ${i}`).toBe(201);
    }
    expect(ErrorBody.parse((await addOwn(writer, id, '<p>one more</p>')).json())).toMatchObject({
      code: 'limit_reached',
      details: { limit: 'comment' },
    });
    // Drafts don't count.
    expect((await addOwn(writer, id, '<p>later</p>', 'draft')).statusCode).toBe(201);
    const warnings = await t.ctx.db
      .select()
      .from(activityEvents)
      .where(
        and(eq(activityEvents.userId, writer.id), eq(activityEvents.kind, 'elevated_activity')),
      );
    expect(warnings.map((e) => e.detail)).toEqual([
      { usage: 'comment', count: DAILY_WARNINGS.comment },
    ]);
  });
});

describe('unpublishing (D44)', () => {
  it('a class admin sends a comment back to its writer, who sends it again only changed', async () => {
    const [student, classmate, leader] = [
      await person(),
      await person(),
      await person('COURSE_LEADER'),
    ];
    const id = await sent(student);
    await say(classmate, id, '<p>harsh words</p>');
    const commentId = (await own(student, id)).comments[0]!.id;

    expect((await unpublish(classmate, id, commentId)).statusCode).toBe(403);
    expect((await unpublish(student, id, commentId)).statusCode).toBe(403);
    expect((await unpublish(leader, id, commentId)).statusCode).toBe(200);
    expect((await own(student, id)).comments).toEqual([]);
    expect((await asReader(classmate, id)).myComment).toMatchObject({
      state: 'draft',
      unpublished: true,
    });
    // Already a draft: nothing to unpublish.
    expect(code(await unpublish(leader, id, commentId))).toBe('invalid_transition');

    expect(code(await say(classmate, id, '<p>harsh words</p>'))).toBe('comment_unpublished');
    // Saved as a draft, it keeps the mark; sent changed, it goes up again.
    expect(
      MyComment.parse((await say(classmate, id, '<p>kinder</p>', 'draft')).json()).unpublished,
    ).toBe(true);
    expect(MyComment.parse((await say(classmate, id, '<p>kinder</p>')).json())).toMatchObject({
      state: 'submitted',
      unpublished: false,
    });
    const events = await t.ctx.db
      .select()
      .from(activityEvents)
      .where(
        and(eq(activityEvents.userId, leader.id), eq(activityEvents.kind, 'comment_unpublished')),
      );
    expect(events).toHaveLength(1);
  });

  it('a TA unpublishes on entries they reach, never on one sent to leaders only', async () => {
    const [ta, leader] = [await person('TA'), await person('COURSE_LEADER')];
    const shared = await sent(await person());
    await say(leader, shared, '<p>a</p>');
    const onShared = (await asReader(await person(), shared)).comments[0]!.id;
    expect((await unpublish(ta, shared, onShared)).statusCode).toBe(200);
    const toLeaders = await sent(await person(), 'leaders');
    await say(leader, toLeaders, '<p>b</p>');
    expect((await unpublish(ta, toLeaders, onShared)).statusCode).toBe(404);
  });
});
