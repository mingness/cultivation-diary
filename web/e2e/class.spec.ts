/**
 * 課堂 (FRONTEND.md §4.9, spec §6.7): leaders' announcements beside the shared entries, the reply thread and
 * the unread badge. Leaders are shared by two or three projects, so every test works on an announcement it
 * created itself, found by a unique title. Each project publishes two a run (admin.spec one more, in one
 * project), so the three projects sharing a leader stay inside the cap of 10 a day.
 */
import { EVERYONE_CLASS_ID } from '@diary/shared';
import type { Page } from '@playwright/test';
import {
  classIdOf,
  clearToday,
  expect,
  expectNoAxeViolations,
  expectNoSidewaysScroll,
  test,
  thisMonth,
} from './fixtures.js';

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
    data: { title, body, state: 'published', classId: await classIdOf(leaderPage) },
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
  await page.getByRole('button', { name: t('class.write'), exact: true }).click();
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
  await expect(page).toHaveURL(/\/class\?class=[0-9a-f-]{36}$/);
  await expect(page.getByText(t('announcementEditor.published'))).toBeVisible();
  const published = await card(page, title);
  await expect(published.getByText(t('announcement.chip'), { exact: true })).toBeVisible();
  await expect(published.getByText('Bring your own cushion.')).toBeVisible();
  // Leaders see how many have read it, never who.
  await expect(published.getByText(/\d+\s*\/\s*\d+|\d+ of \d+/)).toBeVisible();
  await expect(drafts.getByRole('link', { name: title })).toHaveCount(0);
});

test('an unsaved announcement is kept on the device, choices and all, until it is discarded', async ({
  leaderPage: page,
  t,
}) => {
  const address = `/class/announcements/new/edit?class=${await classIdOf(page)}`;
  await page.goto(address);
  await page.getByLabel(t('editor.title')).fill('Half an announcement');
  await page.getByRole('checkbox', { name: t('announcementEditor.pin') }).check();
  await editorBody(page).click();
  await page.keyboard.type('More to come');
  await expect(page.getByText(t('status.onDevice'))).toBeVisible();

  // The app is closed and opened again; left open, this page would go on keeping its writing.
  const next = await page.context().newPage();
  await page.close({ runBeforeUnload: false });
  await next.goto(address);
  await expect(next.getByLabel(t('editor.title'))).toHaveValue('Half an announcement');
  await expect(editorBody(next)).toHaveText('More to come');
  await expect(next.getByRole('checkbox', { name: t('announcementEditor.pin') })).toBeChecked();
  await next.getByRole('button', { name: t('common.back') }).click();
  await next
    .getByRole('dialog', { name: t('leave.title') })
    .getByRole('button', { name: t('leave.discard') })
    .click();
  await next.goto(address);
  await expect(next.getByLabel(t('editor.title'))).toHaveValue('');
  await next.close();
});

test('+ Write offers a class admin homework, ready ticked and pinned, and passes axe', async ({
  taPage: page,
  t,
}) => {
  await page.goto('/class');
  await page.getByRole('button', { name: t('class.write'), exact: true }).click();
  const choices = page.getByRole('dialog', { name: t('class.writeTitle') });
  // Announcement and Homework open their editor; Entry asks which entry is today's first (D43).
  await expect(choices.getByRole('link')).toHaveCount(2);
  await expect(
    choices.getByRole('button', { name: new RegExp(t('class.writeEntryHint')) }),
  ).toBeVisible();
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

test('a student posts today’s entry from Class, and + Write then opens it as Today’s entry', async ({
  userPage: page,
  user,
  t,
}) => {
  await clearToday(user);
  // In one class, so it goes unnamed.
  const place = t('place.mine');
  await page.goto('/class');
  await page.getByRole('button', { name: t('class.write'), exact: true }).click();
  // The editor opens inside Class (D48), so Back and the tab stay there.
  await expect(page).toHaveURL(/\/class\/write\/new\?class=/);
  // Written for the class (D43): no who-can-read choice, only Post to class.
  await expect(page.getByRole('radio', { name: t('audience.me'), exact: true })).toHaveCount(0);
  await editorBody(page).click();
  await page.keyboard.type('Written in Class.');
  await page.getByRole('button', { name: t('post.button', { place }) }).click();
  await page
    .getByRole('dialog', { name: t('post.confirmTitle', { place }) })
    .getByRole('button', { name: t('post.button', { place }) })
    .click();
  await expect(page.getByText(t('post.posted', { place }))).toBeVisible();
  await expect(page).toHaveURL(/\/class\/write\/[0-9a-f-]{36}$/);
  const address = page.url();
  // Back goes to Class, even though the first save changed the address.
  await page.getByRole('button', { name: t('common.back'), exact: true }).click();
  await expect(page).toHaveURL(/\/class$/);
  await page.getByRole('button', { name: t('diary.today') }).click();
  await expect(page).toHaveURL(new RegExp(`${new URL(address).pathname}$`));
  await expect(editorBody(page)).toContainText('Written in Class.');

  // The Diary shows it only under All my writing (D42).
  // (Loaded under All my writing first, so its absence afterwards isn't just a list still loading.)
  await page.goto('/diary?show=all');
  await expect(page.getByText('Written in Class.')).toBeVisible();
  await page.getByRole('radio', { name: t('diary.showEntries'), exact: true }).click();
  await expect(page.getByText('Written in Class.')).toHaveCount(0);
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

  // The title folds the description and replies away, and stays that way on the next visit.
  const titleButton = announcement.getByRole('button', { name: title });
  await titleButton.click();
  await expect(announcement.getByText('週六上午共修。')).toBeHidden();
  await page.reload();
  await card(page, title);
  await expect(titleButton).toHaveAttribute('aria-expanded', 'false');
  await expect(announcement.getByText('週六上午共修。')).toBeHidden();
  await titleButton.click();
  await expect(announcement.getByText('週六上午共修。')).toBeVisible();

  // Replies are folded to one line until opened (D48).
  await announcement.getByText(t('reply.none')).click();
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

test('Everyone is a tab of its own: its posts stay there, and it has no homework (D53)', async ({
  leaderPage: page,
  t,
}) => {
  await page.goto('/class');
  const tabs = page.getByRole('navigation', { name: t('class.tabs') });
  await expect(tabs.getByRole('link')).toHaveText([
    /^Sunday class/,
    /^Weekday class/,
    /^Everyone/,
    /^Archive/,
  ]);
  await tabs.getByRole('link', { name: t('class.everyone') }).click();
  await expect(page.getByRole('heading', { name: 'Xin chào mọi người' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'First evening' })).toHaveCount(0);
  // The row of tabs is wider than the phone, and scrolls to the open one.
  await expect(tabs.getByRole('link', { name: t('class.everyone') })).toBeInViewport({ ratio: 1 });
  await expect(page.getByText(t('chip.visibleEveryone')).first()).toBeVisible();

  await page.getByRole('button', { name: t('class.write'), exact: true }).click();
  const choices = page.getByRole('dialog', { name: t('class.writeTitle') });
  await expect(choices.getByRole('link')).toHaveCount(1);
  await choices.getByRole('link').click();
  await expect(
    page.getByText(t('announcementEditor.for', { place: t('place.everyone') })),
  ).toBeVisible();
  await expect(page.getByRole('checkbox', { name: t('announcementEditor.homework') })).toHaveCount(
    0,
  );

  // The menu comes back to the tab last open.
  await page.goto('/diary');
  await page.getByRole('link', { name: new RegExp(t('nav.class')) }).click();
  await expect(tabs.getByRole('link', { name: t('class.everyone') })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('an archived class is reached from the Archive, to read only', async ({
  userPage: page,
  user,
  t,
}) => {
  // With an entry already written today, + Write would read Today's entry (D43).
  await clearToday(user);
  await page.goto('/class');
  const tabs = page.getByRole('navigation', { name: t('class.tabs') });
  await expect(tabs.getByRole('link', { name: 'Autumn class' })).toHaveCount(0);
  await tabs.getByRole('link', { name: t('class.archive') }).click();
  await page.getByRole('link', { name: 'Autumn class' }).click();
  await expect(page.getByText(t('class.archivedNote', { name: 'Autumn class' }))).toBeVisible();
  await expect(page.getByRole('button', { name: t('class.write'), exact: true })).toHaveCount(0);
  // The menu goes back to a class still running.
  await page.goto('/class');
  await expect(page.getByRole('button', { name: t('class.write'), exact: true })).toBeVisible();
});

test(
  '課堂 and the announcement editor pass axe in both themes and fit the phone at the largest text',
  { tag: '@every' },
  async ({ userPage, leaderPage, t }) => {
    const screens: [Page, string, string][] = [
      [userPage, '/class', t('class.title')],
      [leaderPage, '/class', t('class.title')],
      [leaderPage, `/class?class=${EVERYONE_CLASS_ID}`, t('class.title')],
      [leaderPage, '/class/archive', t('class.archiveTitle')],
      [leaderPage, '/class/announcements/new/edit', t('announcementEditor.newTitle')],
    ];
    for (const [page, path, heading] of screens) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: heading, exact: true })).toBeAttached();
      if (path === '/class') await expect(page.getByRole('article').first()).toBeVisible();
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await expectNoAxeViolations(page);
      }
      await page.evaluate(() => (document.documentElement.style.fontSize = '22px'));
      await expectNoSidewaysScroll(page);
    }
  },
);
