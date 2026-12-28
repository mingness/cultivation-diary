/**
 * Invite links (D55, FRONTEND.md §4.1): a class admin's panel and the join page, as people meet them. Who may join, and how
 * many, is covered by the server's integration tests. Each test joins a class of its own, so nobody shared changes.
 */
import type { Page } from '@playwright/test';
import {
  CAPTCHA_ANSWER,
  classIdOf,
  EMAIL_CODE,
  expect,
  expectNoAxeViolations,
  expectNoSidewaysScroll,
  SEED_PASSWORD,
  test,
  unusedUsername,
  type Fixtures,
} from './fixtures.js';

type T = Fixtures['t'];

async function post(page: Page, url: string, data: object) {
  const me = await (await page.request.get('/api/me')).json();
  const res = await page.request.post(url, { headers: { 'x-csrf-token': me.csrfToken }, data });
  expect(res.ok(), await res.text()).toBe(true);
  return res.json();
}

/** A new class with an open link, made by a SYS_ADMIN. */
async function classWithLink(admin: Page, places: number) {
  const name = unusedUsername('join');
  const { id } = await post(admin, '/api/admin/classes', { name });
  await post(admin, `/api/classes/${id}/invite`, { places });
  await admin.goto('/admin/users/classes');
  const { origin } = new URL(admin.url());
  const res = await admin.request.get(`/api/classes/${id}/invite?origin=${origin}`);
  return { id: id as string, name, url: (await res.json()).invite.url as string };
}
async function askForCode(page: Page, t: T, email: string) {
  await page.getByLabel(t('register.email'), { exact: true }).fill(email);
  await page.getByLabel(t('auth.captchaAnswer')).fill(CAPTCHA_ANSWER);
  await page.getByRole('button', { name: t('auth.continue'), exact: true }).click();
}

/** Accessible in both themes, and no wider than the screen at the largest text. */
async function check(page: Page) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await expectNoAxeViolations(page);
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = '22px'));
  await expectNoSidewaysScroll(page);
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
}

test('someone new joins by link while its maker watches, until it is closed', async ({
  page,
  adminPage,
  t,
}) => {
  const name = unusedUsername('join');
  const { id } = await post(adminPage, '/api/admin/classes', { name });
  await adminPage.goto(`/admin/users/classes/${id}`);
  await adminPage.getByLabel(t('invite.places')).fill('2');
  await adminPage.getByRole('button', { name: t('invite.make') }).click();
  await expect(adminPage.getByRole('img', { name: t('invite.qr') })).toBeVisible();
  await expect(adminPage.getByText(t('invite.joined', { n: 0, places: 2 }))).toBeVisible();
  const origin = new URL(adminPage.url()).origin;
  const { invite } = await (
    await adminPage.request.get(`/api/classes/${id}/invite?origin=${origin}`)
  ).json();

  await page.goto(invite.url);
  await expect(page.getByRole('heading', { name: t('join.title', { class: name }) })).toBeVisible();
  const email = `${name}@example.com`;
  await askForCode(page, t, email);
  await expect(page.getByLabel(t('totp.code'))).toBeVisible();
  // As a phone does when it closed the page while the email was read.
  await page.reload();
  await page.getByLabel(t('totp.code')).fill(EMAIL_CODE);
  await page.getByRole('button', { name: t('auth.continue'), exact: true }).click();
  await page.getByLabel(t('profile.name')).fill('Lan Test');
  await page.getByLabel(t('profile.city')).fill('Sydney');
  await page.getByRole('button', { name: t('join.join'), exact: true }).click();
  await expect(page.getByRole('heading', { name: t('join.done', { class: name }) })).toBeVisible();
  // Nothing is left to fill in: the class opens.
  await page.getByRole('link', { name: t('join.open') }).click();
  await expect(page).toHaveURL(new RegExp(`/class\\?class=${id}`));
  await expect(page.getByRole('navigation', { name: t('nav.label') })).toBeVisible();

  // Its maker sees them arrive without doing anything.
  await expect(adminPage.getByText(t('invite.joined', { n: 1, places: 2 }))).toBeVisible();
  await expect(adminPage.getByText('Lan Test')).toBeVisible();
  await adminPage.getByRole('button', { name: t('invite.close') }).click();
  await adminPage
    .getByRole('dialog')
    .getByRole('button', { name: t('invite.close') })
    .click();
  await expect(adminPage.getByRole('button', { name: t('invite.make') })).toBeVisible();
  await page.goto('/');
  await page.goto(invite.url);
  await expect(page.getByRole('heading', { name: t('join.closedTitle') })).toBeVisible();
});

test('someone who signs in with a password comes back to the link and joins', async ({
  page,
  adminPage,
  t,
}) => {
  const place = await classWithLink(adminPage, 5);
  const username = unusedUsername('member');
  await post(adminPage, '/api/admin/users', {
    username,
    profile: { name: 'Minh Test', city: 'Hue', phone: '+61 412 345 678', contact: 'phone' },
    credentials: { password: SEED_PASSWORD },
  });
  await page.goto(place.url);
  await page.getByRole('link', { name: t('join.password') }).click();
  await page.getByLabel(t('auth.emailOrUsername')).fill(username);
  await page.getByLabel(t('auth.captchaAnswer')).fill(CAPTCHA_ANSWER);
  await page.getByRole('button', { name: t('auth.continue'), exact: true }).click();
  await page.getByLabel(t('auth.passwordOrCode'), { exact: true }).fill(SEED_PASSWORD);
  await page.getByRole('button', { name: t('auth.login'), exact: true }).click();

  await expect(page.getByText(t('join.as', { name: 'Minh Test' }))).toBeVisible();
  await page.getByRole('button', { name: t('join.join'), exact: true }).click();
  await expect(
    page.getByRole('heading', { name: t('join.done', { class: place.name }) }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('heading', { name: t('join.already', { class: place.name }) }),
  ).toBeVisible();
});

test('inside WeChat the page first says how to open a real browser', async ({
  browser,
  adminPage,
  t,
  lang,
}) => {
  const { url, name } = await classWithLink(adminPage, 5);
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) MicroMessenger/8.0.50',
  });
  await context.addInitScript((l) => localStorage.setItem('diary.lang', l), lang);
  const page = await context.newPage();
  await page.goto(url);
  await expect(page.getByRole('heading', { name: t('join.wechatTitle') })).toBeVisible();
  await page.getByRole('button', { name: t('join.wechatStay') }).click();
  await expect(page.getByRole('heading', { name: t('join.title', { class: name }) })).toBeVisible();
  await context.close();
});

test(
  'the join page and Members pass axe in both themes and fit at the largest text size',
  { tag: '@every' },
  async ({ page, adminPage, leaderPage, t }) => {
    test.slow();
    const place = await classWithLink(adminPage, 5);
    await page.goto(place.url);
    await expect(page.getByLabel(t('register.email'), { exact: true })).toBeVisible();
    await check(page);
    await askForCode(page, t, `${place.name}@example.com`);
    await expect(page.getByLabel(t('totp.code'))).toBeVisible();
    await check(page);
    await page.getByLabel(t('totp.code')).fill(EMAIL_CODE);
    await page.getByRole('button', { name: t('auth.continue'), exact: true }).click();
    await page.getByLabel(t('profile.name')).fill('Lan Test');
    await page.getByLabel(t('profile.city')).fill('Sydney');
    await check(page);
    await page.getByRole('button', { name: t('join.join'), exact: true }).click();
    await expect(page.getByRole('link', { name: t('join.open') })).toBeVisible();
    await check(page);

    const id = await classIdOf(leaderPage);
    await post(leaderPage, `/api/classes/${id}/invite`, { places: 30 });
    await leaderPage.goto(`/class?class=${id}`);
    await leaderPage.getByRole('link', { name: t('members.title'), exact: true }).click();
    await expect(leaderPage.getByRole('heading', { name: t('invite.title') })).toBeVisible();
    await expect(leaderPage.getByRole('img', { name: t('invite.qr') })).toBeVisible();
    await check(leaderPage);
  },
);
