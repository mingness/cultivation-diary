/**
 * 報數 (FRONTEND.md §4.5, spec §7): the input's notices, the date chips, accessibility, and the account page.
 * Its rules (backdating, auto-submit, what is recited) are proven in the integration tests.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures.js';

test('input is cleaned as it is typed, with a notice for each change, and a report can replace the day’s', async ({
  userPage: page,
  t,
}) => {
  await page.goto('/count');
  const box = page.getByLabel(t('count.number'), { exact: true });

  await box.fill('12a');
  await expect(box).toHaveValue('12');
  await expect(page.getByText(t('count.notice.non_digits_removed'))).toBeVisible();
  await box.fill('9999');
  await expect(box).toHaveValue('5000');
  await expect(page.getByText(t('count.notice.clamped_to_max', { max: 5000 }))).toBeVisible();

  await box.fill('37');
  await page.getByRole('button', { name: t('count.submit'), exact: true }).click();
  await expect(page.getByText(t('count.submitted', { n: 37 }))).toBeVisible();
  // The day now has a number: the next report replaces it, and the page says so.
  await expect(page.getByText(t('count.replaces', { n: 37 }))).toBeVisible();
});

test(
  'the date choices fit on one row at full width',
  { tag: '@every' },
  async ({ userPage: page, viewport }) => {
    // On a phone they wrap, whatever their number; the complaint was the last one wrapping on a wide screen.
    test.skip((viewport?.width ?? 0) < 1024, 'phones wrap the chips');
    await page.goto('/count');
    const chips = page.locator('label:has(input[name="countDate"])');
    await expect(chips).toHaveCount(5);
    const tops = await chips.evaluateAll((labels) =>
      labels.map((label) => Math.round(label.getBoundingClientRect().top)),
    );
    expect(new Set(tops).size).toBe(1);
  },
);

test(
  '報數 passes axe in both themes and fits at the largest text size',
  { tag: '@every' },
  async ({ userPage: page }) => {
    await page.goto('/count');
    await expect(page.getByRole('progressbar')).toBeVisible();
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target)}`)).toEqual([]);
    }
    await page.evaluate(() => (document.documentElement.style.fontSize = '22px'));
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
  },
);

test('the account page saves the profile and the preferred contact, keeping the other, and lists this device', async ({
  userPage: page,
  t,
}) => {
  // Start from an email on file, as if given earlier.
  const me = await (await page.request.get('/api/me')).json();
  const email = `e2e${Date.now()}@example.com`;
  await page.request.put('/api/me', {
    headers: { 'x-csrf-token': me.csrfToken as string },
    data: { email },
  });

  await page.goto('/me');
  const name = page.getByRole('textbox', { name: new RegExp(`^${t('profile.name')}`) });
  const value = `Nguyễn Văn ${Date.now() % 1000}`;
  await name.fill(value);
  // Phone instead of email: only the chosen one is asked for, and the email on file is kept.
  await page.getByRole('radio', { name: t('register.phone'), exact: true }).check();
  await page
    .getByRole('textbox', { name: new RegExp(`^${t('register.phone')}`) })
    .fill('+84 90 555 0123');
  await page.getByRole('button', { name: t('account.saveProfile') }).click();
  await expect(page.getByText(t('account.profileSaved'))).toBeVisible();
  await page.reload();
  await expect(name).toHaveValue(value);
  await expect(page.getByRole('radio', { name: t('register.phone'), exact: true })).toBeChecked();
  const saved = (await (await page.request.get('/api/me')).json()).user;
  expect(saved.email).toBe(email);
  expect(saved.profile).toMatchObject({ phone: '+84 90 555 0123', contact: 'phone' });
  await expect(page.getByText(t('account.thisDevice'))).toBeVisible();
  // "儲存空間：已使用 1 KB" / "Storage: 1 KB used", whatever the size.
  const [before, after] = t('account.storage').split('{size}');
  await expect(
    page.getByText(`${before}`, { exact: false }).filter({ hasText: after ?? '' }),
  ).toBeVisible();
});
