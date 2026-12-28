/**
 * The app shell (FRONTEND.md §1–3, §8): language, text size and theme, navigation, and accessibility in
 * both themes. Every screen built so far gets an axe check here.
 */
import { expect, expectNoAxeViolations, expectNoSidewaysScroll, test } from './fixtures.js';

test('the language switch shows the language in use, switches every string and is remembered', async ({
  page,
  t,
  lang,
}) => {
  // Several languages are offered, so their names are shortened.
  const names = { 'zh-Hant': '繁體', 'zh-Hans': '简体', en: 'EN', vi: 'VI' } as const;
  const other = lang === 'zh-Hant' ? 'en' : 'zh-Hant';
  await page.goto('/login');
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  const languages = page.getByRole('group', { name: t('lang.label') });
  await expect(languages.getByRole('button')).toHaveText(['繁體', '简体', 'EN', 'VI']);
  await expect(languages.getByRole('button', { name: names[lang] })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await languages.getByRole('button', { name: names[other] }).click();

  await expect(page.locator('html')).toHaveAttribute('lang', other);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', other);
  await expect(page.getByRole('button', { name: t('auth.login'), exact: true })).toHaveCount(0);
});

// One page load per screen: the server allows 60 CAPTCHAs a minute per address, and every public screen
// fetches one. The theme and text size can both change without a reload.
test(
  'public screens pass axe in both themes and need no sideways scrolling at the largest size',
  { tag: '@every' },
  async ({ page }) => {
    for (const path of ['/login', '/forgot-password']) {
      await page.emulateMedia({ colorScheme: 'light' });
      await page.goto(path);
      await expect(page.getByRole('img').first()).toBeVisible();
      await expectNoAxeViolations(page);
      await page.emulateMedia({ colorScheme: 'dark' });
      await expectNoAxeViolations(page);
      await page.evaluate(() => (document.documentElement.style.fontSize = '22px'));
      await expectNoSidewaysScroll(page);
    }
  },
);

test(
  'the account and About screens pass axe in both themes',
  { tag: '@every' },
  async ({ userPage, t }) => {
    await userPage.goto('/me');
    await expect(userPage.getByRole('heading', { name: t('account.appearance') })).toBeVisible();
    for (const scheme of ['light', 'dark'] as const) {
      await userPage.emulateMedia({ colorScheme: scheme });
      await expectNoAxeViolations(userPage);
    }
    // The licences moved off Me to About (D48), one link away.
    await userPage.getByRole('link', { name: t('about.link') }).click();
    await expect(userPage.getByRole('heading', { name: t('about.licences') })).toBeVisible();
    for (const scheme of ['light', 'dark'] as const) {
      await userPage.emulateMedia({ colorScheme: scheme });
      await expectNoAxeViolations(userPage);
    }
    await userPage.evaluate(() => (document.documentElement.style.fontSize = '22px'));
    await expectNoSidewaysScroll(userPage);
  },
);

test('text size, theme and colours are saved to the account and applied at once', async ({
  userPage,
  t,
}) => {
  await userPage.goto('/me');
  const html = userPage.locator('html');
  await userPage.getByRole('radio', { name: t('account.size22'), exact: true }).check();
  await userPage.getByRole('radio', { name: t('account.themeDark'), exact: true }).check();
  await userPage.getByRole('radio', { name: t('account.palette.lake'), exact: true }).check();
  await expect(html).toHaveCSS('font-size', '22px');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  // The page itself takes Lake's dark background, so the palette and the theme work together.
  await expect(userPage.locator('body')).toHaveCSS('background-color', 'rgb(19, 23, 26)');
  await expectNoSidewaysScroll(userPage);

  // Stored on the server: a device with nothing cached gets them back after sign-in. The saves run one
  // after the other, so wait for them to finish before reloading.
  await userPage.waitForLoadState('networkidle');
  await userPage.evaluate(() => localStorage.clear());
  await userPage.reload();
  await expect(html).toHaveCSS('font-size', '22px');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(html).toHaveAttribute('data-palette', 'lake');

  await userPage.getByRole('radio', { name: t('account.size18'), exact: true }).check();
  await userPage.getByRole('radio', { name: t('account.themeSystem'), exact: true }).check();
  await userPage.getByRole('radio', { name: t('account.palette.paper'), exact: true }).check();
  await expect(html).toHaveCSS('font-size', '18px');
  await expect(html).not.toHaveAttribute('data-theme');
  await expect(html).toHaveAttribute('data-palette', 'paper');
});

test('unknown addresses show "not found" inside the app', async ({ userPage, t }) => {
  await userPage.goto('/no-such-page');
  await expect(userPage.getByRole('heading', { name: t('state.notFound') })).toBeVisible();
  await expect(userPage.getByRole('navigation', { name: t('nav.label') })).toBeVisible();
});

test(
  'English and Vietnamese text use Latin fonts first, so punctuation isn’t full-width',
  { tag: '@every' },
  async ({ page, lang }) => {
    test.skip(lang === 'zh-Hant', 'Chinese keeps its full-width punctuation');
    await page.goto('/login');
    // The apostrophe's width relative to the text size, in the interface font and the diary font.
    const widths = await page.evaluate(() =>
      ['--font-ui', '--font-serif'].map((token) => {
        const span = document.createElement('span');
        span.style.fontFamily = `var(${token})`;
        span.style.fontSize = '100px';
        span.style.whiteSpace = 'pre';
        span.textContent = '’';
        document.body.append(span);
        const width = span.getBoundingClientRect().width / 100;
        span.remove();
        return width;
      }),
    );
    for (const width of widths) expect(width).toBeLessThan(0.5);
  },
);
