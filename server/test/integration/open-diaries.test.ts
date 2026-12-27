/**
 * Open diaries (spec §5.3, §6.1; docs/ARCHITECTURE.md §7.1): once a leader approves sharing, any signed-in user
 * reads the submitted version and submitted comments, and nothing more.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { ErrorBody, LeaderDocumentList, OpenDocumentList, ReaderEntryView } from '@diary/shared';
import { documents, readAudit } from '../../src/db/schema.js';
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
  shiftEntriesBack,
} from '../helpers/app.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t?.close();
});

let n = 0;
async function person(role: 'NORMAL_USER' | 'COURSE_LEADER' = 'NORMAL_USER') {
  const username = `o${++n}x${Date.now() % 10000}`;
  const user = await createUser(t.ctx, {
    username,
    password: TEST_PASSWORD,
    role,
    profile: { ...EMPTY_PROFILE, name: `吳${n}` },
  });
  return { ...(await login(t.app, username, TEST_PASSWORD)), id: user.id, username };
}
type Who = Pick<Signin, 'cookie' | 'csrf'>;

const call = (who: Who | null, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
  t.app.inject({ method, url, headers: who ? as(who) : {}, ...(payload ? { payload } : {}) });
const code = (res: { json: () => unknown }) => ErrorBody.parse(res.json()).code;
const openList = async (who: Who, month = '2026-10') =>
  OpenDocumentList.parse((await call(who, 'GET', `/api/documents/open?month=${month}`)).json())
    .documents;

let leader: Awaited<ReturnType<typeof person>>;
beforeAll(async () => {
  leader = await person('COURSE_LEADER');
});

/**
 * A submitted entry by `owner`, shared by them unless `share` says otherwise; `unshared` means shared and then
 * unshared by the leader.
 */
async function entry(
  owner: Who & { id: string },
  title: string,
  body: string,
  share: 'shared' | 'unshared' | 'private' = 'shared',
): Promise<string> {
  // One entry a day (D43): earlier ones move to earlier days, keeping today for this one.
  await shiftEntriesBack(t, owner.id);
  const { id } = (await call(owner, 'POST', '/api/documents', { title, body })).json();
  await call(owner, 'POST', `/api/documents/${id}/submit`, { title, body });
  if (share !== 'private')
    await call(owner, 'POST', `/api/documents/${id}/access`, { action: 'share', scope: 'course' });
  if (share === 'unshared')
    await call(leader, 'POST', `/api/documents/${id}/access`, { action: 'unshare' });
  return id;
}

describe('reading a shared entry (spec §5.3)', () => {
  it('shows the submitted version and submitted comments only, and is not audited', async () => {
    const owner = await person();
    const id = await entry(owner, '公開', '<p>shared text</p>');
    await call(owner, 'PUT', `/api/documents/${id}/draft`, {
      title: 'pending title',
      body: '<p>OWNER-DRAFT</p>',
    });
    await call(leader, 'PUT', `/api/documents/${id}/comments/mine`, {
      body: '<p>visible comment</p>',
      state: 'submitted',
    });
    await call(await person('COURSE_LEADER'), 'PUT', `/api/documents/${id}/comments/mine`, {
      body: '<p>LEADER-DRAFT</p>',
      state: 'draft',
    });

    const reader = await person();
    const res = await call(reader, 'GET', `/api/documents/${id}`);
    const seen = ReaderEntryView.parse(res.json());
    expect(seen).toMatchObject({
      view: 'reader',
      title: '公開',
      body: '<p>shared text</p>',
      author: { id: owner.id },
      comments: [{ body: '<p>visible comment</p>' }],
    });
    expect(res.body).not.toContain('OWNER-DRAFT');
    expect(res.body).not.toContain('LEADER-DRAFT');
    expect(res.body).not.toContain('pending title');
    // History stays with the owner and leaders.
    expect((await call(reader, 'GET', `/api/documents/${id}/versions`)).statusCode).toBe(403);
    // The read audit is for leaders' reads only.
    const reads = await t.ctx.db.select().from(readAudit).where(eq(readAudit.documentId, id));
    expect(reads).toEqual([]);
  });

  it('a private entry stays invisible, and so does one unshared again', async () => {
    const owner = await person();
    const reader = await person();
    const privateId = await entry(owner, 'private', '<p>x</p>', 'private');
    const sharedId = await entry(owner, 'shared', '<p>x</p>');
    expect((await call(reader, 'GET', `/api/documents/${privateId}`)).statusCode).toBe(404);
    expect((await call(reader, 'GET', `/api/documents/${sharedId}`)).statusCode).toBe(200);
    await call(owner, 'POST', `/api/documents/${sharedId}/access`, { action: 'unshare' });
    expect((await call(reader, 'GET', `/api/documents/${sharedId}`)).statusCode).toBe(404);
  });

  it('a reader can read and comment (D44), but never write or change sharing', async () => {
    const owner = await person();
    const reader = await person();
    const id = await entry(owner, 'look only', '<p>x</p>');
    const attempts = [
      ['PUT', `/api/documents/${id}/draft`, { title: 'x', body: '<p>x</p>' }, 'not_found'],
      ['POST', `/api/documents/${id}/submit`, { title: 'x', body: '<p>x</p>' }, 'not_found'],
      ['POST', `/api/documents/${id}/access`, { action: 'unshare' }, 'forbidden'],
    ] as const;
    for (const [method, url, payload, expected] of attempts) {
      expect(code(await call(reader, method, url, payload)), url).toBe(expected);
    }
    const said = await call(reader, 'PUT', `/api/documents/${id}/comments/mine`, {
      body: '<p>x</p>',
      state: 'submitted',
    });
    expect(said.statusCode).toBe(200);
  });
});

describe('the 開放日記 list (spec §6.1)', () => {
  it('lists shared entries for the month, mine included, with submitted-comment counts', async () => {
    const owner = await person();
    const me = await person();
    const theirs = await entry(owner, 'theirs', '<p>x</p>');
    const mine = await entry(me, 'mine', '<p>x</p>');
    const unshared = await entry(owner, 'unshared', '<p>x</p>', 'unshared');
    await call(leader, 'PUT', `/api/documents/${theirs}/comments/mine`, {
      body: '<p>sent</p>',
      state: 'submitted',
    });
    await call(await person('COURSE_LEADER'), 'PUT', `/api/documents/${theirs}/comments/mine`, {
      body: '<p>draft</p>',
      state: 'draft',
    });

    const list = await openList(me);
    const ids = list.map((d) => d.id);
    expect(ids).toEqual(expect.arrayContaining([theirs, mine]));
    expect(ids).not.toContain(unshared);
    expect(list.find((d) => d.id === theirs)).toMatchObject({
      title: 'theirs',
      author: { id: owner.id, username: owner.username },
      commentCount: 1,
    });
    expect(await openList(me, '2026-09')).toEqual([]);
  });

  it('lists by when entries were posted, not by their writers’ own dates, and an edit moves nothing', async () => {
    const post = async (title: string, timeZone: string, access: object) => {
      const owner = await person();
      const send = (url: string, payload: object) =>
        t.app.inject({ method: 'POST', url, headers: as(owner, timeZone), payload });
      const body = '<p>x</p>';
      const { id, diaryDate } = (await send('/api/documents', { title, body })).json();
      await send(`/api/documents/${id}/submit`, { title, body });
      await send(`/api/documents/${id}/access`, access);
      t.clock.advance(60_000);
      const edit = () => send(`/api/documents/${id}/submit`, { title, body: '<p>edited</p>' });
      return { id: String(id), diaryDate: String(diaryDate), edit };
    };
    const share = { action: 'share', scope: 'course' };
    const unshare = { action: 'unshare' };
    const toLeaders = async () =>
      LeaderDocumentList.parse(
        (await call(leader, 'GET', '/api/leader/documents?month=2026-10&audience=leaders')).json(),
      ).documents;

    for (const [access, list] of [
      [share, () => openList(leader)],
      [unshare, toLeaders],
    ] as const) {
      // Already tomorrow in Kiritimati (UTC+14) when it's posted, a minute before the one from New York.
      const first = await post('first', 'Pacific/Kiritimati', access);
      const second = await post('second', 'America/New_York', access);
      expect(first.diaryDate > second.diaryDate).toBe(true);
      expect((await first.edit()).statusCode).toBe(200);
      const ids = (await list()).map((d) => d.id);
      expect(ids.filter((id) => id === first.id || id === second.id)).toEqual([
        second.id,
        first.id,
      ]);
    }
  });

  it('puts an entry in the month it was posted in for the reader, in the zone their device is in now', async () => {
    const owner = await person();
    const shared = await entry(owner, 'shared', '<p>x</p>');
    const toLeaders = await entry(owner, 'to leaders', '<p>x</p>', 'private');
    // Midnight, so 1 November, in Shanghai; still 31 October in New York.
    await t.ctx.db
      .update(documents)
      .set({ firstSubmittedAt: new Date('2026-10-31T16:00:00Z') })
      .where(eq(documents.ownerId, owner.id));
    const listed = async (url: string, timeZone: string) => {
      const res = await t.app.inject({ method: 'GET', url, headers: as(leader, timeZone) });
      return (res.json().documents as { id: string }[]).map((d) => d.id);
    };
    for (const [id, url] of [
      [shared, '/api/documents/open?'],
      [toLeaders, '/api/leader/documents?audience=leaders&'],
    ] as const) {
      expect(await listed(`${url}month=2026-11`, 'Asia/Shanghai')).toContain(id);
      expect(await listed(`${url}month=2026-10`, 'Asia/Shanghai')).not.toContain(id);
      // The same reader, after travelling.
      expect(await listed(`${url}month=2026-10`, 'America/New_York')).toContain(id);
      expect(await listed(`${url}month=2026-11`, 'America/New_York')).not.toContain(id);
    }
  });

  it('is for members: anonymous callers get 401, and a SYS_ADMIN in no class sees only Everyone (D50)', async () => {
    expect((await call(null, 'GET', '/api/documents/open?month=2026-10')).statusCode).toBe(401);
    const admin = await signedInAdmin(t);
    const seen = await call(admin, 'GET', '/api/documents/open?month=2026-10');
    expect(seen.json().documents).toEqual([]);
    expect((await call(leader, 'GET', '/api/documents/open?month=2026-10')).statusCode).toBe(200);
  });
});
