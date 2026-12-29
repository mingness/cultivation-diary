/**
 * Reviewing and commenting in Class (D42, D44, FRONTEND.md §4.9, spec §6.3–6.4, §5.3–5.4): whole entries with
 * the comment editor and Stop sharing, under To leaders (a COURSE_LEADER's month of entries sent to leaders
 * only) or the shared entries; classmates and the author comment too. Which lists hold what, and the comment
 * rules, are proven in the integration tests. Each test's student writes a fresh entry through the API, so tests never depend
 * on each other or on the other project sharing the same leader.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';
import { clearToday, expect, test, thisMonth, type Fixtures } from './fixtures.js';

interface Created {
  id: string;
  title: string;
}

/**
 * The student creates and submits today's entry (and optionally shares it with their class), through the API.
 * Their earlier entries for today move out of the way first (D43: one Diary entry a day).
 */
async function submittedEntry(
  page: Page,
  user: string,
  word: string,
  share = false,
): Promise<Created> {
  await clearToday(user);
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

/** Opens the filters, which fold under a summary line on phones. */
async function openFilters(page: Page, t: Fixtures['t']) {
  // The screen loads lazily: wait for its filters, folded (phones) or beside the feed.
  await expect(page.locator('details, aside').first()).toBeVisible();
  // The filters' fold, not an entry's folded comments.
  const fold = page.locator('details').filter({ hasText: t('open.filters') });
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

/** Unfolds an entry's comments (they start folded unless one is new to the reader). */
async function openComments(item: Locator) {
  const fold = item.locator('details');
  if (!(await fold.evaluate((d) => (d as HTMLDetailsElement).open))) {
    await fold.locator('summary').click();
  }
}

/** A COURSE_LEADER's To leaders month (D42): entries sent to leaders and nobody else. */
const toLeaders = () => `/class?type=leaders&month=${thisMonth()}`;

test('an entry sent to leaders is under To leaders; a draft comment stays hidden until it is submitted', async ({
  userPage,
  user,
  leaderPage: page,
  t,
}) => {
  const entry = await submittedEntry(userPage, user, 'Review');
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

  // The student sees it under their entry; it is a conversation now, so in the editor (the only place who
  // can read it is chosen) it can't go back to only me (D37).
  await userPage.goto('/diary');
  const own = await inFeed(userPage, entry.title);
  // Already seen through the API above, so not new: folded until opened.
  await openComments(own);
  await expect(own.getByText('Keep going.')).toBeVisible();
  await expect(own.getByRole('group', { name: t('audience.label') })).toHaveCount(0);
  await userPage.goto(`/diary/${entry.id}/edit`);
  await expect(userPage.getByRole('radio', { name: t('audience.me'), exact: true })).toBeDisabled();
  await expect(userPage.getByText(t('audience.meLocked'))).toBeVisible();
});

test('a posted comment reads like the others until 編輯 opens it again', async ({
  userPage,
  user,
  leaderPage: page,
  t,
}) => {
  const entry = await submittedEntry(userPage, user, 'Posted');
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
  user,
  leaderPage: page,
  t,
}) => {
  const entry = await submittedEntry(userPage, user, 'Shared', true);
  await page.goto(toLeaders());
  await expect(page.getByRole('heading', { name: t('class.title') }).first()).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: entry.title })).toHaveCount(0);
  await page.goto(`/class?type=diaries&month=${thisMonth()}`);
  const item = await inFeed(page, entry.title);
  // This leader is in two classes, so the chip names the one it's shared with (D53).
  await expect(
    item.getByText(t('chip.visibleClassNamed', { name: 'Sunday class' }), { exact: true }),
  ).toBeVisible();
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
  user,
  leaderPage: page,
  t,
}) => {
  const entry = await submittedEntry(userPage, user, 'Unsaved');
  await page.goto(toLeaders());
  const item = await inFeed(page, entry.title);
  await item.getByRole('button', { name: t('comment.write') }).click();
  await item.getByRole('textbox', { name: t('comment.body') }).click();
  await page.keyboard.type('Half a thought');

  await openFilters(page, t);
  await page.getByRole('button', { name: new RegExp(t('review.unread'), 'i') }).click();
  const dialog = page.getByRole('dialog', { name: t('leave.title') });
  await dialog.getByRole('button', { name: t('leave.stay') }).click();
  await expect(item.getByRole('textbox', { name: t('comment.body') })).toContainText(
    'Half a thought',
  );

  // Kept on this device (D60): after a crash the editor opens by itself with it.
  await expect(item.getByText(t('status.onDevice'))).toBeVisible();
  const next = await page.context().newPage();
  await next.goto(toLeaders());
  const again = await inFeed(next, entry.title);
  await expect(again.getByRole('textbox', { name: t('comment.body') })).toHaveText(
    'Half a thought',
  );
  // Cancelling forgets it.
  await again.getByRole('button', { name: t('common.cancel') }).click();
  await next.reload();
  const after = await inFeed(next, entry.title);
  await expect(after.getByRole('button', { name: t('comment.write') })).toBeVisible();
  await next.close();
});

test('everyone comments on a shared entry: a classmate once, the author their own, and a leader unpublishes', async ({
  userPage,
  user,
  classmatePage: classmate,
  leaderPage: page,
  t,
}) => {
  const entry = await submittedEntry(userPage, user, 'Everyone', true);
  const shared = `/class?type=diaries&month=${thisMonth()}`;

  // A classmate reads it in Class and writes their one comment (D44).
  await classmate.goto(shared);
  const theirs = await inFeed(classmate, entry.title);
  await theirs.getByRole('button', { name: t('comment.write') }).click();
  await theirs.getByRole('textbox', { name: t('comment.body') }).click();
  await classmate.keyboard.type('That sounds hard.');
  await theirs.getByRole('button', { name: t('comment.submit') }).click();
  await expect(theirs.getByRole('button', { name: t('comment.edit') })).toBeVisible();

  // The author sees it under their entry, and adds a comment of their own, marked as the author's.
  await userPage.goto('/diary');
  const own = await inFeed(userPage, entry.title);
  await expect(own.getByText('That sounds hard.')).toBeVisible();
  await own.getByRole('button', { name: t('comment.add') }).click();
  await own.getByRole('textbox', { name: t('comment.body') }).click();
  await userPage.keyboard.type('Thank you, it is better now.');
  await own.getByRole('button', { name: t('comment.submit') }).click();
  const mine = own.getByRole('listitem').filter({ hasText: 'Thank you, it is better now.' });
  await expect(mine.getByText(t('comment.byAuthor'), { exact: true })).toBeVisible();
  // Comment cards have no reply: only my own has Edit.
  await expect(own.getByRole('button', { name: t('comment.edit') })).toHaveCount(1);

  // A leader unpublishes the classmate's comment; it goes back to them as a draft, marked.
  await page.goto(shared);
  const reviewed = await inFeed(page, entry.title);
  await openComments(reviewed);
  await reviewed
    .getByRole('listitem')
    .filter({ hasText: 'That sounds hard.' })
    .getByRole('button', { name: t('comment.unpublish') })
    .click();
  await page
    .getByRole('dialog', { name: t('comment.unpublishTitle') })
    .getByRole('button', { name: t('comment.unpublish') })
    .click();
  await expect(page.getByText(t('comment.unpublishDone'))).toBeVisible();
  await classmate.reload();
  const again = await inFeed(classmate, entry.title);
  await expect(again.getByText(t('comment.unpublished'))).toBeVisible();
  await expect(again.getByRole('button', { name: t('comment.submit') })).toBeDisabled();
});

test(
  'reviewing in Class passes axe in both themes and fits at the largest text size',
  { tag: '@every' },
  async ({ leaderPage: page, t }) => {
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
    await openFilters(page, t);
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
  },
);
