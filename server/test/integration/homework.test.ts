/**
 * Homework (D41, docs/ARCHITECTURE.md §8.16): prompts are announcements; responses are entries linked to their
 * prompt for good, one per person, which leaders and TAs read once sent. Against a real database.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addDays,
  AnnouncementList,
  AnnouncementView,
  dayOf,
  ErrorBody,
  HomeworkResponses,
  LeaderDocumentList,
  MyDocumentList,
  OpenDocumentList,
  OpenHomeworkList,
  OwnDocument,
  OwnerEntryView,
  type Role,
} from '@diary/shared';
import { EMPTY_PROFILE } from '../../src/services/profiles.js';
import { UNDATED_HOMEWORK_OPEN_MS } from '../../src/services/homework.js';
import { createUser } from '../../src/services/users.js';
import {
  as,
  createTestApp,
  DAY,
  login,
  MINUTE,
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
  const username = `hw${++n}`;
  const user = await createUser(t.ctx, {
    username,
    password: TEST_PASSWORD,
    role,
    profile: EMPTY_PROFILE,
  });
  const signin = await login(t.app, username, TEST_PASSWORD, { remember: true });
  return { ...signin, id: user.id, username };
}
type Who = Pick<Signin, 'cookie' | 'csrf'>;

const call = (who: Who, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) =>
  t.app.inject({ method, url, headers: as(who), ...(payload ? { payload } : {}) });
const code = (res: { json: () => unknown }) => ErrorBody.parse(res.json()).code;

/** The test clock starts on 2026-10-14 in Beijing. */
const homework = (dueOn: string | null = null, extra: object = {}) => ({
  title: '本週作業',
  body: '<p>寫下一個體會</p>',
  state: 'published',
  pinned: true,
  kind: 'homework',
  dueOn,
  ...extra,
});
async function prompt(author: Who, dueOn: string | null = null): Promise<string> {
  const res = await call(author, 'POST', '/api/announcements', homework(dueOn));
  expect(res.statusCode).toBe(201);
  return AnnouncementView.parse(res.json()).id;
}
const respond = (who: Who, homeworkId: string, body = '<p>我的體會</p>') =>
  call(who, 'POST', '/api/documents', { title: '本週作業', body, homeworkId });
async function sentResponse(who: Who, homeworkId: string): Promise<string> {
  const { id } = OwnDocument.parse((await respond(who, homeworkId)).json());
  await call(who, 'POST', `/api/documents/${id}/submit`, {
    title: '本週作業',
    body: '<p>我的體會</p>',
  });
  return id;
}
const openList = async (who: Who) =>
  OpenHomeworkList.parse((await call(who, 'GET', '/api/homework/open')).json()).homework;
const announcement = async (who: Who, id: string) =>
  AnnouncementView.parse((await call(who, 'GET', `/api/announcements/${id}`)).json());

describe('prompts', () => {
  it('only homework has a due date, and a published prompt stays homework', async () => {
    const leader = await person('COURSE_LEADER');
    const notice = await call(leader, 'POST', '/api/announcements', {
      ...homework('2026-10-20'),
      kind: 'notice',
    });
    expect(notice.statusCode).toBe(400);

    const id = await prompt(leader, '2026-10-20');
    const res = await call(leader, 'PUT', `/api/announcements/${id}`, {
      ...homework('2026-10-20'),
      kind: 'notice',
      dueOn: null,
    });
    expect(res.statusCode).toBe(409);
    expect(code(res)).toBe('invalid_transition');
  });

  it('leaves the pinned section once its due date has passed', async () => {
    const ta = await person('TA');
    const student = await person();
    const id = await prompt(ta, '2026-10-15');
    const list = async () =>
      AnnouncementList.parse(
        (await call(student, 'GET', '/api/announcements?month=2026-10')).json(),
      );
    expect((await list()).pinned.map((a) => a.id)).toContain(id);
    // The due date itself still counts; the day after, it's listed in its month instead.
    t.clock.advance(DAY);
    expect((await list()).pinned.map((a) => a.id)).toContain(id);
    t.clock.advance(DAY);
    const after = await list();
    expect(after.pinned.map((a) => a.id)).not.toContain(id);
    expect(after.announcements.map((a) => a.id)).toContain(id);
  });
});

describe('responding', () => {
  it('one response per person, created from a published prompt only', async () => {
    const leader = await person('COURSE_LEADER');
    const student = await person();
    const id = await prompt(leader);

    const first = await respond(student, id);
    expect(first.statusCode).toBe(201);
    expect(OwnDocument.parse(first.json()).homeworkId).toBe(id);
    const again = await respond(student, id);
    expect(again.statusCode).toBe(409);
    expect(ErrorBody.parse(again.json())).toMatchObject({
      code: 'homework_answered',
      details: { documentId: OwnDocument.parse(first.json()).id },
    });

    const notice = AnnouncementView.parse(
      (
        await call(leader, 'POST', '/api/announcements', {
          ...homework(),
          kind: 'notice',
        })
      ).json(),
    );
    const draft = AnnouncementView.parse(
      (await call(leader, 'POST', '/api/announcements', { ...homework(), state: 'draft' })).json(),
    );
    for (const other of [notice.id, draft.id]) {
      expect((await respond(student, other)).statusCode).toBe(404);
    }
  });

  it('once sent, leaders and TAs read it, classmates only if it is shared; nobody comments on it', async () => {
    const leader = await person('COURSE_LEADER');
    const ta = await person('TA');
    const student = await person();
    const classmate = await person();
    const id = await prompt(leader);
    const { id: response, diaryDate } = OwnDocument.parse((await respond(student, id)).json());

    // A draft response is the student's alone, as any draft is.
    expect((await call(ta, 'GET', `/api/documents/${response}`)).statusCode).toBe(404);
    await call(student, 'POST', `/api/documents/${response}/submit`, {
      title: '本週作業',
      body: '<p>我的體會</p>',
    });

    const read = (await call(ta, 'GET', `/api/documents/${response}`)).json();
    expect(read).toMatchObject({ view: 'leader', homework: { id, title: '本週作業' } });
    // No comments on a response (D48), from the class admins or its author: answering it is a new entry.
    const comment = { body: '<p>寫得好</p>', state: 'submitted' };
    expect(
      (await call(ta, 'PUT', `/api/documents/${response}/comments/mine`, comment)).statusCode,
    ).toBe(403);
    expect(
      (await call(student, 'POST', `/api/documents/${response}/comments`, comment)).statusCode,
    ).toBe(403);
    // A sent response is in a leader's unread list, but never in To leaders (D42).
    const list = async (who: typeof ta, query: string) =>
      LeaderDocumentList.parse(
        (await call(who, 'GET', `/api/leader/documents?${query}`)).json(),
      ).documents.map((d) => d.id);
    expect(await list(leader, 'unread=true&size=100')).toContain(response);
    expect(await list(leader, `month=${diaryDate.slice(0, 7)}&audience=leaders`)).not.toContain(
      response,
    );

    expect((await call(classmate, 'GET', `/api/documents/${response}`)).statusCode).toBe(404);
    await call(student, 'POST', `/api/documents/${response}/access`, {
      action: 'share',
      scope: 'course',
    });
    expect((await call(classmate, 'GET', `/api/documents/${response}`)).json()).toMatchObject({
      view: 'reader',
      homework: { id },
    });
  });

  it('a deleted prompt leaves the response an ordinary entry, which TAs no longer reach', async () => {
    const leader = await person('COURSE_LEADER');
    const ta = await person('TA');
    const student = await person();
    const id = await prompt(leader);
    const response = await sentResponse(student, id);
    expect((await call(ta, 'GET', `/api/documents/${response}`)).statusCode).toBe(200);

    expect((await call(leader, 'DELETE', `/api/announcements/${id}`)).statusCode).toBe(200);
    expect((await call(ta, 'GET', `/api/documents/${response}`)).statusCode).toBe(404);
    expect((await call(leader, 'GET', `/api/documents/${response}`)).json()).toMatchObject({
      homework: null,
    });
    // It is still a response, so the Diary keeps it out of Diary entries.
    const month = dayOf(t.clock.now(), 'Asia/Shanghai').slice(0, 7);
    const mine = MyDocumentList.parse(
      (await call(student, 'GET', `/api/documents/mine?month=${month}`)).json(),
    );
    expect(mine.documents.find((d) => d.id === response)?.origin).toBe('homework');
  });
});

describe('what each person sees of the responses', () => {
  it('my own response and who can read it, and the shared responses for everyone', async () => {
    const leader = await person('COURSE_LEADER');
    const [a, b, c] = [await person(), await person(), await person()];
    const id = await prompt(leader);

    expect((await announcement(a, id)).myResponse).toBeNull();
    const { id: draft } = OwnDocument.parse((await respond(a, id)).json());
    expect((await announcement(a, id)).myResponse).toMatchObject({
      documentId: draft,
      audience: 'me',
    });
    const shared = await sentResponse(b, id);
    await call(b, 'POST', `/api/documents/${shared}/access`, { action: 'share', scope: 'course' });
    await sentResponse(c, id);

    expect((await announcement(b, id)).myResponse).toMatchObject({ audience: 'class' });
    expect((await announcement(c, id)).myResponse).toMatchObject({ audience: 'admins' });
    // Nobody learns anyone else's: a classmate sees only their own, the author none.
    expect((await announcement(leader, id)).myResponse).toBeNull();
    for (const who of [a, b, c, leader])
      expect((await announcement(who, id)).sharedResponses).toBe(1);

    const listed = OpenDocumentList.parse(
      (await call(a, 'GET', `/api/documents/open?homework=${id}`)).json(),
    );
    expect(listed.documents.map((d) => d.id)).toEqual([shared]);
  });
});

describe('To do in Class (D42)', () => {
  it('holds what is still coming until sent or hidden: due today or later, or undated for two weeks', async () => {
    const leader = await person('COURSE_LEADER');
    const student = await person();
    // The day `as()` devices are in (earlier tests move the clock on).
    const today = dayOf(t.clock.now(), 'Asia/Shanghai');
    const past = await prompt(leader, addDays(today, -1));
    const dueToday = await prompt(leader, today);
    t.clock.advance(MINUTE);
    const current = await prompt(leader);
    const ids = async () => (await openList(student)).map((h) => h.id);
    const listed = await ids();
    // Newest first; past its due date it is only in the class stream (D48).
    expect(listed.indexOf(current)).toBe(0);
    expect(listed).toContain(dueToday);
    expect(listed).not.toContain(past);

    const { id: draft } = OwnDocument.parse((await respond(student, current)).json());
    expect((await openList(student)).find((h) => h.id === current)?.draftId).toBe(draft);
    await call(student, 'POST', `/api/documents/${draft}/submit`, {
      title: '本週作業',
      body: '<p>x</p>',
    });
    expect(await ids()).not.toContain(current);
    // The Diary shows a response only under All my writing, so its row says it is one.
    const mine = MyDocumentList.parse(
      (await call(student, 'GET', '/api/documents/mine?month=2026-10')).json(),
    );
    expect(mine.documents.find((d) => d.id === draft)?.origin).toBe('homework');

    expect((await call(student, 'PUT', `/api/homework/${dueToday}/unpin`)).statusCode).toBe(200);
    expect(await ids()).not.toContain(dueToday);
    // Out of To do, a prompt is still in Class and still answerable from there.
    expect((await respond(student, past)).statusCode).toBe(201);

    // An undated prompt leaves To do two weeks after it was posted.
    const undated = await prompt(leader);
    t.clock.advance(UNDATED_HOMEWORK_OPEN_MS - MINUTE);
    expect(await ids()).toContain(undated);
    t.clock.advance(2 * MINUTE);
    expect(await ids()).not.toContain(undated);
  });

  it('never holds a class admin’s own prompt; the other class admins’ prompts are theirs to do', async () => {
    const leader = await person('COURSE_LEADER');
    const ta = await person('TA');
    const id = await prompt(ta);
    expect((await openList(ta)).map((h) => h.id)).not.toContain(id);
    expect((await openList(leader)).map((h) => h.id)).toContain(id);
  });

  it('hiding needs published homework', async () => {
    const leader = await person('COURSE_LEADER');
    const student = await person();
    const notice = AnnouncementView.parse(
      (await call(leader, 'POST', '/api/announcements', { ...homework(), kind: 'notice' })).json(),
    );
    expect((await call(student, 'PUT', `/api/homework/${notice.id}/unpin`)).statusCode).toBe(404);
  });
});

describe('review (reviewed = read by a class admin)', () => {
  const responsesOf = async (who: Who, id: string) =>
    HomeworkResponses.parse((await call(who, 'GET', `/api/homework/${id}/responses`)).json())
      .responses;
  const ownView = async (who: Who, id: string) =>
    OwnerEntryView.parse((await call(who, 'GET', `/api/documents/${id}`)).json());

  it('class admins see who reviewed the version last sent; its author sees only that it was sent', async () => {
    const leader = await person('COURSE_LEADER');
    const ta = await person('TA');
    const student = await person();
    const id = await prompt(leader);
    const response = await sentResponse(student, id);

    t.clock.advance(MINUTE);
    await call(ta, 'GET', `/api/documents/${response}`);
    // Being read isn't shown to the author (D48): nothing to count or chase.
    expect((await announcement(student, id)).myResponse?.audience).toBe('admins');
    expect(Object.keys(await ownView(student, response))).not.toContain('reviewed');
    expect((await responsesOf(leader, id)).find((r) => r.documentId === response)).toMatchObject({
      state: 'reviewed',
      // No name in the profile, so the username stands in.
      reviewers: [ta.username],
    });

    // Publishing a change makes it new to the class admins again.
    t.clock.advance(MINUTE);
    await call(student, 'POST', `/api/documents/${response}/submit`, {
      title: '本週作業',
      body: '<p>改寫了</p>',
    });
    expect((await responsesOf(leader, id)).find((r) => r.documentId === response)).toMatchObject({
      state: 'sent',
      reviewers: [],
    });
  });

  it('class admins see every student, a draft as not sent; students can’t see the list', async () => {
    const ta = await person('TA');
    const [drafting, sending, silent] = [await person(), await person(), await person()];
    const id = await prompt(ta);
    await respond(drafting, id);
    const sent = await sentResponse(sending, id);

    const rows = await responsesOf(ta, id);
    const of = (userId: string) => rows.find((r) => r.person.id === userId);
    expect(of(drafting.id)).toMatchObject({ state: 'not_sent', documentId: null });
    expect(of(sending.id)).toMatchObject({ state: 'sent', documentId: sent });
    expect(of(silent.id)).toMatchObject({ state: 'not_sent', documentId: null });
    // Class admins who didn't answer aren't listed.
    expect(of(ta.id)).toBeUndefined();

    const refused = await call(sending, 'GET', `/api/homework/${id}/responses`);
    expect(refused.statusCode).toBe(403);
  });
});
