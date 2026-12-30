/**
 * Downloads (D63, docs/ARCHITECTURE.md §8.26): who may take what, that the filters match what the screens list, and
 * that taking a file doesn't pass for reading. Against a real database.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import {
  AdminClassList,
  DownloadAnnouncement,
  DownloadEntry,
  DownloadList,
  LeaderDocumentList,
  OwnerEntryView,
  UnreadAnnouncements,
  type ClassRole,
} from '@diary/shared';
import { homeworkReviews, readAudit } from '../../src/db/schema.js';
import { EMPTY_PROFILE } from '../../src/services/profiles.js';
import { createUser } from '../../src/services/users.js';
import {
  as,
  createTestApp,
  DAY,
  login,
  signedInAdmin,
  TEST_PASSWORD,
  type Signin,
  type TestApp,
} from '../helpers/app.js';

type Who = Pick<Signin, 'cookie' | 'csrf'>;
let t: TestApp;
let classId: string;
let otherClass: string;

const call = (who: Who, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
  t.app.inject({ method, url, headers: as(who), ...(payload ? { payload } : {}) });
const ok = async (who: Who, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) => {
  const res = await call(who, method, url, payload);
  expect(res.statusCode, `${url}: ${res.body}`).toBeLessThan(300);
  return res.json();
};
const ids = async (who: Who, url: string) =>
  DownloadList.parse(await ok(who, 'GET', url)).items.map((i) => i.id);
const inClass = (query = '') => `/api/downloads/class?classId=${classId}${query}`;

async function person(username: string, role: ClassRole, place: string) {
  const user = await createUser(t.ctx, {
    username,
    password: TEST_PASSWORD,
    role: 'NORMAL_USER',
    profile: { ...EMPTY_PROFILE, name: `Name of ${username}` },
  });
  await ok(admin, 'POST', `/api/classes/${place}/members`, { username, role });
  return { ...(await login(t.app, username, TEST_PASSWORD, { remember: true })), id: user.id };
}
type Person = Awaited<ReturnType<typeof person>>;

/** A sent entry; `share` also shares it with the class. */
async function sent(who: Who, title: string, { share = false, ...input }: Record<string, unknown>) {
  const body = `<p>${title}</p>`;
  const { id } = await ok(who, 'POST', '/api/documents', { title, body, ...input });
  await ok(who, 'POST', `/api/documents/${id}/submit`, { title, body });
  if (share) {
    await ok(who, 'POST', `/api/documents/${id}/access`, {
      action: 'share',
      scope: 'course',
      classId,
    });
  }
  return id as string;
}
const announce = async (who: Who, title: string, kind: string) =>
  (
    await ok(who, 'POST', '/api/announcements', {
      title,
      body: `<p>${title}</p>`,
      state: 'published',
      kind,
      classId,
    })
  ).id as string;

let admin: Awaited<ReturnType<typeof signedInAdmin>>;
let leader: Person;
let ta: Person;
let otherLeader: Person;
let ann: Person;
let ben: Person;
/** In the order posted: October, then three on 1 November, then 2 November. */
const made: Record<'shared' | 'notice' | 'prompt' | 'private' | 'benShared' | 'answer', string> = {
  shared: '',
  notice: '',
  prompt: '',
  private: '',
  benShared: '',
  answer: '',
};

beforeAll(async () => {
  t = await createTestApp();
  admin = await signedInAdmin(t, { remember: true });
  classId = AdminClassList.parse(await ok(admin, 'GET', '/api/admin/classes')).classes[0]?.id ?? '';
  otherClass = (await ok(admin, 'POST', '/api/admin/classes', { name: 'Other' })).id;
  leader = await person('dl_leader', 'leader', classId);
  ta = await person('dl_ta', 'ta', classId);
  otherLeader = await person('dl_other', 'leader', otherClass);
  ann = await person('dl_ann', 'student', classId);
  ben = await person('dl_ben', 'student', classId);

  made.shared = await sent(ann, 'shared', { share: true });
  t.clock.advance(18 * DAY);
  made.notice = await announce(leader, 'notice', 'notice');
  t.clock.advance(1000);
  made.prompt = await announce(leader, 'prompt', 'homework');
  t.clock.advance(1000);
  made.private = await sent(ann, 'private', {});
  t.clock.advance(DAY);
  made.benShared = await sent(ben, 'ben', { share: true });
  t.clock.advance(1000);
  made.answer = await sent(ann, 'answer', { homeworkId: made.prompt });
});
afterAll(async () => {
  await t?.close();
});

describe('my own writing', () => {
  it('lists mine alone, oldest first: Diary entries or everything, one month or all', async () => {
    expect(await ids(ann, '/api/downloads/mine')).toEqual([made.shared, made.private]);
    expect(await ids(ann, '/api/downloads/mine?show=all')).toEqual([
      made.shared,
      made.private,
      made.answer,
    ]);
    expect(await ids(ann, '/api/downloads/mine?month=2026-11')).toEqual([made.private]);
  });

  it('has the submitted comments, and my unpublished changes only in my own file; new comments stay new', async () => {
    await ok(leader, 'PUT', `/api/documents/${made.shared}/comments/mine`, {
      body: '<p>hello</p>',
      state: 'submitted',
    });
    await ok(ann, 'PUT', `/api/documents/${made.shared}/draft`, {
      title: 'shared',
      body: '<p>changed</p>',
    });
    const url = `/api/downloads/entries/${made.shared}`;
    // An unsent comment is its writer's alone.
    await ok(ben, 'PUT', `/api/documents/${made.shared}/comments/mine`, {
      body: '<p>unsent</p>',
      state: 'draft',
    });
    expect(DownloadEntry.parse(await ok(ann, 'GET', `${url}?own=true`))).toMatchObject({
      body: '<p>changed</p>',
      comments: [{ body: '<p>hello</p>', authorName: 'Name of dl_leader' }],
    });
    expect(DownloadEntry.parse(await ok(ann, 'GET', url))).toMatchObject({
      body: '<p>shared</p>',
    });
    // A leader never gets the draft, whatever they ask for.
    expect(DownloadEntry.parse(await ok(leader, 'GET', `${url}?own=true`))).toMatchObject({
      body: '<p>shared</p>',
      comments: [{ body: '<p>hello</p>' }],
    });
    const view = OwnerEntryView.parse(await ok(ann, 'GET', `/api/documents/${made.shared}`));
    expect(view.comments.map((c) => c.isNew)).toEqual([true]);
  });
});

describe('a class', () => {
  it('matches the filters: type, month, day and author', async () => {
    expect(await ids(leader, inClass())).toEqual([
      made.shared,
      made.notice,
      made.prompt,
      made.benShared,
    ]);
    expect(await ids(leader, inClass('&type=announcements'))).toEqual([made.notice]);
    expect(await ids(leader, inClass('&type=homework'))).toEqual([made.prompt]);
    expect(await ids(leader, inClass('&type=leaders'))).toEqual([made.private]);
    expect(await ids(leader, inClass('&type=diaries&month=2026-11'))).toEqual([made.benShared]);
    expect(await ids(leader, inClass(`&type=diaries&user=${ann.id}`))).toEqual([made.shared]);
    expect(await ids(leader, inClass('&date=2026-11-01'))).toEqual([made.notice, made.prompt]);
  });

  it('is for its own class admins, and To leaders for its leaders', async () => {
    expect((await call(ann, 'GET', inClass())).statusCode).toBe(403);
    expect((await call(otherLeader, 'GET', inClass())).statusCode).toBe(404);
    expect((await call(ta, 'GET', inClass('&type=leaders'))).statusCode).toBe(403);
    expect(await ids(ta, inClass('&type=diaries'))).toEqual([made.shared, made.benShared]);
  });
});

describe('content', () => {
  it('is only for its owner and the class admins who review it', async () => {
    const status = async (who: Who, id: string, kind = 'entries') =>
      (await call(who, 'GET', `/api/downloads/${kind}/${id}`)).statusCode;
    // A classmate can read a shared entry in the app, but not download it.
    expect(await status(ann, made.benShared)).toBe(404);
    expect(await status(ta, made.benShared)).toBe(200);
    expect(await status(ta, made.private)).toBe(404);
    expect(await status(otherLeader, made.private)).toBe(404);
    expect(await status(leader, made.private)).toBe(200);
    expect(await status(ann, made.notice, 'announcements')).toBe(403);
    expect(await status(otherLeader, made.notice, 'announcements')).toBe(404);
    await ok(ann, 'POST', `/api/announcements/${made.notice}/replies`, { body: 'thanks' });
    expect(
      DownloadAnnouncement.parse(
        await ok(ta, 'GET', `/api/downloads/announcements/${made.notice}`),
      ),
    ).toMatchObject({
      body: '<p>notice</p>',
      authorName: 'Name of dl_leader',
      kind: 'notice',
      replies: [{ body: 'thanks', authorName: 'Name of dl_ann' }],
    });
  });

  it('leaves every reading record alone', async () => {
    const unread = async () =>
      LeaderDocumentList.parse(
        await ok(ta, 'GET', `/api/leader/documents?unread=true&classId=${classId}`),
      ).documents.map((d) => d.id);
    const badge = async () =>
      UnreadAnnouncements.parse(await ok(ta, 'GET', '/api/announcements/unread')).count;
    const [entriesBefore, badgeBefore] = [await unread(), await badge()];
    expect(entriesBefore).toContain(made.answer);
    expect(badgeBefore).toBeGreaterThan(0);

    expect(
      DownloadEntry.parse(await ok(ta, 'GET', `/api/downloads/entries/${made.answer}`)),
    ).toMatchObject({ authorName: 'Name of dl_ann', homework: { title: 'prompt' } });
    await ok(ta, 'GET', `/api/downloads/announcements/${made.prompt}`);

    expect(await unread()).toEqual(entriesBefore);
    expect(await badge()).toBe(badgeBefore);
    const db = t.ctx.db;
    expect(await db.select().from(readAudit).where(eq(readAudit.documentId, made.answer))).toEqual(
      [],
    );
    expect(
      await db.select().from(homeworkReviews).where(eq(homeworkReviews.documentId, made.answer)),
    ).toEqual([]);
  });
});
