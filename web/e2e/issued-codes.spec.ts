/**
 * Giving a code to someone who forgot their password (spec §4.3), as the class admin, the person and a SYS_ADMIN meet it.
 * Who may do so, and when a code stops working, is covered by the server's integration tests.
 */
import {
  classIdOf,
  expect,
  expectNoAxeViolations,
  expectNoSidewaysScroll,
  signIn,
  SEED_PASSWORD,
  test,
  unusedUsername,
} from './fixtures.js';

test(
  'a class admin gives a code, and the person signs in with it and sees who made it',
  { tag: '@every' },
  async ({ page, taPage, adminPage, t }) => {
    const check = async (screen: typeof page) => {
      for (const colorScheme of ['light', 'dark'] as const) {
        await screen.emulateMedia({ colorScheme });
        await expectNoAxeViolations(screen);
      }
      await screen.evaluate(() => (document.documentElement.style.fontSize = '22px'));
      await expectNoSidewaysScroll(screen);
      await screen.evaluate(() => (document.documentElement.style.fontSize = ''));
    };
    const username = unusedUsername('forgot');
    const classId = await classIdOf(taPage);
    const me = await (await adminPage.request.get('/api/me')).json();
    const created = await adminPage.request.post('/api/admin/users', {
      headers: { 'x-csrf-token': me.csrfToken },
      data: {
        username,
        classId,
        profile: { name: username, city: 'Xiamen', phone: '+86 138 0013 8000', contact: 'phone' },
        credentials: { password: SEED_PASSWORD },
      },
    });
    expect(created.ok(), await created.text()).toBe(true);

    await taPage.goto(`/class/${classId}/members`);
    const row = taPage.getByRole('listitem').filter({ hasText: username });
    await row.getByRole('button', { name: t('issue.button') }).click();
    await taPage
      .getByRole('dialog', { name: t('issue.title', { name: username }) })
      .getByRole('button', { name: t('issue.button') })
      .click();
    const message = taPage.getByRole('dialog', { name: t('issue.ready', { name: username }) });
    await expect(message).toContainText(username);
    await check(taPage);
    const code = /[A-Z2-9]{5}-[A-Z2-9]{5}/.exec((await message.textContent()) ?? '')?.[0] ?? '';
    await message.getByRole('button', { name: t('issue.done') }).click();
    await expect(taPage.getByText(code)).toHaveCount(0);

    await page.goto('/login');
    await signIn(page, t, username, code);
    await expect(page.getByRole('heading', { name: t('diary.title') })).toBeVisible();
    await expect(page.getByText(t('issued.addEmail'))).toBeVisible();
    await check(page);
    await page.getByRole('button', { name: t('issued.ok'), exact: true }).click();
    await expect(page.getByText(t('issued.addEmail'))).toBeHidden();
    await page.goto('/me');
    await expect(page.getByRole('heading', { name: t('issued.title') })).toBeVisible();
    await expect(page.getByText(t('issued.addEmail'))).toBeHidden();
  },
);

test('a SYS_ADMIN gives a code from the user list to someone who asked for help', async ({
  page,
  adminPage,
  user,
  t,
}) => {
  // Another seeded student than the page's own, whose sessions other tests use. Nothing signs them out.
  const name = user === 'student.shared' ? 'student.commented' : 'student.shared';
  await page.goto('/forgot-password');
  await page.getByLabel(t('auth.emailOrUsername')).fill(name);
  await page.getByLabel(t('auth.captchaAnswer')).fill('3');
  await page.getByRole('button', { name: t('forgot.submit') }).click();
  await expect(page.getByText(t('forgot.done'))).toBeVisible();

  await adminPage.goto(`/admin/users?status=help&q=${name}`);
  const row = adminPage.getByRole('row').filter({ hasText: name });
  await row.getByRole('button', { name: t('issue.button') }).click();
  await adminPage
    .getByRole('dialog')
    .getByRole('button', { name: t('issue.button') })
    .click();
  await expect(adminPage.getByRole('dialog')).toContainText(name);
  await adminPage.getByRole('button', { name: t('issue.done') }).click();
  // Helped, so no longer in the list.
  await expect(row).toHaveCount(0);
});
