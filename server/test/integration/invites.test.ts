/**
 * Joining a class by invite link (D55, spec §4.5), from the class admin making it to the member it adds. Codes are read
 * from the emails, as people do.
 */
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ClassInviteResponse,
  ClassMemberList,
  ErrorBody,
  EVERYONE_CLASS_ID,
  MeResponse,
  type ClassRole,
} from '@diary/shared';
import { users } from '../../src/db/schema.js';
import { FakeMailer } from '../../src/services/mailer.js';
import { EMPTY_PROFILE } from '../../src/services/profiles.js';
import { createUser } from '../../src/services/users.js';
import {
  as,
  CAPTCHA_ANSWER,
  createTestApp,
  DAY,
  HOUR,
  login,
  MINUTE,
  newCaptcha,
  sessionCookieOf,
  signedInAdmin,
  TEST_PASSWORD,
  type Signin,
  type TestApp,
} from '../helpers/app.js';

const mailer = new FakeMailer();
const ORIGIN = 'https://diary.test';
type Who = Pick<Signin, 'cookie' | 'csrf'>;

let t: TestApp;
let admin: Awaited<ReturnType<typeof signedInAdmin>>;
beforeAll(async () => {
  t = await createTestApp({ mailer });
  admin = await signedInAdmin(t, { email: 'chief@example.com', remember: true });
});
afterAll(async () => {
  await t?.close();
});
beforeEach(() => {
  mailer.sent.length = 0;
  t.clock.advance(HOUR + MINUTE);
});

const call = (
  who: Who | null,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  payload?: object,
) =>
  t.app.inject({
    method,
    url,
    ...(who ? { headers: as(who) } : {}),
    ...(payload ? { payload } : {}),
  });
const code = (res: { json: () => unknown }) => ErrorBody.parse(res.json()).code;

let n = 0;
async function newClass(): Promise<string> {
  const res = await call(admin, 'POST', '/api/admin/classes', { name: `Class ${++n}` });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as string;
}
/** Someone with a password and a confirmed email, in the class with this role if one is given. */
async function person(classId?: string, role: ClassRole = 'student') {
  const username = `i${++n}`;
  const email = `${username}@example.com`;
  const { id } = await createUser(t.ctx, {
    username,
    password: TEST_PASSWORD,
    role: 'NORMAL_USER',
    email,
    profile: { ...EMPTY_PROFILE, name: `Person ${n}`, city: 'Hue' },
  });
  await t.ctx.db.update(users).set({ emailVerifiedAt: t.clock.now() }).where(eq(users.id, id));
  if (classId) {
    const res = await call(admin, 'POST', `/api/classes/${classId}/members`, { username, role });
    expect(res.statusCode, res.body).toBe(200);
  }
  return { ...(await login(t.app, username, TEST_PASSWORD, { remember: true })), id, email };
}

const inviteOf = async (who: Who, classId: string) => {
  const res = await call(who, 'GET', `/api/classes/${classId}/invite?origin=${ORIGIN}`);
  expect(res.statusCode, res.body).toBe(200);
  return ClassInviteResponse.parse(res.json()).invite;
};
/** Makes a link and returns the code in it. */
async function makeInvite(who: Who, classId: string, places = 10): Promise<string> {
  const res = await call(who, 'POST', `/api/classes/${classId}/invite`, { places });
  expect(res.statusCode, res.body).toBe(200);
  return (await inviteOf(who, classId))!.url.split('#')[1]!;
}
const membersOf = async (classId: string) => {
  const res = await call(admin, 'GET', `/api/classes/${classId}/members`);
  return ClassMemberList.parse(res.json()).members;
};
const preview = (invite: string, who: Who | null = null) =>
  call(who, 'POST', '/api/join/preview', { invite });
const ask = async (invite: string, email: string) =>
  call(null, 'POST', '/api/join/code', {
    invite,
    email,
    lang: 'en',
    captchaId: await newCaptcha(t.app),
    captchaAnswer: CAPTCHA_ANSWER,
  });
const lastCode = () => /\d{6}/.exec(mailer.sent.at(-1)?.text ?? '')?.[0] ?? '';
/** Asks for a code and enters it. */
async function enter(invite: string, email: string) {
  const asked = await ask(invite, email);
  expect(asked.statusCode, asked.body).toBe(200);
  const id = asked.json().id as string;
  const res = await call(null, 'POST', '/api/join/code/enter', {
    invite,
    email,
    id,
    code: lastCode(),
  });
  return { id, res };
}
/** Someone new up to the last step: what to send with their name and city. */
async function proven(invite: string, email = `new${++n}@example.com`) {
  const { id, res } = await enter(invite, email);
  expect(res.statusCode, res.body).toBe(200);
  expect(res.json().login).toBeNull();
  return { invite, id, email, proof: res.json().proof as string, name: 'Lan', city: 'Đà Nẵng' };
}
const joinNew = (body: object) => call(null, 'POST', '/api/join/new', body);

describe('managing the link', () => {
  it('is for the leaders and TAs of the class and SYS_ADMINs', async () => {
    const [mine, other] = [await newClass(), await newClass()];
    const url = `/api/classes/${mine}/invite`;
    const allowed = [await person(mine, 'leader'), await person(mine, 'ta'), admin];
    const refused = [await person(mine), await person(other, 'leader'), await person()];
    for (const who of allowed) {
      await makeInvite(who, mine);
      expect((await call(who, 'PUT', url, { places: 5 })).statusCode).toBe(200);
      expect((await inviteOf(who, mine))?.places).toBe(5);
      expect((await call(who, 'DELETE', url)).statusCode).toBe(200);
      expect(await inviteOf(who, mine)).toBeNull();
    }
    await makeInvite(admin, mine);
    for (const who of refused) {
      expect((await call(who, 'GET', `${url}?origin=${ORIGIN}`)).statusCode).toBe(404);
      expect((await call(who, 'POST', url, { places: 5 })).statusCode).toBe(404);
      expect((await call(who, 'PUT', url, { places: 5 })).statusCode).toBe(404);
      expect((await call(who, 'DELETE', url)).statusCode).toBe(404);
    }
    expect((await call(null, 'GET', `${url}?origin=${ORIGIN}`)).statusCode).toBe(401);
    expect(await inviteOf(admin, mine)).toMatchObject({ places: 10, joined: 0 });
  });

  it('leads to the join page where the app is open', async () => {
    const id = await newClass();
    await makeInvite(admin, id);
    const invite = await inviteOf(admin, id);
    expect(invite!.url).toMatch(/^https:\/\/diary\.test\/join#[\w-]{43}$/);
    expect(invite!.qr).toMatch(/^data:image\/png;base64,/);
  });

  it('stops working when closed, replaced, expired, or its class is archived', async () => {
    const id = await newClass();
    const works = async (invite: string) => {
      const res = await preview(invite);
      if (res.statusCode !== 200) expect(code(res)).toBe('invite_closed');
      return res.statusCode === 200;
    };
    const closed = await makeInvite(admin, id);
    expect(await works(closed)).toBe(true);
    await call(admin, 'DELETE', `/api/classes/${id}/invite`);
    expect(await works(closed)).toBe(false);

    const replaced = await makeInvite(admin, id);
    const expired = await makeInvite(admin, id);
    expect(await works(replaced)).toBe(false);
    t.clock.advance(7 * DAY - MINUTE);
    expect(await works(expired)).toBe(true);
    t.clock.advance(MINUTE);
    expect(await works(expired)).toBe(false);
    expect(await inviteOf(admin, id)).toBeNull();

    const archived = await makeInvite(admin, id);
    await call(admin, 'PUT', `/api/admin/classes/${id}/archive`, { archived: true });
    expect(await works(archived)).toBe(false);
    const refused = await call(admin, 'POST', `/api/classes/${id}/invite`, { places: 5 });
    expect(code(refused)).toBe('class_archived');
    await call(admin, 'PUT', `/api/admin/classes/${id}/archive`, { archived: false });
    expect(await works(archived)).toBe(false);
    // Everyone has no link of its own: all members are in it.
    const everyone = `/api/classes/${EVERYONE_CLASS_ID}/invite`;
    expect((await call(admin, 'POST', everyone, { places: 5 })).statusCode).toBe(404);
  });
});

describe('someone new', () => {
  it('has an account only once they give name and city, in the class and signed in', async () => {
    const id = await newClass();
    const invite = await makeInvite(admin, id);
    expect((await preview(invite)).json()).toMatchObject({
      classId: id,
      full: false,
      member: false,
    });
    const body = await proven(invite);
    const found = () => t.ctx.db.select().from(users).where(eq(users.email, body.email));
    expect(await found()).toHaveLength(0);
    expect((await joinNew({ ...body, city: ' ' })).statusCode).toBe(400);

    const joined = await joinNew({ ...body, remember: true });
    expect(joined.json()).toMatchObject({ status: 'ok', user: { highestRole: 'NORMAL_USER' } });
    const me = MeResponse.parse(
      (
        await t.app.inject({
          method: 'GET',
          url: '/api/me',
          headers: { cookie: sessionCookieOf(joined) },
        })
      ).json(),
    );
    expect(me.user).toMatchObject({
      email: body.email,
      emailConfirmed: true,
      hasPassword: false,
      profile: { name: 'Lan', city: 'Đà Nẵng' },
    });
    expect(me.classes.map((c) => [c.id, c.role])).toContainEqual([id, 'student']);
    expect(await membersOf(id)).toMatchObject([
      { person: { name: 'Lan' }, city: 'Đà Nẵng', role: 'student', byLink: true },
    ]);
    expect((await inviteOf(admin, id))?.joined).toBe(1);

    // The proof is used up, and nothing that lets anyone in was logged.
    expect(code(await joinNew(body))).toBe('code_invalid');
    const logs = t.logs.join('');
    for (const secret of [invite, body.proof, body.email]) expect(logs).not.toContain(secret);
  });

  it('can sign in with a code afterwards, and nobody can lock them out with Forgot password', async () => {
    const body = await proven(await makeInvite(admin, await newClass()));
    await joinNew(body);
    const captcha = async () => ({
      captchaId: await newCaptcha(t.app),
      captchaAnswer: CAPTCHA_ANSWER,
    });
    await call(null, 'POST', '/api/auth/forgot-password', {
      username: body.email,
      ...(await captcha()),
    });
    t.clock.advance(MINUTE);
    const asked = await call(null, 'POST', '/api/auth/email-code', {
      email: body.email,
      lang: 'en',
      ...(await captcha()),
    });
    const res = await call(null, 'POST', '/api/auth/email-code/login', {
      id: asked.json().id,
      code: lastCode(),
    });
    expect(res.json()).toMatchObject({ status: 'ok' });
  });

  it('needs the proof for that email, within half an hour', async () => {
    const body = await proven(await makeInvite(admin, await newClass()));
    const someoneElse = await proven(await makeInvite(admin, await newClass()));
    expect(code(await joinNew({ ...body, email: 'victim@example.com' }))).toBe('code_invalid');
    expect(code(await joinNew({ ...body, proof: someoneElse.proof }))).toBe('code_invalid');
    // An unused code proves nothing.
    t.clock.advance(MINUTE);
    const asked = await ask(body.invite, 'unread@example.com');
    const unread = { ...body, id: asked.json().id, email: 'unread@example.com' };
    expect(code(await joinNew(unread))).toBe('code_invalid');
    t.clock.advance(30 * MINUTE);
    expect(code(await joinNew(body))).toBe('code_invalid');
  });

  it('is refused by a link closed while they were joining', async () => {
    const id = await newClass();
    const body = await proven(await makeInvite(admin, id));
    await call(admin, 'DELETE', `/api/classes/${id}/invite`);
    expect(code(await joinNew(body))).toBe('invite_closed');
    expect(await membersOf(id)).toHaveLength(0);
  });
});

describe('someone with an account', () => {
  it('joins with one tap when signed in; a second time changes nothing', async () => {
    const id = await newClass();
    const invite = await makeInvite(admin, id);
    const who = await person();
    expect(code(await call(null, 'POST', '/api/join', { invite }))).toBe('unauthorized');
    for (let i = 0; i < 2; i++) {
      expect((await call(who, 'POST', '/api/join', { invite })).statusCode).toBe(200);
    }
    expect((await preview(invite, who)).json()).toMatchObject({ member: true });
    expect((await inviteOf(admin, id))?.joined).toBe(1);

    // A leader who scans their own class's link stays its leader.
    const leader = await person(id, 'leader');
    await call(leader, 'POST', '/api/join', { invite });
    const roles = (await membersOf(id)).map((m) => [m.person.id, m.role]);
    expect(roles).toContainEqual([leader.id, 'leader']);
    expect((await inviteOf(admin, id))?.joined).toBe(1);
  });

  it('is signed in by the code and joins, with their details left alone', async () => {
    const id = await newClass();
    const who = await person();
    const { res } = await enter(await makeInvite(admin, id), who.email.toUpperCase());
    expect(res.json()).toMatchObject({
      login: { status: 'ok', user: { id: who.id } },
      proof: null,
    });
    expect(await membersOf(id)).toMatchObject([{ person: { id: who.id }, city: 'Hue' }]);
  });

  it('gets no email if codes can’t sign it in, and the answer looks the same', async () => {
    const invite = await makeInvite(admin, await newClass());
    const unconfirmed = await person();
    await t.ctx.db.update(users).set({ emailVerifiedAt: null }).where(eq(users.id, unconfirmed.id));
    const stranger = await ask(invite, `new${++n}@example.com`);
    expect(mailer.sent).toHaveLength(1);
    for (const email of ['chief@example.com', unconfirmed.email]) {
      const res = await ask(invite, email);
      expect(res.statusCode).toBe(stranger.statusCode);
      expect(Object.keys(res.json())).toEqual(Object.keys(stranger.json()));
    }
    expect(mailer.sent).toHaveLength(1);
  });
});

describe('how many can join', () => {
  it('counts those who joined, never lets more in, and can be raised', async () => {
    const id = await newClass();
    const invite = await makeInvite(admin, id, 3);
    const people = [];
    for (let i = 0; i < 6; i++) people.push(await person());
    const results = await Promise.all(
      people.map((who) => call(who, 'POST', '/api/join', { invite })),
    );
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(3);
    for (const r of results) if (r.statusCode !== 200) expect(code(r)).toBe('invite_full');
    expect(await membersOf(id)).toHaveLength(3);
    expect((await preview(invite)).json()).toMatchObject({ full: true });
    expect(code(await ask(invite, `new${++n}@example.com`))).toBe('invite_full');

    await call(admin, 'PUT', `/api/classes/${id}/invite`, { places: 4 });
    expect(await inviteOf(admin, id)).toMatchObject({ places: 4, joined: 3 });
    const late = people[results.findIndex((r) => r.statusCode !== 200)]!;
    expect((await call(late, 'POST', '/api/join', { invite })).statusCode).toBe(200);
  });

  it('lets a class on one connection ask for twice its places in codes an hour', async () => {
    const invite = await makeInvite(admin, await newClass(), 35);
    for (let i = 0; i < 70; i++) {
      expect((await ask(invite, `crowd${i}@example.com`)).statusCode).toBe(200);
    }
    expect(code(await ask(invite, 'crowd70@example.com'))).toBe('rate_limited');
    // Another class's link isn't held up by it.
    const other = await makeInvite(admin, await newClass(), 1);
    expect((await ask(other, 'crowd71@example.com')).statusCode).toBe(200);
  });

  it('keeps the limits for one address, across links and sign-in', async () => {
    const invite = await makeInvite(admin, await newClass());
    const email = `new${++n}@example.com`;
    const { id } = (await ask(invite, email)).json();
    const again = () => call(null, 'POST', '/api/join/code/resend', { invite, id, email });
    expect(code(await again())).toBe('rate_limited');
    t.clock.advance(MINUTE);
    expect((await again()).statusCode).toBe(200);
    const other = { invite, id, email: 'other@example.com' };
    expect(code(await call(null, 'POST', '/api/join/code/resend', other))).toBe('code_invalid');
  });
});
