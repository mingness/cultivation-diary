/**
 * Class admins review in Class (D42, FRONTEND.md §4.9, spec §6.3–6.4, §5.3–5.4): whole entries with the comment
 * editor and Stop sharing, under To leaders (a COURSE_LEADER's month of entries sent to leaders only), the
 * shared entries, or Unread. Each test's student writes a fresh entry through the API, so tests never depend
 * on each other or on the other project sharing the same leader.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.js';

interface Created {
  id: string;
  title: string;
}

/** The student creates and submits an entry (and optionally shares it with their class), through the API. */
async function submittedEntry(page: Page, word: string, share = false): Promise<Created> {
  const title = `${word} ${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  const me = await (await page.request.get('/api/me')).json();
  const headers = { 'x-csrf-token': me.csrfToken as string };
  const created = await (
    await page.request.post('/api/documents', {
      headers,
      data: { title, body: '<p>今天念佛。</p>' },
    })
  ).json();
  const submit = await page.request.post(`/api/documents/${created.id}/submit`, {
    headers,
    data: { title, body: '<p>今天念佛。</p>' },
  });
  expect(submit.ok()).toBe(true);
  if (share) {
    const request = await page.request.post(`/api/documents/${created.id}/access`, {
      headers,
      data: { action: 'share', scope: 'course' },
    });
    expect(request.ok()).toBe(true);
  }
  return { id: created.id as string, title };
}

/** What the student sees of the entry, through the API. */
async function ownerView(page: Page, id: string) {
  return (await page.request.get(`/api/documents/${id}`)).json();
}

/** A call as the signed-in user of `page`, with its CSRF token. */
async function apiAs(page: Page, method: 'POST' | 'PUT', path: string, data: object) {
  const me = await (await page.request.get('/api/me')).json();
  const response = await page.request.fetch(path, {
    method,
    headers: { 'x-csrf-token': me.csrfToken as string },
    data,
  });
  expect(response.ok(), `${method} ${path}`).toBe(true);
}

const thisMonth = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());

/** Opens the filters, which fold under a summary line on phones. */
async function openFilters(page: Page) {
  // The screen loads lazily: wait for its filters, folded (phones) or beside the feed.
  await expect(page.locator('details, aside').first()).toBeVisible();
  const fold = page.locator('details');
  if ((await fold.count()) > 0 && !(await fold.evaluate((d) => (d as HTMLDetailsElement).open))) {
    await fold.locator('summary').click();
  }
}

/** An entry in the feed, scrolled to so it loads (which is when the server records the read). */
async function inFeed(page: Page, title: string) {
  const item = page.getByRole('listitem').filter({ hasText: title });
  // Retried: right after a filter change, the outgoing feed can still hold a matching item.
  await expect(async () => {
    await item.scrollIntoViewIfNeeded({ timeout: 2_000 });
    await expect(item.getByRole('article')).toBeVisible({ timeout: 2_000 });
  }).toPass();
  return item;
}

/** A COURSE_LEADER's To leaders month (D42): entries sent to leaders and nobody else. */
const toLeaders = () => `/class?type=leaders&month=${thisMonth()}`;

test('an entry sent to leaders is under To leaders; a draft comment stays hidden until it is submitted', async ({
  userPage,
  leaderPage: page,
  t,
}) => {
  const entry = await submittedEntry(userPage, 'Review');
  await page.goto(toLeaders());
  const item = await inFeed(page, entry.title);

  // Nothing written yet: a small button, not an empty editor.
  await item.getByRole('button', { name: t('comment.write') }).click();
  await item.getByRole('textbox', { name: t('comment.body') }).click();
  await page.keyboard.type('Keep going.');
  await item.getByRole('button', { name: t('comment.saveDraft') }).click();
  await expect(item.getByText(t('comment.draft'))).toBeVisible();
  expect((await ownerView(userPage, entry.id)).comments).toEqual([]);

  await item.getByRole('button', { name: t('comment.submit') }).click();
  await expect(item.getByRole('button', { name: t('comment.edit') })).toBeVisible();
  const comments = (await ownerView(userPage, entry.id)).comments;
  expect(comments).toHaveLength(1);
  expect(comments[0].body).toContain('Keep going.');

  // The student sees it under their entry; it is a conversation now, so it can't go back to only me (D37).
  await userPage.goto('/diary');
  const own = await inFeed(userPage, entry.title);
  await expect(own.getByText('Keep going.')).toBeVisible();
  await expect(own.getByRole('radio', { name: t('audience.me'), exact: true })).toBeDisabled();
  await expect(own.getByText(t('audience.meLocked'))).toBeVisible();
});

test('a posted comment reads like the others until 編輯 opens it again', async ({
  userPage,
  leaderPage: page,
  t,
}) => {
  const entry = await submittedEntry(userPage, 'Posted');
  await page.goto(toLeaders());
  const item = await inFeed(page, entry.title);
  await item.getByRole('button', { name: t('comment.write') }).click();
  const box = item.getByRole('textbox', { name: t('comment.body') });
  await box.click();
  await page.keyboard.type('First thought.');
  await item.getByRole('button', { name: t('comment.submit') }).click();

  await expect(box).toHaveCount(0);
  await expect(item.getByText('First thought.')).toBeVisible();
  await item.getByRole('button', { name: t('comment.edit') }).click();
  await expect(box).toContainText('First thought.');
  await item.getByRole('button', { name: t('common.cancel') }).click();
  await expect(box).toHaveCount(0);
});

test('a shared entry is in Class with its chip and a small Stop sharing, never under To leaders', async ({
  userPage,
  leaderPage: page,
  t,
}) => {
  const entry = await submittedEntry(userPage, 'Shared', true);
  await page.goto(toLeaders());
  await expect(page.getByRole('heading', { name: t('class.title') }).first()).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: entry.title })).toHaveCount(0);
  await page.goto(`/class?type=diaries&month=${thisMonth()}`);
  const item = await inFeed(page, entry.title);
  await expect(item.getByText(t('chip.class'), { exact: true })).toBeVisible();
  await item.getByRole('button', { name: t('unshare.button') }).click();
  const dialog = page.getByRole('dialog', { name: t('unshare.title') });
  await dialog.getByRole('button', { name: t('unshare.button') }).click();
  await expect(page.getByText(t('unshare.done'))).toBeVisible();
  expect((await ownerView(userPage, entry.id)).access).toBe('private');

  // The student sees why, and can't share it again until they've updated it.
  await userPage.goto(`/diary/${entry.id}/edit`);
  await expect(userPage.getByText(t('share.unsharedByLeader'))).toBeVisible();
  await expect(
    userPage.getByRole('radio', { name: t('audience.class'), exact: true }),
  ).toBeDisabled();
});

test('changing the filter with an unsaved comment asks first', async ({
  userPage,
  leaderPage: page,
  t,
}) => {
  const entry = await submittedEntry(userPage, 'Unsaved');
  await page.goto(toLeaders());
  const item = await inFeed(page, entry.title);
  await item.getByRole('button', { name: t('comment.write') }).click();
  await item.getByRole('textbox', { name: t('comment.body') }).click();
  await page.keyboard.type('Half a thought');

  await openFilters(page);
  await page.getByRole('button', { name: new RegExp(t('review.unread'), 'i') }).click();
  const dialog = page.getByRole('dialog', { name: t('leave.title') });
  await dialog.getByRole('button', { name: t('leave.stay') }).click();
  await expect(item.getByRole('textbox', { name: t('comment.body') })).toContainText(
    'Half a thought',
  );
});

test.describe('one project only (the projects sharing a leader read each other’s unread entries)', () => {
  test.skip(({ lang, viewport }) => lang !== 'en' || (viewport?.width ?? 0) < 1024);

  test('the Unread list pages, with an adjustable page size', async ({
    userPage,
    leaderPage: page,
    t,
  }) => {
    // Enough unread entries of this test's own that page 2 still exists after page 1's is read.
    for (const word of ['Page a', 'Page b', 'Page c']) await submittedEntry(userPage, word);
    await page.goto('/class?unread=true&size=1');
    const pages = page.getByRole('navigation', { name: t('review.pages') });
    await pages.getByRole('button', { name: t('review.page', { n: 2 }), exact: true }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(
      pages.getByRole('button', { name: t('review.page', { n: 2 }), exact: true }),
    ).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('ol > li')).toHaveCount(1);
  });
});

test('choosing a student under To leaders shows their entries', async ({
  userPage,
  leaderPage: page,
}) => {
  const entry = await submittedEntry(userPage, 'Month');
  const me = await (await userPage.request.get('/api/me')).json();
  // Names show as 陳明德 or Michael Chen, depending on the script: the given name is in both.
  const name = me.user.profile.givenName as string;
  await page.goto(toLeaders());
  await openFilters(page);
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await expect(page).toHaveURL(/user=/);
  await inFeed(page, entry.title);
});

test('a class admin comments on a shared entry in Class; classmates read it there without an editor', async ({
  userPage,
  leaderPage: page,
  t,
}) => {
  const entry = await submittedEntry(userPage, 'Shared', true);
  await page.goto(`/class?type=diaries&month=${thisMonth()}`);
  const item = await inFeed(page, entry.title);
  await item.getByRole('button', { name: t('comment.write') }).click();
  await item.getByRole('textbox', { name: t('comment.body') }).click();
  await page.keyboard.type('Well done.');
  await item.getByRole('button', { name: t('comment.submit') }).click();
  await expect(item.getByRole('button', { name: t('comment.edit') })).toBeVisible();

  // The student (here, the author) reads it in Class: comments are listed, with nothing to write in.
  await userPage.goto(`/class?type=diaries&month=${thisMonth()}`);
  const theirs = await inFeed(userPage, entry.title);
  await expect(theirs.getByText('Well done.')).toBeVisible();
  await expect(theirs.getByRole('button', { name: t('comment.write') })).toHaveCount(0);
});

test('未讀 lists what the leader hasn’t read, until they read it, and again after an update', async ({
  userPage,
  leaderPage: page,
  t,
}) => {
  const entry = await submittedEntry(userPage, 'Unread');
  // Old 批閱 links land in Class (D42).
  await page.goto('/review?unread=true');
  await expect(page).toHaveURL(/\/class\?unread=true$/);
  await expect(
    page.getByRole('heading', { name: t('review.unreadHeading') }).first(),
  ).toBeVisible();
  // Reading it in the feed is what the server records.
  await inFeed(page, entry.title);

  // Pressing 未讀 again refreshes the list, which held still while reading.
  await openFilters(page);
  // "未讀 3 篇" / "3 unread": the word, whatever the count.
  const unread = page.getByRole('button', { name: new RegExp(t('review.unread'), 'i') });
  await unread.click();
  await expect(page.getByRole('listitem').filter({ hasText: entry.title })).toHaveCount(0);

  await apiAs(userPage, 'POST', `/api/documents/${entry.id}/submit`, {
    title: entry.title,
    body: '<p>今天念佛，又加了一句。</p>',
  });
  await unread.click();
  await expect(page.getByRole('listitem').filter({ hasText: entry.title })).toHaveCount(1);
});

test('a TA isn’t offered To leaders, and asking for it shows everything', async ({ taPage, t }) => {
  await taPage.goto(toLeaders());
  await openFilters(taPage);
  await expect(taPage.getByRole('radio', { name: t('class.typeAll') })).toBeChecked();
  await expect(taPage.getByRole('radio', { name: t('class.typeLeaders') })).toHaveCount(0);
});

test('reviewing in Class passes axe in both themes and fits at the largest text size', async ({
  leaderPage: page,
  t,
}) => {
  await page.goto(toLeaders());
  const first = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('article') })
    .first();
  await expect(first).toBeVisible();
  // With a comment editor open as well.
  await page
    .getByRole('button', { name: t('comment.write') })
    .first()
    .click();
  await openFilters(page);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target)}`)).toEqual([]);
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = '22px'));
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
