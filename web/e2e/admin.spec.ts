/**
 * The SYS_ADMIN screens (FRONTEND.md §4.8, spec §6.5): a new account's password, changing the authenticator,
 * and accessibility. What the admin tools may do, and that they never show content, is proven in the
 * integration tests (admin-users, activity, sysadmin-no-plaintext). Every project shares one administrator
 * session; each test makes its own accounts, so none touches the seeded users the other tests sign in as.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { CAPTCHA_ANSWER, expect, test, unusedUsername } from './fixtures.js';

/** Whether a username and password sign in, through the API (one sign-in from the per-IP budget). */
async function canSignIn(page: Page, username: string, password: string): Promise<boolean> {
  const context = page.context().request;
  const captcha = (await (await context.get('/api/auth/captcha')).json()) as { id: string };
  const response = await page.request.post('/api/auth/login', {
    data: { username, password, captchaId: captcha.id, captchaAnswer: CAPTCHA_ANSWER },
  });
  return response.ok();
}

test('a new user gets a generated password, shown once, that works', async ({
  adminPage: page,
  browser,
  t,
}) => {
  const username = unusedUsername('new');
  await page.goto('/admin/users');
  await page.getByRole('link', { name: t('users.new') }).click();
  await page.getByLabel(t('userForm.username')).fill(username);
  await page.getByRole('textbox', { name: new RegExp(`^${t('profile.name')}`) }).fill('新');
  await page.getByRole('button', { name: t('userForm.create') }).click();

  const dialog = page.getByRole('dialog', { name: t('password.title') });
  const password = ((await dialog.locator('p').last().textContent()) ?? '').trim();
  expect(password).toMatch(/^\S{8}$/);
  await dialog.getByRole('button', { name: t('password.done') }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/admin\/users\/[0-9a-f-]{36}$/);

  const fresh = await (await browser.newContext()).newPage();
  await fresh.goto('/login');
  expect(await canSignIn(fresh, username, password)).toBe(true);
  await fresh.context().close();
});

test(
  'the admin screens pass axe in both themes and fit at the largest text size',
  { tag: '@every' },
  async ({ adminPage: page }) => {
    // Five screens, each checked in two themes, and the seeded history makes Activity and Entries long.
    test.slow();
    for (const path of [
      '/admin/attention',
      '/admin/users',
      '/admin/users/new',
      '/admin/documents',
      '/admin/activity',
    ]) {
      await page.goto(path);
      await expect(page.getByRole('main').getByRole('heading').first()).toBeVisible();
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        const results = await new AxeBuilder({ page }).analyze();
        expect(
          results.violations.map((v) => `${path} ${v.id}: ${v.nodes.map((n) => n.target)}`),
        ).toEqual([]);
      }
      await page.evaluate(() => (document.documentElement.style.fontSize = '22px'));
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, path).toBeLessThanOrEqual(0);
      await page.evaluate(() => (document.documentElement.style.fontSize = ''));
    }
  },
);

test('a SYS_ADMIN can start changing their authenticator, and the sheet passes axe', async ({
  adminPage: page,
  t,
}) => {
  // Opened only: finishing would replace the shared admin session's authenticator for every project.
  await page.goto('/me');
  await page.getByRole('button', { name: t('account.totpChange') }).click();
  const sheet = page.getByRole('dialog', { name: t('account.totpChange') });
  await expect(sheet.getByLabel(t('account.totpOldCode'))).toBeVisible();
  await sheet.getByRole('button', { name: t('account.totpNext') }).click();
  await expect(sheet.getByText(t('totp.codeInvalid'))).toBeVisible();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target)}`)).toEqual([]);
  }
});
