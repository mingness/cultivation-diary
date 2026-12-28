/**
 * Codes admins make for people who can't sign in (spec §4.3), from Forgot password to the account's owner seeing who
 * made one.
 */
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AdminUserList,
  ClassMemberList,
  ErrorBody,
  IssuedCode,
  MeResponse,
  type ClassRole,
} from '@diary/shared';
import { users } from '../../src/db/schema.js';
import { purgeExpired } from '../../src/jobs.js';
import { EMPTY_PROFILE } from '../../src/services/profiles.js';
import { createUser } from '../../src/services/users.js';
import {
  as,
  CAPTCHA_ANSWER,
  createTestApp,
  DAY,
  login,
  newCaptcha,
  signedInAdmin,
  type Signin,
  type TestApp,
} from '../helpers/app.js';

type Who = Pick<Signin, 'cookie' | 'csrf'>;
const PASSWORD = 'plum lantern harbour';

let t: TestApp;
let admin: Awaited<ReturnType<typeof signedInAdmin>>;
let classId: string;
let ta: Awaited<ReturnType<typeof person>>;
beforeAll(async () => {
  t = await createTestApp();
  admin = await signedInAdmin(t, { remember: true });
  classId = await newClass();
  ta = await person('ta');
});
afterAll(async () => {
  await t?.close();
});

const call = (who: Who, method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) =>
  t.app.inject({ method, url, headers: as(who), ...(payload ? { payload } : {}) });
const code = (res: { json: () => unknown }) => ErrorBody.parse(res.json()).code;

let n = 0;
async function newClass(): Promise<string> {
  const res = await call(admin, 'POST', '/api/admin/classes', { name: `Class ${++n}` });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as string;
}
/** Someone with a password and no email, put in the class by `by` when a role is given. */
async function person(role?: ClassRole, by: Who = admin) {
  const username = `c${++n}`;
  const { id } = await createUser(t.ctx, {
    username,
    password: PASSWORD,
    role: 'NORMAL_USER',
    profile: { ...EMPTY_PROFILE, name: `Person ${n}`, city: 'Xiamen' },
  });
  if (role) {
    const res = await call(by, 'POST', `/api/classes/${classId}/members`, { username, role });
    expect(res.statusCode, res.body).toBe(200);
  }
  const signin = await login(t.app, username, PASSWORD, { remember: true });
  return { cookie: signin.cookie, csrf: signin.csrf, id, username, name: `Person ${n}` };
}
const giveInClass = (who: Who, id: string, inClass = classId) =>
  call(who, 'POST', `/api/classes/${inClass}/members/${id}/code`);
const giveAsAdmin = (id: string, who: Who = admin) =>
  call(who, 'POST', `/api/admin/users/${id}/code`);
const codeIn = (res: { statusCode: number; body: string; json: () => unknown }) => {
  expect(res.statusCode, res.body).toBe(200);
  return IssuedCode.parse(res.json()).code;
};
const enter = async (username: string, typed: string) => (await login(t.app, username, typed)).res;
const forgot = async (username: string) =>
  t.app.inject({
    method: 'POST',
    url: '/api/auth/forgot-password',
    payload: { username, captchaId: await newCaptcha(t.app), captchaAnswer: CAPTCHA_ANSWER },
  });
const memberRow = async (id: string) => {
  const res = await call(ta, 'GET', `/api/classes/${classId}/members`);
  return ClassMemberList.parse(res.json()).members.find((m) => m.person.id === id)!;
};
const meOf = async (who: Who) => MeResponse.parse((await call(who, 'GET', '/api/me')).json()).user;
const needingHelp = async () =>
  AdminUserList.parse(
    (await call(admin, 'GET', '/api/admin/users?status=help&size=100')).json(),
  ).users.map((u) => u.id);

describe('someone who forgot their password', () => {
  it('asks for help, gets a code from their class admin, and is back in their account', async () => {
    const student = await person('student');
    await forgot(student.username);
    expect(await memberRow(student.id)).toMatchObject({ canIssueCode: true, helpRequested: true });
    expect(await needingHelp()).toContain(student.id);

    const res = await giveInClass(ta, student.id);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.json()).toMatchObject({ username: student.username });
    const given = codeIn(res);
    expect((await memberRow(student.id)).helpRequested).toBe(false);

    const signedIn = await enter(student.username, given.toLowerCase().replace('-', ' '));
    expect(signedIn.json()).toMatchObject({ status: 'ok', user: { id: student.id } });
    // Once only, and the password goes on working.
    expect(code(await enter(student.username, given))).toBe('invalid_credentials');
    expect((await enter(student.username, PASSWORD)).statusCode).toBe(200);
    expect(t.logs.join('')).not.toContain(given);

    // Their other device tells them who made it and where it was used.
    const { issuedCodes } = await meOf(student);
    expect(issuedCodes).toMatchObject([{ by: ta.name, usedAt: expect.any(String) }]);
    expect(issuedCodes[0]!.device).toBeTruthy();
    const log = await call(
      admin,
      'GET',
      `/api/admin/activity?userId=${student.id}&kind=code_issued`,
    );
    expect(log.json().events).toMatchObject([{ detail: { byUser: ta.username } }]);
  });

  it('gets in at once, even after using up their tries at the password', async () => {
    const student = await person('student');
    for (let i = 0; i < 20; i++) await enter(student.username, 'not this one');
    expect(code(await enter(student.username, PASSWORD))).toBe('rate_limited');
    const given = codeIn(await giveInClass(ta, student.id));
    expect((await enter(student.username, given)).statusCode).toBe(200);
  });

  it('no longer needs help once they remember it', async () => {
    const student = await person('student');
    await forgot(student.username);
    expect((await enter(student.username, PASSWORD)).statusCode).toBe(200);
    expect(await needingHelp()).not.toContain(student.id);
  });
});

describe('a code', () => {
  it('stops working after 3 days, or when another is made', async () => {
    const student = await person('student');
    const first = codeIn(await giveInClass(ta, student.id));
    const second = codeIn(await giveAsAdmin(student.id));
    expect(code(await enter(student.username, first))).toBe('invalid_credentials');
    t.clock.advance(3 * DAY);
    expect(code(await enter(student.username, second))).toBe('invalid_credentials');
  });

  it('opens only the account it was made for', async () => {
    const [one, other] = [await person('student'), await person('student')];
    const given = codeIn(await giveInClass(ta, one.id));
    expect(code(await enter(other.username, given))).toBe('invalid_credentials');
    expect((await enter(one.username, given)).statusCode).toBe(200);
  });

  it('signs in once when entered twice at the same moment', async () => {
    const student = await person('student');
    const given = codeIn(await giveInClass(ta, student.id));
    const results = await Promise.all([1, 2, 3, 4].map(() => enter(student.username, given)));
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
  });

  it.each([
    ['locked', (id: string) => call(admin, 'POST', `/api/admin/users/${id}/lock`)],
    [
      'given a new password',
      (id: string) =>
        call(admin, 'POST', `/api/admin/users/${id}/password`, { password: 'another one' }),
    ],
  ])('stops working when the account is %s', async (_what, change) => {
    const student = await person('student');
    const given = codeIn(await giveInClass(ta, student.id));
    expect((await change(student.id)).statusCode).toBe(200);
    expect(code(await enter(student.username, given))).toBe('invalid_credentials');
  });

  it('does not work for someone made a SYS_ADMIN since', async () => {
    const student = await person('student');
    const given = codeIn(await giveInClass(ta, student.id));
    await t.ctx.db.update(users).set({ isSysAdmin: true }).where(eq(users.id, student.id));
    expect(code(await enter(student.username, given))).toBe('invalid_credentials');
  });

  it('is told of for 90 days after it was made', async () => {
    const student = await person('student');
    codeIn(await giveInClass(ta, student.id));
    t.clock.advance(60 * DAY);
    await purgeExpired(t.ctx);
    const signin = await login(t.app, student.username, PASSWORD);
    expect((await meOf(signin)).issuedCodes).toHaveLength(1);
    t.clock.advance(31 * DAY);
    await purgeExpired(t.ctx);
    const later = await login(t.app, student.username, PASSWORD);
    expect((await meOf(later)).issuedCodes).toEqual([]);
    admin = await signedInAdmin(t, { remember: true });
    ta = { ...ta, ...(await login(t.app, ta.username, PASSWORD, { remember: true })) };
  });
});

describe('who may make one', () => {
  it('not a student, nor an admin of another class', async () => {
    const student = await person('student');
    expect((await giveInClass(await person('student'), student.id)).statusCode).toBe(404);
    const otherClass = await newClass();
    const otherTa = await person();
    await call(admin, 'POST', `/api/classes/${otherClass}/members`, {
      username: otherTa.username,
      role: 'ta',
    });
    const signin = await login(t.app, otherTa.username, PASSWORD);
    expect((await giveInClass(signin, student.id)).statusCode).toBe(404);
    expect((await giveInClass(signin, student.id, otherClass)).statusCode).toBe(404);
    expect((await giveAsAdmin(student.id, ta)).statusCode).toBe(403);
  });

  it('not a class admin for an account they put in the class themselves, but a SYS_ADMIN', async () => {
    const added = await person('student', ta);
    expect(await memberRow(added.id)).toMatchObject({ canIssueCode: false });
    expect((await giveInClass(ta, added.id)).statusCode).toBe(403);
    const given = codeIn(await giveAsAdmin(added.id));
    expect((await enter(added.username, given)).statusCode).toBe(200);
  });

  it('nobody for a SYS_ADMIN', async () => {
    const other = await signedInAdmin(t);
    expect((await giveAsAdmin(other.id)).statusCode).toBe(403);
  });
});

it('unlocks a locked account for a SYS_ADMIN only, and its old password stays shut out', async () => {
  const student = await person('student');
  await call(admin, 'POST', `/api/admin/users/${student.id}/lock`);
  expect((await giveInClass(ta, student.id)).statusCode).toBe(403);
  const given = codeIn(await giveAsAdmin(student.id));
  expect(code(await enter(student.username, PASSWORD))).toBe('invalid_credentials');
  expect((await enter(student.username, given)).statusCode).toBe(200);
});
