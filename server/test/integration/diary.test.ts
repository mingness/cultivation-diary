/** The owner's diary (spec §5, §5.5, docs/ARCHITECTURE.md §8.3) against a real database. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import {
  addDays,
  DAILY_LIMITS,
  DAILY_WARNINGS,
  ENTRY_LIMITS,
  ErrorBody,
  MeResponse,
  MyDocumentList,
  OwnDocument,
  OwnerEntryView,
  TodayEntries,
} from '@diary/shared';
import { activityEvents, alerts, comments, documents } from '../../src/db/schema.js';
import { EMPTY_PROFILE } from '../../src/services/profiles.js';
import { createUser } from '../../src/services/users.js';
import {
  as,
  createTestApp,
  DAY,
  HOUR,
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

let n = 0;
async function writer(role: 'NORMAL_USER' | 'TA' | 'COURSE_LEADER' = 'NORMAL_USER') {
  const username = `w${++n}x${Date.now() % 10000}`;
  const user = await createUser(t.ctx, {
    username,
    password: TEST_PASSWORD,
    role,
    profile: EMPTY_PROFILE,
  });
  // Remembered device, because some tests move the clock forward by days.
  const signin = await login(t.app, username, TEST_PASSWORD, { remember: true });
  return { ...signin, id: user.id, username };
}

type Who = Pick<Signin, 'cookie' | 'csrf'>;
const create = (who: Who, body: Record<string, unknown> = {}) =>
  t.app.inject({ method: 'POST', url: '/api/documents', headers: as(who), payload: body });
const draft = (who: Who, id: string, title: string, body: string) =>
  t.app.inject({
    method: 'PUT',
    url: `/api/documents/${id}/draft`,
    headers: as(who),
    payload: { title, body },
  });
const submit = (who: Who, id: string, title: string, body: string) =>
  t.app.inject({
    method: 'POST',
    url: `/api/documents/${id}/submit`,
    headers: as(who),
    payload: { title, body },
  });
const read = (who: Who, id: string) =>
  t.app.inject({ method: 'GET', url: `/api/documents/${id}`, headers: as(who) });
const code = (res: { json: () => unknown }) => ErrorBody.parse(res.json());
const share = (who: Who, id: string, action: 'share' | 'unshare' = 'share') =>
  t.app.inject({
    method: 'POST',
    url: `/api/documents/${id}/access`,
    headers: as(who),
    payload: action === 'share' ? { action, scope: 'course' } : { action },
  });
const withdraw = (who: Who, id: string) =>
  t.app.inject({ method: 'POST', url: `/api/documents/${id}/withdraw`, headers: as(who) });
const today = async (who: Who, headers: Record<string, string> = as(who)) =>
  TodayEntries.parse(
    (await t.app.inject({ method: 'GET', url: '/api/documents/today', headers })).json(),
  );
const openTodayInClass = async (who: Who) =>
  (
    await t.app.inject({ method: 'POST', url: '/api/documents/today/class', headers: as(who) })
  ).json().id as string | null;
const doc = (res: { json: () => unknown }) => OwnDocument.parse(res.json());
const png = (bytes: number) =>
  `<img src="data:image/png;base64,${Buffer.alloc(bytes, 1).toString('base64')}">`;

describe('lifecycle (spec §5.1, §5.2)', () => {
  it('create → 暫存 → 提交 → draft again → 更新, with what leaders would see at each step', async () => {
    const w = await writer();
    const created = doc(await create(w, { title: '晨起', body: '<p>初稿</p>' }));
    expect(created).toMatchObject({ state: 'draft', access: 'private', submitted: null });
    expect(created.draft).toMatchObject({ title: '晨起', body: '<p>初稿</p>' });

    const drafted = doc(await draft(w, created.id, '晨起靜坐', '<p>第二稿</p>'));
    expect(drafted.draft?.body).toBe('<p>第二稿</p>');

    const submitted = doc(await submit(w, created.id, '晨起靜坐', '<p>定稿</p>'));
    expect(submitted).toMatchObject({ state: 'submitted', draft: null });
    expect(submitted.submitted).toMatchObject({ title: '晨起靜坐', body: '<p>定稿</p>' });

    const pending = doc(await draft(w, created.id, '新標題', '<p>修改中</p>'));
    expect(pending.state).toBe('submitted_with_draft');
    // Leaders keep seeing the submitted version, title included, until 更新.
    expect(pending.submitted).toMatchObject({ title: '晨起靜坐', body: '<p>定稿</p>' });

    const updated = doc(await submit(w, created.id, '新標題', '<p>修改後</p>'));
    expect(updated).toMatchObject({ state: 'submitted', draft: null });
    expect(updated.submitted?.title).toBe('新標題');
  });

  it('a draft identical to the submitted version leaves nothing pending', async () => {
    const w = await writer();
    const { id } = doc(await create(w, { title: 't', body: '<p>x</p>' }));
    await submit(w, id, 't', '<p>x</p>');
    expect(doc(await draft(w, id, 't', '<p>x</p>')).state).toBe('submitted');
  });

  it('dates the entry by its creation day, ignores any date sent, and never changes it', async () => {
    const w = await writer();
    // The test clock starts at 02:00 UTC = 10:00 in Shanghai, the test devices' zone, on 2026-10-14.
    const res = await create(w, { title: 'x', body: '', diaryDate: '2020-01-01' });
    const created = doc(res);
    expect(created.diaryDate).toBe('2026-10-14');
    t.clock.advance(3 * DAY);
    expect(doc(await submit(w, created.id, 'x', '<p>later</p>')).diaryDate).toBe('2026-10-14');
  });

  it('dates entries in the writer’s own day, in the zone their device last sent (D45)', async () => {
    const w = await writer();
    const { cookie, csrf } = w;
    // The test clock reads a little after 02:00 UTC: 16:00 that day in Kiritimati (UTC+14), 22:00 the evening
    // before in New York, and before 04:00 in UTC, so the day before there too.
    const kiritimati = t.clock.now().toISOString().slice(0, 10);
    const newYork = addDays(kiritimati, -1);
    expect((await today(w, as(w, 'Pacific/Kiritimati'))).date).toBe(kiritimati);
    // A request without a zone, or with one that doesn't exist, keeps the zone last sent (UTC would differ).
    expect((await today(w, { cookie, 'x-csrf-token': csrf })).date).toBe(kiritimati);
    expect((await today(w, as(w, 'Mars/Olympus_Mons'))).date).toBe(kiritimati);
    expect((await today(w, as(w, 'America/New_York'))).date).toBe(newYork);
    const created = await t.app.inject({
      method: 'POST',
      url: '/api/documents',
      headers: as(w, 'America/New_York'),
      payload: { title: 'z' },
    });
    expect(doc(created).diaryDate).toBe(newYork);
  });

  it('sanitises on the way in: what is stored and shown is safe', async () => {
    const w = await writer();
    const { id } = doc(await create(w, { title: 'x' }));
    const res = doc(await submit(w, id, 'x', '<p onclick="x()">ok</p><script>steal()</script>'));
    expect(res.submitted?.body).toBe('<p>ok</p>');
  });
});

describe('practices (D59)', () => {
  const put = (who: Who, id: string, action: 'draft' | 'submit', payload: object) =>
    t.app.inject({
      method: action === 'draft' ? 'PUT' : 'POST',
      url: `/api/documents/${id}/${action}`,
      headers: as(who),
      payload: { title: 'p', body: '<p>x</p>', ...payload },
    });

  it('wait in the draft until published, like the title, and tapping order is no change', async () => {
    const w = await writer();
    const leader = await writer('COURSE_LEADER');
    const seenByLeader = async () => (await read(leader, id)).json().practices as string[];
    const { id } = doc(await create(w, { title: 'p', body: '<p>x</p>' }));
    const sent = doc(
      await put(w, id, 'submit', { practices: ['bodhi_mind', 'worship_buddhas', 'bodhi_mind'] }),
    );
    expect(sent.submitted?.practices).toEqual(['worship_buddhas', 'bodhi_mind']);
    const reordered = await put(w, id, 'draft', { practices: ['bodhi_mind', 'worship_buddhas'] });
    expect(doc(reordered).state).toBe('submitted');

    const pending = doc(await put(w, id, 'draft', { practices: ['transfer_merit'] }));
    expect(pending.state).toBe('submitted_with_draft');
    expect(pending.draft?.practices).toEqual(['transfer_merit']);
    expect(await seenByLeader()).toEqual(['worship_buddhas', 'bodhi_mind']);

    // Publishing them alone is a change, but history keeps text only.
    await put(w, id, 'submit', { practices: ['transfer_merit'] });
    expect(await seenByLeader()).toEqual(['transfer_merit']);
    const versions = await t.app.inject({
      method: 'GET',
      url: `/api/documents/${id}/versions`,
      headers: as(w),
    });
    expect(versions.json().versions).toEqual([]);

    // Removing them all is a choice too, unlike leaving them out.
    expect(doc(await put(w, id, 'submit', { practices: [] })).submitted?.practices).toEqual([]);
  });

  it('survive an app from before them, which sends none, and taking the entry back', async () => {
    const w = await writer();
    const { id } = doc(await create(w, { title: 'p', practices: ['make_offerings'] }));
    expect(doc(await submit(w, id, 'p', '<p>old</p>')).submitted?.practices).toEqual([
      'make_offerings',
    ]);
    await put(w, id, 'draft', { practices: ['follow_buddhas'] });
    expect(doc(await draft(w, id, 'p', '<p>older</p>')).draft?.practices).toEqual([
      'follow_buddhas',
    ]);
    expect(doc(await withdraw(w, id)).draft?.practices).toEqual(['follow_buddhas']);
  });

  it('are for Diary entries only: a Class entry keeps none', async () => {
    const w = await writer();
    const { id } = doc(await create(w, { title: 'c', origin: 'class', practices: ['bodhi_mind'] }));
    const posted = doc(await put(w, id, 'submit', { practices: ['bodhi_mind'] }));
    expect(posted.submitted?.practices).toEqual([]);
  });
});

describe('history versions (spec §5.2)', () => {
  it('keeps the newest 3 earlier versions, newest first', async () => {
    const w = await writer();
    const { id } = doc(await create(w, { title: 'v' }));
    for (const v of ['1', '2', '3', '4', '5']) await submit(w, id, 'v', `<p>v${v}</p>`);
    const res = await t.app.inject({
      method: 'GET',
      url: `/api/documents/${id}/versions`,
      headers: as(w),
    });
    expect(
      res.json().versions.map((v: { versionNo: number; body: string }) => [v.versionNo, v.body]),
    ).toEqual([
      [4, '<p>v4</p>'],
      [3, '<p>v3</p>'],
      [2, '<p>v2</p>'],
    ]);
  });

  it('submitting exactly what is already submitted adds no version and counts nothing', async () => {
    const w = await writer();
    const { id } = doc(await create(w, { title: 'd' }));
    await submit(w, id, 'd', '<p>same</p>');
    await submit(w, id, 'd', '<p>same</p>');
    const versions = await t.app.inject({
      method: 'GET',
      url: `/api/documents/${id}/versions`,
      headers: as(w),
    });
    expect(versions.json().versions).toEqual([]);
    const events = await t.ctx.db
      .select()
      .from(activityEvents)
      .where(eq(activityEvents.userId, w.id));
    expect(events.filter((e) => e.kind === 'entry_updated')).toHaveLength(0);
  });
});

describe('privacy', () => {
  it('stores content, drafts and versions encrypted; equal texts give different ciphertexts', async () => {
    const w = await writer();
    const secret = '念佛時的秘密心事 SECRET-77';
    const a = doc(await create(w, { title: 'a', body: `<p>${secret}</p>` }));
    await submit(w, a.id, 'a', `<p>${secret}</p>`);
    await submit(w, a.id, 'a', `<p>${secret} v2</p>`);
    await draft(w, a.id, 'a', `<p>${secret} draft</p>`);
    const b = doc(await create(w, { title: 'b', body: `<p>${secret}</p>`, origin: 'class' }));
    const { rows } = await t.testDb.database.pool.query(
      `SELECT string_agg(row_to_json(d)::text, '') AS docs,
              (SELECT string_agg(row_to_json(v)::text, '') FROM document_versions v) AS versions
         FROM documents d`,
    );
    expect(rows[0].docs).not.toContain('SECRET-77');
    expect(rows[0].versions).not.toContain('SECRET-77');
    const [rowA, rowB] = await Promise.all(
      [a.id, b.id].map(
        async (id) => (await t.ctx.db.select().from(documents).where(eq(documents.id, id)))[0]!,
      ),
    );
    expect(rowA!.dekWrapped.equals(rowB!.dekWrapped)).toBe(false);
  });

  it("only the owner writes an entry; another user can't even see a private one", async () => {
    const owner = await writer();
    const { id } = doc(await create(owner, { title: 'mine' }));
    await submit(owner, id, 'mine', '<p>x</p>');
    const other = await writer();
    expect((await read(other, id)).statusCode).toBe(404);
    for (const who of [other, await writer('COURSE_LEADER')]) {
      expect((await draft(who, id, 'hijack', '<p>x</p>')).statusCode).toBe(404);
      expect((await submit(who, id, 'hijack', '<p>x</p>')).statusCode).toBe(404);
    }
    expect(doc(await read(owner, id)).submitted?.title).toBe('mine');
  });

  it('a SYS_ADMIN keeps a diary like anyone (D50)', async () => {
    const admin = await signedInAdmin(t);
    const { id } = doc(await create(admin, { title: 'x' }));
    expect((await submit(admin, id, 'x', '<p>x</p>')).statusCode).toBe(200);
    expect((await read(await writer('COURSE_LEADER'), id)).statusCode).toBe(404);
  });
});

describe('per-entry limits (spec §5.5)', () => {
  it(`refuses 提交 over ${ENTRY_LIMITS.chars} characters, but the draft still saves`, async () => {
    const w = await writer();
    const { id } = doc(await create(w, { title: 'long' }));
    const tooLong = `<p>${'念'.repeat(ENTRY_LIMITS.chars + 1)}</p>`;
    expect(doc(await draft(w, id, 'long', tooLong)).draft?.body).toBe(tooLong);
    const res = await submit(w, id, 'long', tooLong);
    expect(res.statusCode).toBe(409);
    expect(code(res)).toMatchObject({ code: 'limit_reached', details: { limit: 'chars' } });
    // Exactly at the limit is fine; whitespace doesn't count.
    const atLimit = `<p>${'念 '.repeat(ENTRY_LIMITS.chars)}</p>`;
    expect((await submit(w, id, 'long', atLimit)).statusCode).toBe(200);
  });

  it(`refuses more than ${ENTRY_LIMITS.images} photos, in drafts too`, async () => {
    const w = await writer();
    const { id } = doc(await create(w, { title: 'p' }));
    expect((await draft(w, id, 'p', png(10) + png(10))).statusCode).toBe(200);
    const res = await draft(w, id, 'p', png(10) + png(10) + png(10));
    expect(code(res)).toMatchObject({ code: 'limit_reached', details: { limit: 'images' } });
  });

  it('refuses a photo over 1 MB (the editor shrinks them far below that)', async () => {
    const w = await writer();
    const { id } = doc(await create(w, { title: 'big' }));
    const res = await draft(w, id, 'big', png(ENTRY_LIMITS.imageBytes + 1));
    expect(res.statusCode).toBe(413);
    expect(code(res).code).toBe('too_large');
  });
});

describe('daily limits (spec §5.5)', () => {
  it(`allows ${DAILY_LIMITS.submit} first submissions a day, take-backs included; warns at ${DAILY_WARNINGS.submit} and says when it resets`, async () => {
    const w = await writer();
    const { id } = doc(await create(w, { title: 's' }));
    // Sending, taking back and sending again: each send is a first submission (D37), the cycle the cap stops.
    for (let i = 1; i <= DAILY_LIMITS.submit; i++) {
      expect((await submit(w, id, 's', `<p>${i}</p>`)).statusCode, `send ${i}`).toBe(200);
      expect((await withdraw(w, id)).statusCode).toBe(200);
    }
    const refused = await submit(w, id, 's', '<p>once more</p>');
    expect(code(refused)).toMatchObject({ code: 'limit_reached', details: { limit: 'submit' } });
    // The writer's next day starts at 04:00 in Shanghai (D45), 20:00 UTC.
    expect(new Date(String(code(refused).details?.resetsAt)).getUTCHours()).toBe(20);
    const warnings = await t.ctx.db
      .select()
      .from(activityEvents)
      .where(and(eq(activityEvents.userId, w.id), eq(activityEvents.kind, 'elevated_activity')));
    expect(warnings.map((e) => e.detail)).toEqual([
      { usage: 'submit', count: DAILY_WARNINGS.submit },
    ]);
    t.clock.advance(DAY);
    expect((await submit(w, id, 's', '<p>tomorrow</p>')).statusCode).toBe(200);
  });

  it(`allows ${DAILY_LIMITS.update} updates a day; a refused one keeps the submitted text and flags the account`, async () => {
    const w = await writer();
    const { id } = doc(await create(w, { title: 'u' }));
    await submit(w, id, 'u', '<p>0</p>');
    for (let i = 1; i <= DAILY_LIMITS.update; i++) {
      expect((await submit(w, id, 'u', `<p>${i}</p>`)).statusCode, `update ${i}`).toBe(200);
    }
    const refused = await submit(w, id, 'u', '<p>one more</p>');
    expect(code(refused)).toMatchObject({ code: 'limit_reached', details: { limit: 'update' } });
    expect(doc(await read(w, id)).submitted?.body).toBe(`<p>${DAILY_LIMITS.update}</p>`);
    // The warning level came first; the cap is its own flag.
    const flags = await t.ctx.db.select().from(alerts).where(eq(alerts.userId, w.id));
    expect(flags.map((a) => a.rule).sort()).toEqual(['elevated_activity', 'limit_reached']);
    const [event] = await t.ctx.db
      .select()
      .from(activityEvents)
      .where(and(eq(activityEvents.userId, w.id), eq(activityEvents.kind, 'limit_reached')));
    expect(event!.detail).toEqual({ limit: 'update' });
  });
});

describe('daily warning levels (spec §5.5)', () => {
  it('a per-entry refusal (too long, too many photos) is logged but does not flag the account', async () => {
    const w = await writer();
    const { id } = doc(await create(w, { title: 'long' }));
    await submit(w, id, 'long', `<p>${'念'.repeat(ENTRY_LIMITS.chars + 1)}</p>`);
    await draft(w, id, 'long', png(10).repeat(ENTRY_LIMITS.images + 1));
    expect(await t.ctx.db.select().from(alerts).where(eq(alerts.userId, w.id))).toEqual([]);
    const refusals = await t.ctx.db
      .select()
      .from(activityEvents)
      .where(and(eq(activityEvents.userId, w.id), eq(activityEvents.kind, 'limit_reached')));
    expect(refusals.map((e) => e.detail)).toEqual([{ limit: 'chars' }, { limit: 'images' }]);
  });
});

describe('my month list (spec §6.1)', () => {
  it('lists my entries for a month, newest first, with the newest title and comment counts', async () => {
    const w = await writer();
    const old = doc(await create(w, { title: 'September' }));
    await t.ctx.db
      .update(documents)
      // Listed by when it was written, whatever day it holds for the one-a-day rule (D43).
      .set({ diaryDate: '2026-10-02', createdAt: new Date('2026-09-30T02:00:00Z') })
      .where(eq(documents.id, old.id));
    const first = doc(await create(w, { title: 'first' }));
    await submit(w, first.id, 'first', '<p>a</p>');
    await draft(w, first.id, 'first, renamed', '<p>b</p>');
    t.clock.advance(HOUR);
    const second = doc(await create(w, { title: 'second', origin: 'class' }));
    // Two submitted comments, one already seen by the owner; plus a leader's unseen draft, which doesn't count.
    const now = t.clock.now();
    const leaderIds = await Promise.all(
      [1, 2, 3].map(async () => (await writer('COURSE_LEADER')).id),
    );
    await t.ctx.db.insert(comments).values(
      leaderIds.map((authorId, i) => ({
        id: crypto.randomUUID(),
        documentId: first.id,
        authorId,
        bodyCt: Buffer.from('x'),
        bodyNonce: Buffer.alloc(12),
        state: i < 2 ? ('submitted' as const) : ('draft' as const),
        submittedAt: i < 2 ? now : null,
        seenByOwnerAt: i === 0 ? now : null,
        createdAt: now,
        updatedAt: now,
      })),
    );
    const list = MyDocumentList.parse(
      (
        await t.app.inject({
          method: 'GET',
          url: '/api/documents/mine?month=2026-10',
          headers: as(w),
        })
      ).json(),
    );
    expect(
      list.documents.map((d) => [d.title, d.state, d.commentCount, d.hasUnseenComment]),
    ).toEqual(
      expect.arrayContaining([
        ['first, renamed', 'submitted_with_draft', 2, true],
        ['second', 'draft', 0, false],
      ]),
    );
    expect(list.documents.map((d) => d.id)).not.toContain(old.id);
    expect(list.documents.find((d) => d.id === second.id)).toBeDefined();
  });
});

describe('activity and storage', () => {
  it('records entry_created / submitted / updated, with no content in the events', async () => {
    const w = await writer();
    const { id } = doc(await create(w, { title: 'act', body: '<p>PRIVATE-TEXT-9</p>' }));
    await submit(w, id, 'act', '<p>PRIVATE-TEXT-9</p>');
    await submit(w, id, 'act', '<p>PRIVATE-TEXT-9 v2</p>');
    const events = await t.ctx.db
      .select()
      .from(activityEvents)
      .where(eq(activityEvents.userId, w.id));
    expect(events.map((e) => e.kind).filter((k) => k.startsWith('entry'))).toEqual([
      'entry_created',
      'entry_submitted',
      'entry_updated',
    ]);
    expect(JSON.stringify(events)).not.toContain('PRIVATE-TEXT-9');
    expect(JSON.stringify(events)).not.toContain('act');
  });

  it('counts entries, drafts and versions in storage used', async () => {
    const w = await writer();
    const before = MeResponse.parse(
      (await t.app.inject({ method: 'GET', url: '/api/me', headers: as(w) })).json(),
    ).user.storageBytes;
    const { id } = doc(await create(w, { title: 's', body: png(50_000) }));
    await submit(w, id, 's', png(50_000));
    const after = MeResponse.parse(
      (await t.app.inject({ method: 'GET', url: '/api/me', headers: as(w) })).json(),
    ).user.storageBytes;
    expect(after - before).toBeGreaterThan(50_000);
  });
});

describe('one entry a day (D43)', () => {
  it.each(['NORMAL_USER', 'TA', 'COURSE_LEADER'] as const)(
    '%s: one Diary entry and one Class entry a day; a second is refused naming the first',
    async (role) => {
      const w = await writer(role);
      const diary = doc(await create(w, { title: 'd' }));
      const again = await create(w, { title: 'd2' });
      expect(code(again)).toMatchObject({
        code: 'day_has_entry',
        details: { documentId: diary.id },
      });
      const inClass = doc(await create(w, { title: 'c', origin: 'class' }));
      expect(inClass.origin).toBe('class');
      expect(code(await create(w, { title: 'c2', origin: 'class' }))).toMatchObject({
        code: 'day_has_entry',
        details: { documentId: inClass.id },
      });
      expect(await today(w)).toMatchObject({ diary: diary.id, class: inClass.id });
      t.clock.advance(DAY);
      expect(await today(w)).toMatchObject({ diary: null, class: null });
      expect((await create(w, { title: 'tomorrow' })).statusCode).toBe(201);
    },
  );

  it('an entry that waited for a connection keeps its day, by the zone it was written in (D62)', async () => {
    const w = await writer();
    const now = t.clock.now();
    const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
    const today = doc(await create(w, { title: 'today' }));

    // 20:30 UTC the evening before: 04:30 today in Shanghai, still yesterday in Los Angeles.
    const at = ago(5.5 * 3_600_000);
    const here = await create(w, { written: { at, timeZone: 'Asia/Shanghai' } });
    expect(code(here)).toMatchObject({ details: { documentId: today.id } });
    const away = doc(await create(w, { written: { at, timeZone: 'America/Los_Angeles' } }));
    expect(away.createdAt).toBe(at);
    expect(away.diaryDate < today.diaryDate).toBe(true);

    // One a day holds for the day it was written, too.
    const second = await create(w, { written: { at, timeZone: 'America/Los_Angeles' } });
    expect(code(second)).toMatchObject({
      code: 'day_has_entry',
      details: { documentId: away.id },
    });

    // At most 30 days back and never ahead: otherwise it counts as written now.
    const zone = { timeZone: 'Asia/Shanghai' };
    const oldest = doc(await create(w, { written: { at: ago(30 * DAY), ...zone } }));
    expect(oldest.createdAt).toBe(ago(30 * DAY));
    for (const refused of [ago(30 * DAY + 1000), ago(-60_000)]) {
      expect(code(await create(w, { written: { at: refused, ...zone } }))).toMatchObject({
        details: { documentId: today.id },
      });
    }
  });

  it('homework responses never count', async () => {
    const leader = await writer('COURSE_LEADER');
    const w = await writer();
    await create(w, { title: 'd' });
    const posted = await t.app.inject({
      method: 'POST',
      url: '/api/announcements',
      headers: as(leader),
      payload: {
        title: 'hw',
        body: '<p>?</p>',
        state: 'published',
        pinned: true,
        kind: 'homework',
      },
    });
    const response = await create(w, {
      title: 'hw',
      homeworkId: posted.json().id,
      origin: 'class',
    });
    expect(response.statusCode).toBe(201);
    // A response whatever was asked, so it never takes the Class entry's place either.
    expect(doc(response).origin).toBe('homework');
    expect((await create(w, { title: 'c', origin: 'class' })).statusCode).toBe(201);
  });

  it('many simultaneous creates make exactly one entry', async () => {
    const w = await writer();
    const results = await Promise.all(
      Array.from({ length: 8 }, () => create(w, { title: 'rush' })),
    );
    expect(results.filter((r) => r.statusCode === 201)).toHaveLength(1);
    const refused = results.filter((r) => r.statusCode === 409);
    expect(refused.map((r) => code(r).code)).toEqual(Array(7).fill('day_has_entry'));
  });

  it('posting a Class entry shares it with the class; its author can only take it back', async () => {
    const w = await writer();
    const { id } = doc(await create(w, { title: 'c', origin: 'class' }));
    expect(doc(await draft(w, id, 'c', '<p>not yet</p>')).access).toBe('private');
    expect(doc(await submit(w, id, 'c', '<p>for the class</p>')).access).toBe('course');
    expect(code(await share(w, id, 'unshare')).code).toBe('invalid_transition');
    const back = doc(await withdraw(w, id));
    expect(back).toMatchObject({ state: 'draft', access: 'private' });
    expect(code(await share(w, id)).code).toBe('not_submitted');
    expect(doc(await submit(w, id, 'c', '<p>again</p>')).access).toBe('course');
  });

  it('a Diary entry shared with the class takes the class’s place for its day', async () => {
    const w = await writer();
    const diary = doc(await create(w, { title: 'd' }));
    await submit(w, diary.id, 'd', '<p>d</p>');
    expect((await share(w, diary.id)).statusCode).toBe(200);
    // Writing in Class today opens the shared entry instead; creating one there is refused, naming it.
    expect(await today(w)).toMatchObject({ diary: diary.id, class: diary.id });
    expect(await openTodayInClass(w)).toBe(diary.id);
    expect(code(await create(w, { title: 'c', origin: 'class' }))).toMatchObject({
      code: 'day_has_shared_entry',
      details: { documentId: diary.id },
    });
    // The author's own unsharing frees the place.
    expect((await share(w, diary.id, 'unshare')).statusCode).toBe(200);
    const inClass = doc(await create(w, { title: 'c', origin: 'class' }));
    await submit(w, inClass.id, 'c', '<p>c</p>');
    expect(code(await share(w, diary.id))).toMatchObject({
      code: 'day_has_shared_entry',
      details: { documentId: inClass.id },
    });
    // And the owner's view says so, for the who-can-read choice.
    const view = OwnerEntryView.parse((await read(w, diary.id)).json());
    expect(view.classesTaken).toEqual([inClass.classId]);
  });

  it('a leader’s unshare keeps the place and sends a Class entry back to its author until a change', async () => {
    const leader = await writer('COURSE_LEADER');
    const w = await writer();
    const { id } = doc(await create(w, { title: 'c', origin: 'class' }));
    await submit(w, id, 'c', '<p>c</p>');
    expect((await share(leader, id, 'unshare')).statusCode).toBe(200);
    expect(doc(await read(w, id))).toMatchObject({ access: 'private', unsharedByLeader: true });
    // Sharing the day's Diary entry instead would get round the leader.
    const diary = doc(await create(w, { title: 'd' }));
    await submit(w, diary.id, 'd', '<p>d</p>');
    expect(code(await share(w, diary.id))).toMatchObject({
      code: 'day_has_shared_entry',
      details: { documentId: id },
    });
    // Unchanged, it stays with its author; a change posts it again.
    expect(doc(await submit(w, id, 'c', '<p>c</p>')).access).toBe('private');
    expect(doc(await submit(w, id, 'c', '<p>changed</p>'))).toMatchObject({
      access: 'course',
      unsharedByLeader: false,
    });
  });

  it('Today’s entry in Class carries a draft never posted into today, never one once posted', async () => {
    const w = await writer();
    const started = doc(await create(w, { title: 'c', body: '<p>a thought</p>', origin: 'class' }));
    t.clock.advance(DAY);
    expect(await today(w)).toMatchObject({ class: null });
    expect(await openTodayInClass(w)).toBe(started.id);
    const carried = doc(await read(w, started.id));
    expect(carried.diaryDate).toBe(addDays(started.diaryDate, 1));
    expect(carried.draft?.body).toBe('<p>a thought</p>');
    expect(await today(w)).toMatchObject({ class: started.id });
    // Posted and taken back, it has been seen: the next day it keeps its date and Class starts afresh.
    await submit(w, started.id, 'c', '<p>a thought</p>');
    await withdraw(w, started.id);
    t.clock.advance(DAY);
    expect(await openTodayInClass(w)).toBeNull();
    expect(doc(await read(w, started.id)).diaryDate).toBe(carried.diaryDate);
  });
});

describe('saving on top of a version that has changed since (D60)', () => {
  const put = (who: Who, id: string, payload: Record<string, unknown>) =>
    t.app.inject({
      method: 'PUT',
      url: `/api/documents/${id}/draft`,
      headers: as(who),
      payload: { title: 'T', ...payload },
    });

  it('refuses a late save or send from another device, and lets a repeat of the same one through', async () => {
    const w = await writer();
    const made = OwnDocument.parse((await create(w, { title: 'T', body: '<p>one</p>' })).json());
    const base = made.draft!.savedAt;
    t.clock.advance(1000);
    // The laptop saves; the phone still has the first version.
    const laptop = await put(w, made.id, { body: '<p>laptop</p>', base });
    expect(laptop.statusCode).toBe(200);
    t.clock.advance(1000);
    const late = await put(w, made.id, { body: '<p>phone</p>', base });
    expect(late.statusCode).toBe(409);
    expect(code(late).code).toBe('entry_changed');
    const sent = await t.app.inject({
      method: 'POST',
      url: `/api/documents/${made.id}/submit`,
      headers: as(w),
      payload: { title: 'T', body: '<p>phone</p>', base },
    });
    expect(sent.statusCode).toBe(409);
    expect(OwnDocument.parse(laptop.json()).draft!.body).toBe('<p>laptop</p>');
    expect(OwnerEntryView.parse((await read(w, made.id)).json()).draft!.body).toBe('<p>laptop</p>');

    // The laptop's answer got lost, so it sends the same again.
    expect((await put(w, made.id, { body: '<p>laptop</p>', base })).statusCode).toBe(200);
    // An app from before this check still saves.
    expect((await put(w, made.id, { body: '<p>old app</p>' })).statusCode).toBe(200);
  });
});
