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
  await page.goto('/admin/users');
  await page.getByRole('link', { name: t('users.new') }).click();
  await page.getByRole('textbox', { name: new RegExp(`^${t('profile.name')}`) }).fill('新');
  await page.getByRole('button', { name: t('userForm.create') }).click();

  const dialog = page.getByRole('dialog', { name: t('password.title') });
  const password = ((await dialog.locator('p').last().textContent()) ?? '').trim();
  expect(password).toMatch(/^\S{8}$/);
  // Made up by the server, and shown here so it can be passed on with the password.
  const username = ((await dialog.locator('strong').textContent()) ?? '').trim();
  expect(username).toMatch(/^m-\S{6}$/);
  await dialog.getByRole('button', { name: t('password.done') }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/admin\/users\/[0-9a-f-]{36}$/);

  const fresh = await (await browser.newContext()).newPage();
  await fresh.goto('/login');
  expect(await canSignIn(fresh, username, password)).toBe(true);
  await fresh.context().close();
});

test('a SYS_ADMIN has a member’s tabs and Manage; switching someone on shows their new password (D50)', async ({
  adminPage: page,
  t,
}) => {
  const username = unusedUsername('helps');
  const me = await (await page.request.get('/api/me')).json();
  const created = await page.request.post('/api/admin/users', {
    headers: { 'x-csrf-token': me.csrfToken as string },
    data: { username, profile: { name: username }, credentials: { generate: true } },
  });
  const { user } = await created.json();

  await page.goto('/');
  // The seeded administrators are TAs, so they land in Community like any TA.
  await expect(page).toHaveURL(/\/class/);
  const menu = page.getByRole('navigation', { name: t('nav.label') });
  await expect(menu.getByRole('link', { name: t('nav.diary') })).toBeVisible();
  await menu.getByRole('link', { name: t('nav.manage') }).click();
  await page
    .getByRole('navigation', { name: t('manage.sections') })
    .getByRole('link', { name: t('nav.users') })
    .click();
  await expect(page).toHaveURL(/\/admin\/users/);

  await page.goto(`/admin/users/${user.id}`);
  await page.getByRole('checkbox', { name: t('admin.role.SYS_ADMIN') }).check();
  await expect(page.getByText(t('userForm.sysAdminOn'))).toBeVisible();
  await page.getByRole('button', { name: t('userForm.save'), exact: true }).click();
  const dialog = page.getByRole('dialog', { name: t('password.title') });
  expect(((await dialog.locator('p').last().textContent()) ?? '').trim()).toMatch(/^\S{16}$/);
  await dialog.getByRole('button', { name: t('password.done') }).click();

  // Off again, which leaves the two seeded ones.
  await page.getByRole('checkbox', { name: t('admin.role.SYS_ADMIN') }).uncheck();
  await page.getByRole('button', { name: t('userForm.save'), exact: true }).click();
  await expect(page.getByText(t('userForm.roleChangeNote'))).toBeHidden();
});

test('a SYS_ADMIN creates a class and puts someone in it as its leader (D53)', async ({
  adminPage: page,
  t,
}) => {
  const username = unusedUsername('leads');
  const me = await (await page.request.get('/api/me')).json();
  const created = await page.request.post('/api/admin/users', {
    headers: { 'x-csrf-token': me.csrfToken as string },
    data: { username, profile: { name: username }, credentials: { generate: true } },
  });
  expect(created.ok()).toBe(true);
  const name = `Class ${username}`;

  await page.goto('/admin/users');
  await page.getByRole('link', { name: t('classes.title') }).click();
  await page.getByLabel(t('classes.newName')).fill(name);
  await page.getByRole('button', { name: t('classes.create') }).click();
  await page.getByRole('link', { name }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.getByText(t('members.none'))).toBeVisible();

  await page.getByLabel(t('userForm.username')).fill(username);
  await page.getByLabel(t('users.role'), { exact: true }).selectOption('leader');
  await page.getByRole('button', { name: t('members.add'), exact: true }).click();
  await expect(page.getByLabel(t('members.roleOf', { name: username }))).toHaveValue('leader');

  // Made by mistake, and nothing is written there: it can be deleted.
  await page.getByRole('button', { name: t('classes.delete') }).click();
  await page
    .getByRole('dialog', { name: t('classes.deleteTitle', { name }) })
    .getByRole('button', { name: t('classes.delete') })
    .click();
  await expect(page.getByText(t('classes.deleted'))).toBeVisible();
  await expect(page.getByRole('link', { name })).toHaveCount(0);
});

test(
  'the admin screens pass axe in both themes and fit at the largest text size',
  { tag: '@every' },
  async ({ adminPage: page }) => {
    // Seven screens, each checked in two themes, and the seeded history makes Activity and Entries long.
    test.slow();
    const { classes } = await (await page.request.get('/api/admin/classes')).json();
    for (const path of [
      '/admin/attention',
      '/admin/users',
      '/admin/users/new',
      '/admin/users/classes',
      `/admin/users/classes/${classes[0].id}`,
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
      // Five tabs are the most anyone has: a word may not be split over two lines to fit them.
      const split = await page.locator('nav a').evaluateAll((links) =>
        links.flatMap((link) => {
          const words: string[] = [];
          const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (node.parentElement?.closest('.visually-hidden')) continue;
            for (const match of (node.textContent ?? '').matchAll(/\S+/g)) {
              const range = document.createRange();
              range.setStart(node, match.index);
              range.setEnd(node, match.index + match[0].length);
              const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
              if (lines.size > 1) words.push(match[0]);
            }
          }
          return words;
        }),
      );
      expect(split, path).toEqual([]);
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
