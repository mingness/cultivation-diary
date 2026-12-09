/**
 * 課堂 (FRONTEND.md §4.9, spec §6.7): leaders' announcements beside the shared entries, the reply thread and
 * the unread badge. Leaders are shared by two or three projects, so every test works on an announcement it
 * created itself, found by a unique title. Each project publishes two a run (admin.spec one more, in one
 * project), so the three projects sharing a leader stay inside the cap of 10 a day.
 */
import type { Page } from '@playwright/test';
import { expect, expectNoAxeViolations, expectNoSidewaysScroll, test } from './fixtures.js';

const uniqueTitle = (word: string) => `${word} ${Date.now().toString(36)}`;
const editorBody = (page: Page) => page.locator('.ProseMirror[contenteditable="true"]');

async function headers(page: Page) {
  const me = await (await page.request.get('/api/me')).json();
  return { 'x-csrf-token': me.csrfToken as string };
}

/** Publishes an announcement as the leader through the API, returning its id. */
async function publish(leaderPage: Page, title: string, body = '<p>週六上午共修。</p>') {
  const res = await leaderPage.request.post('/api/announcements', {
    headers: await headers(leaderPage),
    data: { title, body, state: 'published' },
  });
  expect(res.ok()).toBe(true);
  return (await res.json()).id as string;
}

/**
 * An announcement's card, scrolled to first: cards load as they come near the screen, and on a phone the
 * pinned announcement above can push the newest more than a screen down.
 */
async function card(page: Page, title: string) {
  // The feed's list item stays put while its placeholder heading is replaced by the card.
  const heading = page.getByRole('heading', { name: title });
  await page.getByRole('listitem').filter({ has: heading }).scrollIntoViewIfNeeded();
  return page.getByRole('article').filter({ has: heading });
}

test('a leader drafts an announcement, then publishes it to the class', async ({
  leaderPage: page,
  t,
}) => {
  const title = uniqueTitle('Notice');
  await page.goto('/class');
  await page.getByRole('button', { name: t('class.write') }).click();
  await page
    .getByRole('dialog', { name: t('class.writeTitle') })
    .getByRole('link', { name: new RegExp(`^${t('class.writeAnnouncement')}`) })
    .click();
  await expect(
    page.getByRole('checkbox', { name: t('announcementEditor.homework') }),
  ).not.toBeChecked();

  // No title yet: 發布 waits, 暫存 still saves the writing.
  await editorBody(page).fill('Bring your own cushion.');
  await expect(page.getByRole('button', { name: t('announcementEditor.publish') })).toBeDisabled();
  await page.getByRole('button', { name: t('editor.save') }).click();
  await expect(page).toHaveURL(/\/class\/announcements\/[0-9a-f-]{36}\/edit$/);

  await page.getByLabel(t('editor.title')).fill(title);
  await page.getByRole('button', { name: t('editor.save') }).click();
  await expect(page.getByRole('status').filter({ hasText: /\d/ })).toBeVisible();
  // Drafts wait above the feed, for their author only.
  await page.goto('/class');
  const drafts = page.getByRole('region', { name: t('class.drafts') });
  await drafts.getByRole('link', { name: title }).click();

  await page.getByRole('button', { name: t('announcementEditor.publish') }).click();
  await expect(page).toHaveURL(/\/class$/);
  await expect(page.getByText(t('announcementEditor.published'))).toBeVisible();
  const published = await card(page, title);
  await expect(published.getByText(t('announcement.chip'), { exact: true })).toBeVisible();
  await expect(published.getByText('Bring your own cushion.')).toBeVisible();
  // Leaders see how many have read it, never who.
  await expect(published.getByText(/\d+\s*\/\s*\d+|\d+ of \d+/)).toBeVisible();
  await expect(drafts.getByRole('link', { name: title })).toHaveCount(0);
});

test('+ Write offers a class admin homework, ready ticked and pinned, and passes axe', async ({
  taPage: page,
  t,
}) => {
  await page.goto('/class');
  await page.getByRole('button', { name: t('class.write') }).click();
  const choices = page.getByRole('dialog', { name: t('class.writeTitle') });
  await expect(choices.getByRole('link')).toHaveCount(3);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expectNoAxeViolations(page);
  }
  await choices.getByRole('link', { name: new RegExp(`^${t('class.writeHomework')}`) }).click();
  await expect(
    page.getByRole('checkbox', { name: t('announcementEditor.homework') }),
  ).toBeChecked();
  await expect(page.getByRole('checkbox', { name: t('announcementEditor.pin') })).toBeChecked();
  // Nothing written yet, so leaving doesn't ask.
  await page.getByRole('button', { name: t('common.back') }).click();
  await expect(page).toHaveURL(/\/class$/);
});

test('a student writes from Class, and Back returns there even after the first save', async ({
  userPage: page,
  t,
}) => {
  await page.goto('/class');
  await page.getByRole('link', { name: t('class.write') }).click();
  await expect(page).toHaveURL(/\/diary\/new\/edit\?from=class$/);
  // Opened directly, there's no page to go back to: Back goes to Class all the same.
  await page.goto('/diary/new/edit?from=class');
  await editorBody(page).click();
  await page.keyboard.type('Written in Class.');
  await page.getByRole('button', { name: t('editor.save') }).click();
  await expect(page).toHaveURL(/\/diary\/[0-9a-f-]{36}\/edit$/);
  await page.getByRole('button', { name: t('common.back') }).click();
  await expect(page).toHaveURL(/\/class$/);
});

test('a student sees a new announcement on the badge, reads it, and replies to the class', async ({
  userPage: page,
  leaderPage,
  t,
}) => {
  const title = uniqueTitle('Retreat');
  const id = await publish(leaderPage, title);

  await page.goto('/diary');
  // The badge's words come before the label in the link's name ("3 unread Class").
  const tab = page.getByRole('link', { name: new RegExp(t('nav.class')) });
  await expect(tab).toContainText(/\d/);
  await tab.click();

  const announcement = await card(page, title);
  await expect(announcement.getByText('週六上午共修。')).toBeVisible();
  // Reading it on the page is what marks it read.
  await expect
    .poll(async () => {
      const list = await (await page.request.get(`/api/announcements?month=${thisMonth()}`)).json();
      return list.announcements.find((a: { id: string }) => a.id === id)?.unread;
    })
    .toBe(false);

  const box = announcement.getByLabel(t('reply.label'));
  await box.fill('收到，謝謝！');
  await announcement.getByRole('button', { name: t('reply.send'), exact: true }).click();
  // The only reply: this test's announcement is its own.
  const reply = announcement.getByRole('listitem');
  await expect(reply).toHaveCount(1);
  await expect(reply).toContainText('收到，謝謝！');
  await expect(box).toHaveValue('');

  // My own reply: I can change it (marked edited) and delete it, after a confirmation.
  await reply.getByRole('button', { name: t('entry.edit') }).click();
  await reply.getByLabel(t('reply.editLabel')).fill('收到，週六見。');
  await reply.getByRole('button', { name: t('reply.save') }).click();
  await expect(reply).toContainText('收到，週六見。');
  await expect(reply.getByText(t('announcement.edited', { time: '' }).trim())).toBeVisible();

  // The leader sees it too, and may remove it.
  await leaderPage.goto('/class');
  const theirs = (await card(leaderPage, title))
    .getByRole('listitem')
    .filter({ hasText: '收到，週六見。' });
  await expect(theirs).toBeVisible();
  await expect(theirs.getByRole('button', { name: t('entry.edit') })).toHaveCount(0);

  await reply.getByRole('button', { name: t('reply.delete') }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: t('reply.delete') })
    .click();
  await expect(reply).toHaveCount(0);

  // Under 公告 the calendar stays, with an announcement dot on today; picking the day keeps this one.
  await page.goto('/class?type=announcements');
  // Wait for the screen, so the phone's filter fold is there to be found.
  await expect(page.getByRole('heading', { name: t('class.title') })).toBeVisible();
  const fold = page.locator('details').filter({ hasText: t('open.filters') });
  if (await fold.count()) await fold.locator('summary').click();
  const today = page
    .getByRole('region', { name: t('review.calendar') })
    .locator('[aria-current="date"]');
  await expect(today.locator('[data-mark="announcement"]')).toBeVisible();
  await today.click();
  await expect(page).toHaveURL(/date=\d{4}-\d{2}-\d{2}/);
  await expect(await card(page, title)).toBeVisible();
});

test('the type filter shows announcements or shared entries alone', async ({
  userPage: page,
  t,
}) => {
  // A homework prompt (D41) is an announcement too, with its own chip.
  const kinds = new RegExp(`^(${t('announcement.chip')}|${t('homework.chip')})$`);
  const chip = (article: ReturnType<Page['getByRole']>) => article.getByText(kinds);
  await page.goto('/class?type=diaries');
  const articles = page.getByRole('article');
  await expect(articles.first()).toBeVisible();
  await expect(chip(page.getByRole('article'))).toHaveCount(0);

  // On phones the filters fold away under one line.
  const fold = page.locator('details').filter({ hasText: t('open.filters') });
  if (await fold.count()) await fold.locator('summary').click();
  // The choice goes into the address first, so check the result rather than use check().
  const radio = page.getByRole('radio', { name: t('class.typeAnnouncements') });
  await radio.click();
  await expect(radio).toBeChecked();
  await expect(page).toHaveURL(/type=announcements/);
  // The seed's pinned announcement shows in every month; every article now is an announcement.
  await expect(page.getByRole('region', { name: t('class.pinned') })).toBeVisible();
  await expect(articles.first()).toBeVisible();
  const count = await articles.count();
  for (let i = 0; i < count; i++) await expect(chip(articles.nth(i))).toBeVisible();
});

test('課堂 and the announcement editor pass axe in both themes and fit the phone at the largest text', async ({
  userPage,
  leaderPage,
  t,
}) => {
  const screens: [Page, string, string][] = [
    [userPage, '/class', t('class.title')],
    [leaderPage, '/class', t('class.title')],
    [leaderPage, '/class/announcements/new/edit', t('announcementEditor.newTitle')],
  ];
  for (const [page, path, heading] of screens) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: heading })).toBeAttached();
    if (path === '/class') await expect(page.getByRole('article').first()).toBeVisible();
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expectNoAxeViolations(page);
    }
    await page.evaluate(() => (document.documentElement.style.fontSize = '22px'));
    await expectNoSidewaysScroll(page);
  }
});

function thisMonth() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());
}
