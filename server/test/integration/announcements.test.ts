/**
 * Course announcements and their replies (spec §6.7, docs/ARCHITECTURE.md §8.12, D32) against a real database:
 * every role, allowed and denied; drafts, publishing and editing; the reply thread; unread state; limits.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import {
  ANNOUNCEMENT_LIMITS,
  AnnouncementList,
  AnnouncementView,
  DAILY_LIMITS,
  DAILY_WARNINGS,
  ErrorBody,
  personName,
  Reply,
} from '@diary/shared';
import { activityEvents, alerts, announcements } from '../../src/db/schema.js';
import { EMPTY_PROFILE } from '../../src/services/profiles.js';
import { createUser } from '../../src/services/users.js';
import {
  as,
  createTestApp,
  login,
  MINUTE,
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
async function member(role: Role = 'NORMAL_USER') {
  const username = `a${++n}x${role[0]}`;
  const user = await createUser(t.ctx, {
    username,
    password: TEST_PASSWORD,
    role,
    profile: { ...EMPTY_PROFILE, familyName: '林', givenName: `${n}` },
  });
  const signin = await login(t.app, username, TEST_PASSWORD, { remember: true });
  return { ...signin, id: user.id, username, name: personName('林', `${n}`) };
}

/** A leader and two students who joined before anything below is published. */
async function aClass() {
  const people = {
    leader: await member('COURSE_LEADER'),
    otherLeader: await member('COURSE_LEADER'),
    student: await member(),
    classmate: await member(),
  };
  t.clock.advance(MINUTE);
  return people;
}

type Who = Pick<Signin, 'cookie' | 'csrf'>;
const post = (who: Who, payload: Record<string, unknown>) =>
  t.app.inject({ method: 'POST', url: '/api/announcements', headers: as(who), payload });
const save = (who: Who, id: string, payload: Record<string, unknown>) =>
  t.app.inject({ method: 'PUT', url: `/api/announcements/${id}`, headers: as(who), payload });
const open = (who: Who, id: string) =>
  t.app.inject({ method: 'GET', url: `/api/announcements/${id}`, headers: as(who) });
const remove = (who: Who, id: string) =>
  t.app.inject({ method: 'DELETE', url: `/api/announcements/${id}`, headers: as(who) });
const list = async (who: Who, month = '2026-10') =>
  AnnouncementList.parse(
    (
      await t.app.inject({
        method: 'GET',
        url: `/api/announcements?month=${month}`,
        headers: as(who),
      })
    ).json(),
  );
const unread = async (who: Who) =>
  (await t.app.inject({ method: 'GET', url: '/api/announcements/unread', headers: as(who) })).json()
    .count as number;
const reply = (who: Who, id: string, body: string) =>
  t.app.inject({
    method: 'POST',
    url: `/api/announcements/${id}/replies`,
    headers: as(who),
    payload: { body },
  });
const editReply = (who: Who, id: string, body: string) =>
  t.app.inject({
    method: 'PUT',
    url: `/api/announcement-replies/${id}`,
    headers: as(who),
    payload: { body },
  });
const removeReply = (who: Who, id: string) =>
  t.app.inject({ method: 'DELETE', url: `/api/announcement-replies/${id}`, headers: as(who) });

const view = (res: { json: () => unknown }) => AnnouncementView.parse(res.json());
const code = (res: { json: () => unknown }) => ErrorBody.parse(res.json()).code;
const published = (title = '公告', body = '<p>週六共修</p>', pinned = false) => ({
  title,
  body,
  state: 'published',
  pinned,
});
const ids = (items: { id: string }[]) => items.map((a) => a.id);

describe('the month list (D45)', () => {
  it('puts an announcement in the month of each reader’s own day, in their zone', async () => {
    const c = await aClass();
    const a = view(await post(c.leader, published('月底')));
    // Published at 21:00 UTC on 31 October: 05:00 on 1 November in Shanghai, 17:00 on 31 October in New York.
    await t.ctx.db
      .update(announcements)
      .set({ publishedAt: new Date('2026-10-31T21:00:00Z') })
      .where(eq(announcements.id, a.id));
    const listFrom = async (who: Who, month: string, timeZone: string) =>
      ids(
        AnnouncementList.parse(
          (
            await t.app.inject({
              method: 'GET',
              url: `/api/announcements?month=${month}`,
              headers: as(who, timeZone),
            })
          ).json(),
        ).announcements,
      );
    expect(await listFrom(c.student, '2026-11', 'Asia/Shanghai')).toContain(a.id);
    expect(await listFrom(c.student, '2026-10', 'Asia/Shanghai')).not.toContain(a.id);
    expect(await listFrom(c.classmate, '2026-10', 'America/New_York')).toContain(a.id);
    expect(await listFrom(c.classmate, '2026-11', 'America/New_York')).not.toContain(a.id);
    // Its late publish time would make it unread for anyone who joins later in this file.
    expect((await remove(c.leader, a.id)).statusCode).toBe(200);
  });
});

describe('drafts and publishing', () => {
  it('a draft is only its author’s: other leaders and students neither list nor open it', async () => {
    const c = await aClass();
    const draft = view(await post(c.leader, { ...published(), state: 'draft' }));
    expect(draft).toMatchObject({ state: 'draft', mine: true, publishedAt: null, unread: false });

    expect(ids((await list(c.leader)).drafts)).toContain(draft.id);
    for (const other of [c.otherLeader, c.student]) {
      const l = await list(other);
      expect([...l.pinned, ...l.announcements, ...l.drafts].map((a) => a.id)).not.toContain(
        draft.id,
      );
      expect((await open(other, draft.id)).statusCode).toBe(404);
    }
    expect((await reply(c.student, draft.id, 'hi')).statusCode).toBe(404);
  });

  it('publishing shows it to the class, in the month of its publish time, with the leader’s name', async () => {
    const c = await aClass();
    const draft = view(await post(c.leader, { ...published('通知'), state: 'draft' }));
    const res = await save(c.leader, draft.id, published('通知'));
    expect(res.statusCode).toBe(200);
    expect(view(res).publishedAt).toBe(t.clock.now().toISOString());

    const seen = (await list(c.student)).announcements.find((a) => a.id === draft.id);
    expect(seen).toMatchObject({ authorName: c.leader.name, mine: false, unread: true });
    expect(seen).not.toHaveProperty('seenBy');
    expect(ids((await list(c.student, '2026-11')).announcements)).not.toContain(draft.id);
    expect(view(await open(c.student, draft.id)).body).toBe('<p>週六共修</p>');
  });

  it('publishing needs a title; a draft may have none', async () => {
    const c = await aClass();
    expect((await post(c.leader, { ...published(''), state: 'draft' })).statusCode).toBe(201);
    const res = await post(c.leader, published('  '));
    expect(res.statusCode).toBe(400);
  });

  it('a published announcement cannot go back to a draft', async () => {
    const c = await aClass();
    const a = view(await post(c.leader, published()));
    const res = await save(c.leader, a.id, { ...published(), state: 'draft' });
    expect(res.statusCode).toBe(409);
    expect(code(res)).toBe('invalid_transition');
  });

  it('only its author edits it; an edit of what readers saw is marked, pinning and same-text saves are not', async () => {
    const c = await aClass();
    const a = view(await post(c.leader, published('原題')));
    expect((await save(c.otherLeader, a.id, published('改'))).statusCode).toBe(403);

    expect(view(await save(c.leader, a.id, published('原題'))).editedAt).toBeNull();
    expect(
      view(await save(c.leader, a.id, published('原題', undefined, true))).editedAt,
    ).toBeNull();
    t.clock.advance(MINUTE);
    const edited = view(await save(c.leader, a.id, published('新題', undefined, true)));
    expect(edited).toMatchObject({ title: '新題', editedAt: t.clock.now().toISOString() });
    expect(edited.publishedAt).toBe(a.publishedAt);
  });

  it('pinned announcements come back every month, apart from the month list', async () => {
    const c = await aClass();
    const a = view(await post(c.leader, published('置頂', undefined, true)));
    for (const month of ['2026-10', '2027-03']) {
      const l = await list(c.student, month);
      expect(ids(l.pinned)).toContain(a.id);
      expect(ids(l.announcements)).not.toContain(a.id);
    }
  });

  it('any leader deletes any announcement, with its replies; a student cannot', async () => {
    const c = await aClass();
    const a = view(await post(c.leader, published()));
    await reply(c.student, a.id, '收到');
    expect((await remove(c.student, a.id)).statusCode).toBe(403);
    expect((await remove(c.otherLeader, a.id)).statusCode).toBe(200);
    expect((await open(c.student, a.id)).statusCode).toBe(404);
  });

  it('bodies are sanitised and stored encrypted, never as plaintext', async () => {
    const c = await aClass();
    const a = view(
      await post(c.leader, published('t', '<p>秘密內容<script>alert(1)</script></p>')),
    );
    expect(a.body).toBe('<p>秘密內容</p>');
    const [row] = await t.ctx.db.select().from(announcements).where(eq(announcements.id, a.id));
    expect(row!.bodyCt.toString('utf8')).not.toContain('秘密內容');
  });
});

describe('replies', () => {
  it('everyone in the class sees every reply; replies from others since my last visit are new', async () => {
    const c = await aClass();
    const a = view(await post(c.leader, published()));
    await open(c.classmate, a.id);
    t.clock.advance(MINUTE);
    const mine = Reply.parse((await reply(c.student, a.id, '  收到，謝謝  ')).json());
    expect(mine).toMatchObject({ body: '收到，謝謝', authorName: c.student.name, mine: true });

    const forClassmate = view(await open(c.classmate, a.id));
    expect(forClassmate.replies).toEqual([{ ...mine, mine: false, isNew: true }]);
    expect(view(await open(c.classmate, a.id)).replies[0]!.isNew).toBe(false);
    expect((await list(c.classmate)).announcements.find((x) => x.id === a.id)?.replyCount).toBe(1);
    // My own reply is never new to me.
    expect(view(await open(c.student, a.id)).replies[0]!.isNew).toBe(false);
  });

  it('its author edits or deletes a reply; others cannot, except that a leader may delete it', async () => {
    const c = await aClass();
    const a = view(await post(c.leader, published()));
    const r = Reply.parse((await reply(c.student, a.id, '第一版')).json());

    expect((await editReply(c.classmate, r.id, '改')).statusCode).toBe(403);
    expect((await editReply(c.leader, r.id, '改')).statusCode).toBe(403);
    expect((await removeReply(c.classmate, r.id)).statusCode).toBe(403);
    t.clock.advance(MINUTE);
    const edited = Reply.parse((await editReply(c.student, r.id, '第二版')).json());
    expect(edited).toMatchObject({ body: '第二版', editedAt: t.clock.now().toISOString() });

    expect((await removeReply(c.otherLeader, r.id)).statusCode).toBe(200);
    expect(view(await open(c.student, a.id)).replies).toEqual([]);
    const own = Reply.parse((await reply(c.student, a.id, '再來')).json());
    expect((await removeReply(c.student, own.id)).statusCode).toBe(200);
  });

  it(`takes plain text up to ${ANNOUNCEMENT_LIMITS.replyChars} characters (whitespace not counted)`, async () => {
    const c = await aClass();
    const a = view(await post(c.leader, published()));
    const longest = '念'.repeat(ANNOUNCEMENT_LIMITS.replyChars);
    expect((await reply(c.student, a.id, `${longest}\n\n`)).statusCode).toBe(201);
    expect((await reply(c.student, a.id, `${longest}念`)).statusCode).toBe(400);
    expect((await reply(c.student, a.id, '   ')).statusCode).toBe(400);
  });
});

describe('unread and seen', () => {
  it('counts unopened announcements and replies from others since my last visit, not my own', async () => {
    const c = await aClass();
    const before = await unread(c.student);
    const a = view(await post(c.leader, published()));
    expect(await unread(c.student)).toBe(before + 1);
    // The author has read what they published.
    expect(view(await open(c.leader, a.id)).unread).toBe(false);

    await open(c.student, a.id);
    expect(await unread(c.student)).toBe(before);
    t.clock.advance(MINUTE);
    await reply(c.student, a.id, '我的回覆');
    expect(await unread(c.student)).toBe(before);
    t.clock.advance(MINUTE);
    await reply(c.classmate, a.id, '同學的回覆');
    expect(await unread(c.student)).toBe(before + 1);
    expect((await list(c.student)).announcements.find((x) => x.id === a.id)?.unread).toBe(true);
  });

  it('an announcement published before my account existed is not unread, but later replies are', async () => {
    const c = await aClass();
    const old = view(await post(c.leader, published('舊公告')));
    t.clock.advance(MINUTE);
    const newcomer = await member();
    expect(await unread(newcomer)).toBe(0);
    t.clock.advance(MINUTE);
    await reply(c.student, old.id, '新回覆');
    expect(await unread(newcomer)).toBe(1);
  });

  it('leaders see how many of the class opened it (not who); the author doesn’t count', async () => {
    const c = await aClass();
    const a = view(await post(c.leader, published()));
    await open(c.student, a.id);
    await open(c.classmate, a.id);
    // Counted before this read is recorded.
    const forLeader = view(await open(c.otherLeader, a.id));
    expect(forLeader.seenBy?.read).toBe(2);
    // Every diary member but the author, wherever they joined from.
    const members = await t.testDb.database.pool.query(
      `SELECT count(*)::int AS n FROM users WHERE role IN ('NORMAL_USER', 'TA', 'COURSE_LEADER')`,
    );
    expect(forLeader.seenBy?.of).toBe(members.rows[0].n - 1);
    expect(view(await open(c.student, a.id))).not.toHaveProperty('seenBy');
  });
});

describe('limits (spec §5.5)', () => {
  const flags = (userId: string) => t.ctx.db.select().from(alerts).where(eq(alerts.userId, userId));
  const events = (userId: string, kind: 'limit_reached' | 'elevated_activity') =>
    t.ctx.db
      .select()
      .from(activityEvents)
      .where(and(eq(activityEvents.userId, userId), eq(activityEvents.kind, kind)));

  it(`a leader publishes ${DAILY_LIMITS.announce} a day, flagged at ${DAILY_WARNINGS.announce}; drafts don't count`, async () => {
    const leader = await member('COURSE_LEADER');
    await post(leader, { ...published(), state: 'draft' });
    for (let i = 1; i <= DAILY_LIMITS.announce; i++) {
      expect((await post(leader, published(`第${i}則`))).statusCode).toBe(201);
    }
    const refused = await post(leader, published('one too many'));
    expect(refused.statusCode).toBe(409);
    expect(ErrorBody.parse(refused.json()).details).toMatchObject({ limit: 'announce' });
    expect((await events(leader.id, 'elevated_activity')).map((e) => e.detail)).toEqual([
      { usage: 'announce', count: DAILY_WARNINGS.announce },
    ]);
    expect((await events(leader.id, 'limit_reached')).map((e) => e.detail)).toEqual([
      { limit: 'announce' },
    ]);
    expect((await flags(leader.id)).map((a) => a.rule).sort()).toEqual([
      'elevated_activity',
      'limit_reached',
    ]);
    const publishEvents = await t.ctx.db
      .select()
      .from(activityEvents)
      .where(
        and(
          eq(activityEvents.userId, leader.id),
          eq(activityEvents.kind, 'announcement_published'),
        ),
      );
    expect(publishEvents).toHaveLength(DAILY_LIMITS.announce);
  });

  it(`a member writes ${DAILY_LIMITS.reply} replies a day`, async () => {
    const c = await aClass();
    const a = view(await post(c.leader, published()));
    for (let i = 1; i <= DAILY_LIMITS.reply; i++) {
      expect((await reply(c.student, a.id, `${i}`)).statusCode).toBe(201);
    }
    const refused = await reply(c.student, a.id, 'more');
    expect(refused.statusCode).toBe(409);
    expect(ErrorBody.parse(refused.json()).details).toMatchObject({ limit: 'reply' });
  });
});

describe('who else', () => {
  it('a TA posts, pins and moderates like a leader (D41), and the class reads it', async () => {
    const c = await aClass();
    const ta = await member('TA');
    const a = view(await post(ta, published('助教的公告', '<p>週六見</p>', true)));
    expect(ids((await list(c.student)).pinned)).toContain(a.id);

    const theirs = (await reply(c.student, a.id, '收到')).json() as { id: string };
    // Another class admin's announcement and a student's reply are the TA's to delete, not to edit.
    const leaders = view(await post(c.leader, published()));
    expect((await save(ta, leaders.id, published('改'))).statusCode).toBe(403);
    expect((await editReply(ta, theirs.id, '改')).statusCode).toBe(403);
    expect((await removeReply(ta, theirs.id)).statusCode).toBe(200);
    expect((await remove(ta, leaders.id)).statusCode).toBe(200);
  });

  it('a SYS_ADMIN reaches none of it', async () => {
    const c = await aClass();
    const a = view(await post(c.leader, published()));
    const admin = await signedInAdmin(t);
    for (const who of [admin]) {
      for (const res of [
        await t.app.inject({
          method: 'GET',
          url: '/api/announcements?month=2026-10',
          headers: as(who),
        }),
        await t.app.inject({ method: 'GET', url: '/api/announcements/unread', headers: as(who) }),
        await open(who, a.id),
        await post(who, published()),
        await reply(who, a.id, 'x'),
      ]) {
        expect(res.statusCode).toBe(403);
      }
    }
  });

  it('a SYS_ADMIN lists announcement metadata (never bodies or replies) and deletes one', async () => {
    const c = await aClass();
    const a = view(await post(c.leader, published('管理員看得到標題', '<p>但看不到這段</p>')));
    await reply(c.student, a.id, '也看不到回覆');
    const admin = await signedInAdmin(t);
    const res = await t.app.inject({
      method: 'GET',
      url: '/api/admin/announcements?size=100',
      headers: as(admin),
    });
    expect(res.body).not.toContain('但看不到這段');
    expect(res.body).not.toContain('也看不到回覆');
    const row = res.json().announcements.find((x: { id: string }) => x.id === a.id);
    expect(row).toMatchObject({
      title: '管理員看得到標題',
      authorUsername: c.leader.username,
      state: 'published',
      replyCount: 1,
    });

    expect(
      (
        await t.app.inject({
          method: 'GET',
          url: '/api/admin/announcements',
          headers: as(c.leader),
        })
      ).statusCode,
    ).toBe(403);
    const del = await t.app.inject({
      method: 'DELETE',
      url: `/api/admin/announcements/${a.id}`,
      headers: as(admin),
    });
    expect(del.statusCode).toBe(200);
    expect((await open(c.student, a.id)).statusCode).toBe(404);
  });

  it('deleting a leader keeps what they wrote under their name, marked Former (D47)', async () => {
    const c = await aClass();
    const kept = view(await post(c.leader, published()));
    const draft = view(await post(c.leader, { ...published(), state: 'draft' }));
    await reply(c.student, kept.id, '謝謝');
    const admin = await signedInAdmin(t);
    const res = await t.app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${c.leader.id}`,
      headers: as(admin),
    });
    expect(res.statusCode).toBe(200);
    expect(view(await open(c.student, kept.id))).toMatchObject({
      authorName: c.leader.name,
      authorFormer: true,
      authorTa: false,
    });
    // A draft nobody saw stays unseen; nothing is removed.
    const left = await t.ctx.db.select().from(announcements).where(eq(announcements.id, draft.id));
    expect(left).toHaveLength(1);
  });

  it('a deleted student’s replies stay, marked Former (D47)', async () => {
    const c = await aClass();
    const a = view(await post(c.leader, published()));
    await reply(c.student, a.id, '我會來');
    const admin = await signedInAdmin(t);
    await t.app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${c.student.id}`,
      headers: as(admin),
    });
    expect(view(await open(c.classmate, a.id)).replies).toMatchObject([
      { body: '我會來', authorName: c.student.name, authorFormer: true },
    ]);
  });
});
