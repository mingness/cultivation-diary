/**
 * Signing in with an emailed code and confirming an email (D51, spec §4.1–§4.2), from the request to the message
 * that arrives. The tests read codes from the emails, as people do.
 */
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ErrorBody } from '@diary/shared';
import { users } from '../../src/db/schema.js';
import { purgeExpired } from '../../src/jobs.js';
import { setPassword } from '../../src/services/admin-tools.js';
import { FakeMailer } from '../../src/services/mailer.js';
import { EMPTY_PROFILE } from '../../src/services/profiles.js';
import { createUser, type UserRow } from '../../src/services/users.js';
import {
  as,
  CAPTCHA_ANSWER,
  createTestApp,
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
let t: TestApp;
beforeAll(async () => {
  t = await createTestApp({ mailer });
});
afterAll(async () => {
  await t?.close();
});
beforeEach(() => {
  mailer.sent.length = 0;
  mailer.failWith = null;
  // Each test starts with the per-minute and hourly limits free.
  t.clock.advance(HOUR + MINUTE);
});

const code = (res: { json: () => unknown }) => ErrorBody.parse(res.json()).code;
let counter = 0;

/** Someone with an email, confirmed unless told otherwise, who has signed in before. */
async function person(more: Partial<typeof users.$inferInsert> = {}): Promise<UserRow> {
  const username = `p${++counter}`;
  const { id } = await createUser(t.ctx, {
    username,
    password: TEST_PASSWORD,
    role: 'NORMAL_USER',
    email: `${username}@example.com`,
    profile: { ...EMPTY_PROFILE, name: '林小明' },
  });
  const now = t.clock.now();
  const [row] = await t.ctx.db
    .update(users)
    .set({ emailVerifiedAt: now, lastLoginAt: now, ...more })
    .where(eq(users.id, id))
    .returning();
  return row!;
}
const rowOf = async (id: string) =>
  (await t.ctx.db.select().from(users).where(eq(users.id, id)))[0]!;

const post = (url: string, payload: object, headers: Record<string, string> = {}) =>
  t.app.inject({ method: 'POST', url, payload, headers });
const ask = async (email: string, lang = 'en') =>
  post('/api/auth/email-code', {
    email,
    lang,
    captchaId: await newCaptcha(t.app),
    captchaAnswer: CAPTCHA_ANSWER,
  });
const enter = (id: string, digits: string, more: object = {}) =>
  post('/api/auth/email-code/login', { id, code: digits, ...more });
/** The code in the newest email. */
const lastCode = () => /\d{6}/.exec(mailer.sent.at(-1)?.text ?? '')?.[0] ?? '';
/** A code that isn't `right`. */
const not = (right: string) => (right === '000000' ? '000001' : '000000');

describe('signing in with an emailed code', () => {
  it('sends a code to the person alone, in their language, that signs in once', async () => {
    const user = await person();
    const asked = await ask(user.email!.toUpperCase(), 'zh-Hant');
    expect(asked.statusCode).toBe(200);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]!.to).toEqual([user.email!.toUpperCase()]);
    expect(mailer.sent[0]!.subject).toContain('驗證碼');

    const { id } = asked.json();
    const signedIn = await enter(id, lastCode(), { remember: true });
    expect(signedIn.json()).toMatchObject({ status: 'ok', user: { id: user.id } });
    const me = await t.app.inject({
      method: 'GET',
      url: '/api/me',
      headers: { cookie: sessionCookieOf(signedIn) },
    });
    expect(me.json().user).toMatchObject({ email: user.email, emailConfirmed: true });

    expect(code(await enter(id, lastCode()))).toBe('code_invalid');
    expect(t.logs.join('')).not.toContain(user.email!);
    expect(t.logs.join('')).not.toContain(lastCode());
  });

  it('stops working after 10 minutes', async () => {
    const user = await person();
    const { id } = (await ask(user.email!)).json();
    t.clock.advance(10 * MINUTE);
    expect(code(await enter(id, lastCode()))).toBe('code_invalid');
  });

  it('works only with the request it was sent for', async () => {
    const user = await person();
    await ask(user.email!);
    const first = lastCode();
    t.clock.advance(MINUTE);
    const { id } = (await ask(user.email!)).json();
    if (first !== lastCode()) expect(code(await enter(id, first))).toBe('code_invalid');
    expect(code(await enter(randomUUID(), lastCode()))).toBe('code_invalid');
    expect((await enter(id, lastCode())).statusCode).toBe(200);
  });

  it('signs in once when the right code arrives twice at the same moment', async () => {
    const user = await person();
    const { id } = (await ask(user.email!)).json();
    const right = lastCode();
    const results = await Promise.all([1, 2, 3, 4].map(() => enter(id, right)));
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
  });

  it('answers an unknown email as a known one, whatever is tried, and sends it nothing', async () => {
    const known = await person();
    const outcomes = async (email: string) => {
      const seen: unknown[] = [];
      const first = await ask(email);
      seen.push(first.statusCode, Object.keys(first.json()));
      seen.push(code(await ask(email)));
      const wrong = not(email === known.email ? lastCode() : '');
      for (let i = 0; i < 6; i++) seen.push(code(await enter(first.json().id, wrong)));
      t.clock.advance(MINUTE);
      // The wrong tries count against the address, not just the first code.
      const second = await ask(email);
      seen.push(second.statusCode, code(await enter(second.json().id, wrong)));
      return seen;
    };
    const forKnown = await outcomes(known.email!);
    expect(forKnown).toContain('rate_limited');
    mailer.sent.length = 0;
    expect(await outcomes('nobody@example.com')).toEqual(forKnown);
    expect(mailer.sent).toEqual([]);
  });

  it.each([
    ['a SYS_ADMIN', { isSysAdmin: true }],
    ['a locked account', { resetPending: true }],
    ['an unconfirmed email of someone who has signed in', { emailVerifiedAt: null }],
  ])('sends nothing to %s', async (_who, state) => {
    const user = await person(state);
    expect((await ask(user.email!)).statusCode).toBe(200);
    expect(mailer.sent).toEqual([]);
  });

  it.each([
    ['made a SYS_ADMIN', { isSysAdmin: true }],
    ['locked', { resetPending: true }],
    ['given another email', { email: 'moved@example.com' }],
  ])('refuses a code when the account has since been %s', async (_what, state) => {
    const user = await person();
    const { id } = (await ask(user.email!)).json();
    await t.ctx.db.update(users).set(state).where(eq(users.id, user.id));
    expect(code(await enter(id, lastCode()))).toBe('code_invalid');
  });

  it("confirms a new account's email by its first sign-in", async () => {
    const user = await person({ emailVerifiedAt: null, lastLoginAt: null });
    const { id } = (await ask(user.email!)).json();
    expect((await enter(id, lastCode())).statusCode).toBe(200);
    expect((await rowOf(user.id)).emailVerifiedAt).not.toBeNull();
  });

  it('still asks for the authenticator of a member who set one up', async () => {
    const user = await person({ totpEnabledAt: t.clock.now() });
    const { id } = (await ask(user.email!)).json();
    expect((await enter(id, lastCode())).json()).toMatchObject({ status: 'totp_required' });
  });

  it('sends again without a CAPTCHA, to the same address only, once a minute and five times an hour', async () => {
    const user = await person();
    const { id } = (await ask(user.email!)).json();
    const again = (email = user.email!) =>
      post('/api/auth/email-code/resend', { id, email, lang: 'en' });
    expect(code(await again())).toBe('rate_limited');
    t.clock.advance(MINUTE);
    expect(code(await again((await person()).email!))).toBe('code_invalid');
    const resent = await again();
    expect((await enter(resent.json().id, lastCode())).statusCode).toBe(200);
    for (let i = 0; i < 3; i++) {
      t.clock.advance(MINUTE);
      expect((await again()).statusCode).toBe(200);
    }
    t.clock.advance(MINUTE);
    expect(code(await again())).toBe('rate_limited');
  });

  it('needs the CAPTCHA, and answers the same when the mail server fails', async () => {
    const user = await person();
    const captchaId = await newCaptcha(t.app);
    const refused = await post('/api/auth/email-code', {
      email: user.email,
      captchaId,
      captchaAnswer: '9',
    });
    expect(code(refused)).toBe('captcha_failed');
    mailer.failWith = new Error(`550 no such mailbox ${user.email}`);
    expect((await ask(user.email!)).statusCode).toBe(200);
    expect(t.logs.join('')).toContain('code_email_failed');
    expect(t.logs.join('')).not.toContain(user.email!);
  });

  it('says so on a server that has no email', async () => {
    const without = await createTestApp();
    try {
      const res = await without.app.inject({
        method: 'POST',
        url: '/api/auth/email-code',
        payload: {
          email: 'a@example.com',
          captchaId: await newCaptcha(without.app),
          captchaAnswer: CAPTCHA_ANSWER,
        },
      });
      expect([res.statusCode, code(res)]).toEqual([503, 'email_unavailable']);
    } finally {
      await without.close();
    }
  });

  it('forgets old codes', async () => {
    const user = await person();
    await ask(user.email!);
    t.clock.advance(2 * HOUR);
    expect((await purgeExpired(t.ctx)).codes).toBeGreaterThan(0);
  });
});

describe('signing in with an email and password', () => {
  it('works for any email on file, and counts wrong passwords with those for the username', async () => {
    const user = await person({ isSysAdmin: true, emailVerifiedAt: null });
    expect((await login(t.app, user.email!)).res.statusCode).toBe(200);
    for (const name of [user.email!, user.username, user.email!, user.username, user.email!]) {
      expect(code((await login(t.app, name, 'wrong')).res)).toBe('invalid_credentials');
    }
    expect(code((await login(t.app, user.username)).res)).toBe('rate_limited');
  });
});

describe('confirming an email', () => {
  const put = (who: Signin, email: string | null) =>
    t.app.inject({ method: 'PUT', url: '/api/me', headers: as(who), payload: { email } });
  const send = (who: Signin) => post('/api/me/email/code', { lang: 'en' }, as(who));
  const confirm = (who: Signin, id: string, digits: string) =>
    post('/api/me/email/confirm', { id, code: digits, lang: 'en' }, as(who));

  it('confirms the one on file, which then signs in', async () => {
    const user = await person({ emailVerifiedAt: null });
    const who = await login(t.app, user.username);
    const { id } = (await send(who)).json();
    expect(code(await confirm(who, id, not(lastCode())))).toBe('code_invalid');
    expect((await confirm(who, id, lastCode())).json().user).toMatchObject({
      email: user.email,
      emailConfirmed: true,
    });
    expect(code(await send(who))).toBe('invalid_transition');
    t.clock.advance(MINUTE);
    mailer.sent.length = 0;
    await ask(user.email!);
    expect(mailer.sent).toHaveLength(1);
  });

  it('keeps a confirmed email working until its replacement is confirmed, then tells the old one', async () => {
    const user = await person();
    const who = await login(t.app, user.username);
    const next = `next-${user.email}`;
    expect((await put(who, next)).json().user).toMatchObject({
      email: user.email,
      emailConfirmed: true,
      pendingEmail: next,
    });
    await ask(user.email!);
    expect(mailer.sent.at(-1)!.to).toEqual([user.email]);

    const { id } = (await send(who)).json();
    expect(mailer.sent.at(-1)!.to).toEqual([next]);
    const done = await confirm(who, id, lastCode());
    expect(done.json().user).toMatchObject({ email: next, pendingEmail: null });
    expect(mailer.sent.at(-1)).toMatchObject({ to: [user.email] });
    expect(mailer.sent.at(-1)!.text).not.toContain(next);
  });

  it('refuses a code sent to an address since replaced, someone else’s code, and a taken address', async () => {
    const user = await person();
    const who = await login(t.app, user.username);
    await put(who, 'first@example.com');
    const { id } = (await send(who)).json();
    const sent = lastCode();
    await put(who, 'second@example.com');
    expect(code(await confirm(who, id, sent))).toBe('code_invalid');

    const other = await person({ emailVerifiedAt: null });
    const theirs = (await send(await login(t.app, other.username))).json().id;
    expect(code(await confirm(who, theirs, lastCode()))).toBe('code_invalid');
    expect(code(await put(who, other.email!))).toBe('email_taken');

    const taker = (await send(who)).json().id;
    const right = lastCode();
    await person({ email: 'second@example.com' });
    expect(code(await confirm(who, taker, right))).toBe('email_taken');
    expect((await rowOf(user.id)).email).toBe(user.email);
  });

  it('a sign-in code can’t confirm, nor a confirming code sign in', async () => {
    const user = await person({ emailVerifiedAt: null });
    const who = await login(t.app, user.username);
    const { id } = (await send(who)).json();
    expect(code(await enter(id, lastCode()))).toBe('code_invalid');
  });

  it('an email set by a SYS_ADMIN needs confirming again; saving the same one doesn’t', async () => {
    const admin = await signedInAdmin(t);
    const user = await person();
    const patch = async (email: string) =>
      (
        await t.app.inject({
          method: 'PATCH',
          url: `/api/admin/users/${user.id}`,
          headers: as(admin),
          payload: { email },
        })
      ).json();
    expect(await patch(user.email!)).toMatchObject({ emailConfirmed: true });
    expect(await patch(`new-${user.email}`)).toMatchObject({ emailConfirmed: false });

    const list = await t.app.inject({
      method: 'GET',
      url: '/api/admin/users?status=unconfirmed&size=100',
      headers: as(admin),
    });
    const ids = list.json().users.map((u: { id: string }) => u.id);
    expect(ids).toContain(user.id);
    expect(ids).not.toContain((await person()).id);
  });
});

describe('recovering a SYS_ADMIN', () => {
  const rulesFor = async (admin: Signin, userId: string) =>
    (await t.app.inject({ method: 'GET', url: '/api/admin/attention', headers: as(admin) }))
      .json()
      .alerts.filter((a: { userId: string }) => a.userId === userId)
      .map((a: { rule: string }) => a.rule);

  it('alerts the others when their password or authenticator is reset, in the app or on the server', async () => {
    const admin = await signedInAdmin(t);
    const byPassword = await signedInAdmin(t);
    const byTotp = await signedInAdmin(t);
    const onServer = await signedInAdmin(t);
    const member = await person();
    for (const id of [byPassword.id, member.id]) {
      await post(`/api/admin/users/${id}/password`, { generate: true }, as(admin));
    }
    await t.app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${byTotp.id}/totp`,
      headers: as(admin),
    });
    await setPassword(t.ctx, onServer.username, 'harbour kite lantern');
    for (const { id } of [byPassword, byTotp, onServer]) {
      expect(await rulesFor(admin, id)).toEqual(['sys_admin_recovered']);
    }
    expect(await rulesFor(admin, member.id)).toEqual([]);
  });
});
