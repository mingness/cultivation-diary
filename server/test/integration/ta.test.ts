/**
 * TAs (D41, docs/ARCHITECTURE.md §8.16): they run the class as leaders do, but an entry sent to leaders and
 * not shared doesn't exist for them, in any read, list or count. Against a real database.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ErrorBody,
  LeaderDocumentList,
  LeaderEntryView,
  OwnerEntryView,
  type Role,
} from '@diary/shared';
import { EMPTY_PROFILE } from '../../src/services/profiles.js';
import { createUser } from '../../src/services/users.js';
import {
  as,
  createTestApp,
  login,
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

let n = 0;
async function person(role: Role = 'NORMAL_USER') {
  const username = `ta${++n}`;
  const user = await createUser(t.ctx, {
    username,
    password: TEST_PASSWORD,
    role,
    profile: EMPTY_PROFILE,
  });
  const signin = await login(t.app, username, TEST_PASSWORD, { remember: true });
  return { ...signin, id: user.id };
}
type Who = Pick<Signin, 'cookie' | 'csrf'>;

const call = (who: Who, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
  t.app.inject({ method, url, headers: as(who), ...(payload ? { payload } : {}) });
const code = (res: { json: () => unknown }) => ErrorBody.parse(res.json()).code;
const comment = (who: Who, id: string, body: string) =>
  call(who, 'PUT', `/api/documents/${id}/comments/mine`, { body, state: 'submitted' });
const share = (who: Who, id: string) =>
  call(who, 'POST', `/api/documents/${id}/access`, { action: 'share', scope: 'course' });

/** An entry by `owner`, sent to leaders (submitted, not shared). The test clock's date is 2026-10-14. */
async function sent(owner: Who, title: string): Promise<string> {
  const body = `<p>${title}</p>`;
  const { id } = (await call(owner, 'POST', '/api/documents', { title, body })).json();
  await call(owner, 'POST', `/api/documents/${id}/submit`, { title, body });
  return id;
}

/** Both class-admin lists (D42), as `who` sees them, narrowed to `owner`'s entries. */
async function reviewLists(who: Who, ownerId: string) {
  const ids = async (url: string) =>
    LeaderDocumentList.parse((await call(who, 'GET', url)).json())
      .documents.filter((d) => d.author.id === ownerId)
      .map((d) => d.id);
  return {
    toLeaders: await ids('/api/leader/documents?month=2026-10&audience=leaders'),
    unread: await ids('/api/leader/documents?unread=true&size=100'),
  };
}

describe('an entry sent to leaders only', () => {
  it('doesn’t exist for a TA: no read, history, comment, unshare, list or count', async () => {
    const student = await person();
    const ta = await person('TA');
    const leader = await person('COURSE_LEADER');
    const id = await sent(student, 'for my leaders');

    // The leader reaches it, so the entry is there to be found.
    expect(await reviewLists(leader, student.id)).toEqual({ toLeaders: [id], unread: [id] });
    expect((await call(leader, 'GET', `/api/documents/${id}`)).statusCode).toBe(200);

    for (const res of [
      await call(ta, 'GET', `/api/documents/${id}`),
      await call(ta, 'GET', `/api/documents/${id}/versions`),
      await comment(ta, id, '<p>hello</p>'),
      await call(ta, 'POST', `/api/documents/${id}/access`, { action: 'unshare' }),
    ]) {
      expect(res.statusCode).toBe(404);
      expect(code(res)).toBe('not_found');
    }
    expect(await reviewLists(ta, student.id)).toEqual({ toLeaders: [], unread: [] });
  });

  it('a TA’s own goes to the leaders, not to other TAs', async () => {
    const ta = await person('TA');
    const otherTa = await person('TA');
    const leader = await person('COURSE_LEADER');
    const id = await sent(ta, 'a TA’s notes');

    expect((await call(leader, 'GET', `/api/documents/${id}`)).statusCode).toBe(200);
    expect((await call(otherTa, 'GET', `/api/documents/${id}`)).statusCode).toBe(404);
  });
});

describe('a shared entry', () => {
  it('a TA reviews it as a class admin: reads, comments, marks it read, and may unshare it', async () => {
    const student = await person();
    const ta = await person('TA');
    const id = await sent(student, 'for the class');
    expect((await share(student, id)).statusCode).toBe(200);

    // A shared entry is never one of To leaders.
    expect(await reviewLists(ta, student.id)).toEqual({ toLeaders: [], unread: [id] });
    const read = LeaderEntryView.parse((await call(ta, 'GET', `/api/documents/${id}`)).json());
    expect(read.view).toBe('leader');
    expect((await reviewLists(ta, student.id)).unread).toEqual([]);

    expect((await comment(ta, id, '<p>well seen</p>')).statusCode).toBe(200);
    const owner = OwnerEntryView.parse((await call(student, 'GET', `/api/documents/${id}`)).json());
    expect(owner.comments).toHaveLength(1);
    // TAs get a class admin's colour, like leaders (D36).
    expect(owner.comments[0]?.authorColour).not.toBeNull();

    expect(
      (await call(ta, 'POST', `/api/documents/${id}/access`, { action: 'unshare' })).statusCode,
    ).toBe(200);
    // Back to leaders only, so the TA loses it.
    expect((await call(ta, 'GET', `/api/documents/${id}`)).statusCode).toBe(404);
  });
});

describe('running the class', () => {
  it('a TA may set what is recited, as leaders may', async () => {
    const ta = await person('TA');
    const recite = await call(ta, 'PUT', '/api/count/recitation', {
      recitation: 'amitabha',
      goal: null,
      restart: true,
    });
    expect(recite.statusCode).toBe(200);
  });
});
