/** Opening the app without a connection from what this device keeps (D61), and when it stops keeping it. */
import { addDays, dayOf, dayStart, deviceTimeZone } from '@diary/shared';
import type { Page } from '@playwright/test';
import { clearToday, expect, expectNoAxeViolations, signIn, test } from './fixtures.js';

/** Waits until the service worker controls the page (the first load only installs it). */
async function controlled(page: Page) {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);
}

/** The keys in one of the app's stores on this device. */
const storedKeys = (page: Page, database: string, store: string) =>
  page.evaluate(
    ([database, store]) =>
      new Promise<string[]>((resolve) => {
        const request = indexedDB.open(database!, 1);
        // The app hasn't made it yet: leave that to the app.
        request.onupgradeneeded = () => request.transaction!.abort();
        request.onerror = () => resolve([]);
        request.onsuccess = () => {
          const db = request.result;
          const keys = db.transaction(store!).objectStore(store!).getAllKeys();
          keys.onsuccess = () => {
            db.close();
            resolve(keys.result.map(String));
          };
        };
      }),
    [database, store],
  );

/** The names of what this device keeps for opening offline (D61). */
const keptNames = (page: Page) => storedKeys(page, 'diary-kept', 'kept');

test('closed and reopened without a connection, the diary can be read and written, and uploads later', async ({
  userPage: page,
  user,
  t,
}) => {
  await clearToday(user);
  const body = (p: Page) => p.getByRole('textbox', { name: t('editor.body') });
  const save = (p: Page) => p.getByRole('button', { name: t('editor.save'), exact: true });
  await page.goto('/diary/new/edit');
  await controlled(page);
  await body(page).click();
  await page.keyboard.type('Before the trip.');
  await save(page).click();
  await expect(page).toHaveURL(/\/diary\/[0-9a-f-]{36}\/edit$/);
  await page.goto('/diary');
  await expect(page.getByText('Before the trip.')).toBeVisible();
  await expect
    .poll(async () => (await keptNames(page)).some((k) => k.startsWith('documents/entry/')))
    .toBe(true);

  // The phone closes the app; there is no connection when it opens again.
  const context = page.context();
  await context.setOffline(true);
  await page.close();
  const next = await context.newPage();
  await next.goto('/diary');
  await expect(next.getByText('Before the trip.')).toBeVisible();
  await expect(next.getByText(t('diary.offline'))).toBeVisible();
  await next.getByRole('link', { name: t('diary.editToday') }).click();
  await body(next).click();
  await next.keyboard.press('End');
  await next.keyboard.type(' On the way.');
  await save(next).click();
  await expect(next.getByText(t('copy.queued'))).toBeVisible();
  await next.getByRole('button', { name: t('common.back') }).click();
  const waiting = next.getByRole('region', { name: t('queue.waiting') });
  await expect(waiting.getByRole('link')).toHaveCount(1);
  await expectNoAxeViolations(next);

  // What only the server has says so instead of loading for ever.
  await next.goto('/class');
  await expect(next.getByText(t('state.offline')).first()).toBeVisible();

  await context.setOffline(false);
  await expect(next.getByText(t('queue.saved'))).toBeVisible();
  await next.goto('/diary');
  await expect(next.getByText('Before the trip. On the way.')).toBeVisible();
  await expect(waiting).toBeHidden();
});

test('entries written offline on two days wait side by side and each keep their day', async ({
  userPage: page,
  user,
  t,
}) => {
  await clearToday(user);
  const zone = deviceTimeZone();
  const today = dayOf(new Date(), zone);
  /** The user's Diary entries by day, over the months an offline entry can belong to. */
  const byDay = async () => {
    const months = new Set([today.slice(0, 7), addDays(today, -28).slice(0, 7)]);
    const days = new Map<string, string>();
    for (const month of months) {
      const list = await (await page.request.get(`/api/documents/mine?month=${month}`)).json();
      for (const row of list.documents as { origin: string; diaryDate: string; title: string }[]) {
        if (row.origin === 'diary') days.set(row.diaryDate, row.title);
      }
    }
    return days;
  };
  const used = await byDay();
  const earlier = Array.from({ length: 27 }, (_, i) => addDays(today, -1 - i)).find(
    (day) => !used.has(day),
  )!;
  const write = async (title: string) => {
    await page.getByRole('link', { name: t('diary.write') }).click();
    const field = page.getByLabel(t('editor.title'), { exact: true });
    await expect(field).toHaveValue('');
    await field.fill(title);
    await page.getByRole('button', { name: t('editor.save'), exact: true }).click();
    await expect(page.getByText(t('copy.queued'))).toBeVisible();
    await page.getByRole('button', { name: t('common.back') }).click();
  };
  await page.goto('/diary');
  await controlled(page);
  await page.context().setOffline(true);

  await page.clock.setFixedTime(new Date(dayStart(earlier, zone).getTime() + 8 * 3_600_000));
  await page.goto('/diary');
  await write('An earlier day');
  await page.clock.setFixedTime(new Date());
  await page.goto('/diary');
  await write('Today');

  const waiting = page.getByRole('region', { name: t('queue.waiting') }).getByRole('link');
  await expect(waiting).toHaveText([/^Today/, /^An earlier day/]);
  // A waiting one opens again, from the list or, for today's, from + Write.
  await waiting.last().click();
  await expect(page.getByLabel(t('editor.title'), { exact: true })).toHaveValue('An earlier day');
  await page.getByRole('button', { name: t('common.back') }).click();
  await page.getByRole('link', { name: t('diary.write') }).click();
  await expect(page.getByLabel(t('editor.title'), { exact: true })).toHaveValue('Today');
  await page.getByRole('button', { name: t('common.back') }).click();

  await page.context().setOffline(false);
  await expect(waiting).toHaveCount(0);
  const saved = await byDay();
  expect(saved.get(earlier)).toBe('An earlier day');
  expect(saved.get(today)).toBe('Today');
});

test('signing out without a connection empties the device, and ends the session once there is one', async ({
  page,
  t,
}) => {
  await page.goto('/login');
  // A session of its own, as this one ends.
  await signIn(page, t, 'student.daily');
  await expect(page.getByRole('heading', { name: t('diary.title') })).toBeVisible();
  await controlled(page);
  await expect.poll(() => keptNames(page)).toContain('session');

  // Opened offline, with writing only this device has, which goes too once its writer agrees.
  await page.context().setOffline(true);
  await page.goto('/diary/new/edit');
  await page.getByRole('textbox', { name: t('editor.body') }).click();
  await page.keyboard.type('Never saved.');
  await expect(page.getByText(t('status.onDevice'))).toBeVisible();
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('/me');
  await page.getByRole('button', { name: t('account.logout'), exact: true }).click();
  await page
    .getByRole('dialog', { name: t('copy.logoutTitle') })
    .getByRole('button', { name: t('copy.logout') })
    .click();
  await expect(page.getByLabel(t('auth.emailOrUsername'))).toBeVisible();
  await expect.poll(() => keptNames(page)).toEqual([]);
  await expect.poll(() => storedKeys(page, 'diary-writing', 'copies')).toEqual([]);
  await page.reload();
  await expect(page.getByLabel(t('auth.emailOrUsername'))).toBeVisible();

  const ended = page.waitForResponse((r) => r.url().endsWith('/api/auth/logout') && r.ok());
  await page.context().setOffline(false);
  await ended;
  await page.goto('/diary');
  await expect(page.getByLabel(t('auth.emailOrUsername'))).toBeVisible();
});

test('the switch in Me deletes what the device keeps, and turns keeping it back on', async ({
  userPage: page,
  t,
}) => {
  await page.goto('/me');
  const keep = page.getByRole('checkbox', { name: t('account.keepDiary') });
  await expect(keep).toBeChecked();
  await expect.poll(() => keptNames(page)).toContain('session');
  await keep.uncheck();
  await expect.poll(() => keptNames(page)).toEqual([]);
  await page.goto('/diary');
  await page.waitForLoadState('networkidle');
  expect(await keptNames(page)).toEqual([]);
  await page.goto('/me');
  await keep.check();
  await expect.poll(() => keptNames(page)).toContain('session');
});

test('a session ended elsewhere empties the device the next time the app reaches the server', async ({
  page,
  t,
}) => {
  await page.goto('/login');
  await signIn(page, t, 'student.daily');
  await expect(page.getByRole('heading', { name: t('diary.title') })).toBeVisible();
  await expect.poll(() => keptNames(page)).toContain('session');
  const { csrfToken } = await (await page.request.get('/api/me')).json();
  await page.request.post('/api/auth/logout', { headers: { 'x-csrf-token': csrfToken } });

  await page.reload();
  await expect(page.getByLabel(t('auth.emailOrUsername'))).toBeVisible();
  await expect.poll(() => keptNames(page)).toEqual([]);
});
