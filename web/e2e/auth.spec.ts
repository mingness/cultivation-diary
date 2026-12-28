/**
 * Sign-in, the authenticator steps and forgot password (FRONTEND.md §4.1, spec §4), as a user meets them in
 * the browser. The rules behind them (throttles, locked accounts, CAPTCHA checks) are covered by the server's
 * integration tests. Nobody registers: SYS_ADMINs create the diary's accounts.
 */
import { TOTP } from 'otpauth';
import {
  EMAIL_CODE,
  expect,
  expectNoAxeViolations,
  expectNoSidewaysScroll,
  SEED_PASSWORD,
  seedInfo,
  signIn,
  startSignIn,
  test,
  unusedUsername,
} from './fixtures.js';

function codeFor(secret: string): string {
  return new TOTP({ secret, digits: 6, period: 30 }).generate();
}

test('signing in lands in the app, survives a reload, and signing out returns to sign-in', async ({
  page,
  t,
  user,
}) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await signIn(page, t, user);

  // Signing in lands on the diary home (spec §4.1).
  await expect(page.getByRole('heading', { name: t('diary.title') })).toBeVisible();
  await expect(page.getByRole('navigation', { name: t('nav.label') })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: t('diary.title') })).toBeVisible();

  await page.getByRole('link', { name: t('nav.me'), exact: true }).click();
  await page.getByRole('button', { name: t('account.logout'), exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  // The old session is gone on the server too, not just forgotten by the page.
  await page.goto('/me');
  await expect(page).toHaveURL(/\/login$/);
});

test('an emailed code signs in, even after leaving the page to read it', async ({
  page,
  t,
  user,
}) => {
  await page.goto('/login');
  await startSignIn(page, t, `${user}@example.com`);
  await expect(page.getByText(t('code.sent', { email: `${user}@example.com` }))).toBeVisible();
  await expect(page.getByRole('button', { name: /\(\d+ s\)/ })).toBeDisabled();
  // As a phone does when it closed the app meanwhile.
  await page.reload();

  await page.getByLabel(t('totp.code')).fill('654321');
  await page.getByRole('button', { name: t('auth.login'), exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(t('error.code_invalid'));
  await page.getByLabel(t('totp.code')).fill(EMAIL_CODE);
  await page.getByRole('button', { name: t('auth.login'), exact: true }).click();
  await expect(page.getByRole('heading', { name: t('diary.title') })).toBeVisible();
});

test(
  'someone with details missing fills them in and confirms their email before anything else',
  { tag: '@every' },
  async ({ page, adminPage, t }) => {
    const me = await (await adminPage.request.get('/api/me')).json();
    const username = unusedUsername('missing');
    const email = `${username}@example.com`;
    const created = await adminPage.request.post('/api/admin/users', {
      headers: { 'x-csrf-token': me.csrfToken },
      data: {
        username,
        email,
        profile: { name: username },
        credentials: { password: SEED_PASSWORD },
      },
    });
    expect(created.ok()).toBe(true);
    const check = async () => {
      await expectNoAxeViolations(page);
      await page.evaluate(() => (document.documentElement.style.fontSize = '22px'));
      await expectNoSidewaysScroll(page);
      await page.evaluate(() => (document.documentElement.style.fontSize = ''));
    };

    await page.goto('/login');
    await startSignIn(page, t, email);
    await expect(page.getByLabel(t('totp.code'))).toBeVisible();
    await check();
    await page.getByRole('button', { name: t('auth.usePassword') }).click();
    await page.getByLabel(t('auth.passwordOrCode'), { exact: true }).fill(SEED_PASSWORD);
    await page.getByLabel(t('auth.captchaAnswer')).fill('3');
    await check();
    await page.getByRole('button', { name: t('auth.login'), exact: true }).click();

    await expect(page.getByRole('heading', { name: t('details.title') })).toBeVisible();
    await expect(page.getByRole('navigation')).toHaveCount(0);
    await page.getByRole('button', { name: t('auth.continue') }).click();
    await expect(
      page.getByText(t('auth.required', { field: t('profile.city') }), { exact: true }),
    ).toBeVisible();
    await check();
    await page.getByLabel(t('profile.city')).fill('Sydney');
    // Another address than the one asked about a moment ago: each gets one email a minute.
    await page.getByLabel(t('register.email'), { exact: true }).last().fill(`x${email}`);
    await page.getByRole('button', { name: t('auth.continue') }).click();

    await expect(page.getByRole('heading', { name: t('confirmEmail.title') })).toBeVisible();
    await page.getByRole('button', { name: t('confirmEmail.send') }).click();
    await page.getByLabel(t('totp.code')).fill(EMAIL_CODE);
    await check();
    await page.getByRole('button', { name: t('confirmEmail.submit'), exact: true }).click();
    await expect(page.getByRole('heading', { name: t('diary.title') })).toBeVisible();
    const after = await (await page.request.get('/api/me')).json();
    expect(after.user).toMatchObject({ email: `x${email}`, emailConfirmed: true });
  },
);

test('a failed sign-in says why, offers a fresh CAPTCHA and keeps the username', async ({
  page,
  t,
}) => {
  await page.goto('/login');
  const image = page.getByRole('img', { name: t('auth.captchaImage') });
  const username = unusedUsername('nobody');

  await signIn(page, t, username, 'wrong-password');

  await expect(page.getByRole('alert')).toContainText(t('error.invalid_credentials'));
  // Answered on the first step, it was used up by this try.
  await expect(image).toBeVisible();
  await expect(page.getByLabel(t('auth.captchaAnswer'))).toHaveValue('');
  await expect(page.getByText(username, { exact: true })).toBeVisible();
});

test('empty fields are named instead of being sent', async ({ page, t }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: t('auth.continue'), exact: true }).click();
  await expect(
    page.getByText(t('auth.required', { field: t('auth.emailOrUsername') }), { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel(t('auth.emailOrUsername'))).toHaveAttribute('aria-invalid', 'true');
});

// Authenticator codes can't be reused: like all behaviour tests, these run in one project only (phone-en).
test.describe('administrators', () => {
  test('a SYS_ADMIN enters an authenticator code after the password', async ({ page, t }) => {
    await page.goto('/login');
    // With their email, like everyone: no code comes for a SYS_ADMIN, and the page doesn't say so.
    await startSignIn(page, t, 'admin.main@example.com');
    await expect(page.getByLabel(t('totp.code'))).toBeVisible();
    await page.getByRole('button', { name: t('auth.usePassword') }).click();
    await page.getByLabel(t('auth.passwordOrCode'), { exact: true }).fill(SEED_PASSWORD);
    await page.getByLabel(t('auth.captchaAnswer')).fill('3');
    await page.getByRole('button', { name: t('auth.login'), exact: true }).click();
    await expect(page.getByRole('heading', { name: t('totp.title') })).toBeVisible();

    await page.getByLabel(t('totp.code')).fill(codeFor(seedInfo().totpKeys['admin.main']!));
    await page.getByRole('button', { name: t('totp.submit') }).click();
    // In, where a TA lands (spec §4.1): the switch adds Manage to the menu. The seed's short password is reminded of.
    await expect(page).toHaveURL(/\/class/);
    await expect(page.getByRole('link', { name: t('nav.manage') })).toBeVisible();
    await expect(page.getByText(t('password.stronger'))).toBeVisible();
    await page.getByRole('button', { name: t('password.later') }).click();
    await expect(page.getByText(t('password.stronger'))).toBeHidden();

    // This device remembers that they use a password, so next time the email leads straight to it.
    await page.goto('/me');
    await page.getByRole('button', { name: t('account.logout'), exact: true }).click();
    await startSignIn(page, t, 'admin.main@example.com');
    await expect(page.getByRole('heading', { name: t('auth.enterPassword') })).toBeVisible();
  });

  test('a new SYS_ADMIN must set up an authenticator before anything else', async ({
    page,
    adminPage,
    t,
  }) => {
    // Another administrator (the shared session) creates the account through the API.
    const me = await (await adminPage.request.get('/api/me')).json();
    const username = unusedUsername('admin');
    const created = await adminPage.request.post('/api/admin/users', {
      headers: { 'x-csrf-token': me.csrfToken },
      data: {
        username,
        profile: { name: username, city: 'Sydney', phone: '+61 412 345 678', contact: 'phone' },
        isSysAdmin: true,
        credentials: { password: 'harbour kite lantern' },
      },
    });
    expect(created.ok()).toBe(true);

    await page.goto('/login');
    await signIn(page, t, username, 'harbour kite lantern');
    await expect(page.getByRole('heading', { name: t('enrol.title') })).toBeVisible();
    // Nothing else is reachable until the authenticator is confirmed.
    await page.goto('/me');
    await expect(page.getByRole('heading', { name: t('enrol.title') })).toBeVisible();

    const secret = (await page.getByText(/^[A-Z2-7]{16,}$/).textContent()) ?? '';
    await page.getByLabel(t('totp.code')).fill(codeFor(secret));
    await page.getByRole('button', { name: t('enrol.submit') }).click();
    // Set up: the page asked for (/me) now opens.
    await expect(page.getByRole('heading', { name: t('account.appearance') })).toBeVisible();
  });
});

// The server allows few of these per hour; like all behaviour tests, it runs in phone-en only.
test.describe('forgot password', () => {
  test('forgot password confirms it was passed to the administrators', async ({ page, t }) => {
    await page.goto('/login');
    await startSignIn(page, t, unusedUsername('nobody'));
    await page.getByRole('link', { name: t('auth.toForgot') }).click();
    // An unknown name gets the same answer, which keeps the seeded accounts out of the admins' list.
    await page.getByLabel(t('auth.emailOrUsername')).fill(unusedUsername('nobody'));
    await page.getByLabel(t('auth.captchaAnswer')).fill('3');
    await page.getByRole('button', { name: t('forgot.submit') }).click();
    await expect(page.getByText(t('forgot.done'))).toBeVisible();
  });
});
