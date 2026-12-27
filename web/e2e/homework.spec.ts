/**
 * Homework (D41, FRONTEND.md §4.9): a TA sets it; a student finds it in Class's To do (D42) and answers it
 * with an entry the class admins read. The seeded TA serves every project and may publish 10 a day, so each
 * project publishes one prompt a run, found by a unique title.
 */
import type { Page } from '@playwright/test';
import {
  classIdOf,
  expect,
  expectNoAxeViolations,
  expectNoSidewaysScroll,
  test,
  thisMonth,
} from './fixtures.js';

const editorBody = (page: Page) => page.locator('.ProseMirror[contenteditable="true"]');

async function headers(page: Page) {
  const me = await (await page.request.get('/api/me')).json();
  return { 'x-csrf-token': me.csrfToken as string };
}

/** Publishes an unpinned homework prompt as the TA, returning its id. */
async function setHomework(taPage: Page, title: string): Promise<string> {
  const res = await taPage.request.post('/api/announcements', {
    headers: await headers(taPage),
    data: {
      title,
      body: '<p>寫下一個體會。</p>',
      state: 'published',
      kind: 'homework',
      classId: await classIdOf(taPage),
    },
  });
  expect(res.ok()).toBe(true);
  return (await res.json()).id as string;
}

test('a student finds homework in To do, hides it, answers it privately, then for the class admins', async ({
  userPage: page,
  taPage,
  t,
}) => {
  const title = `Homework ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const id = await setHomework(taPage, title);

  // Until answered or hidden it shows in To do alone: not in the feed, and not in the Diary at all.
  await page.goto('/class');
  const todo = page.getByRole('region', { name: t('class.todo') });
  await expect(todo.getByRole('link', { name: title })).toBeVisible();
  await expect(page.getByRole('heading', { name: title })).toHaveCount(0);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expectNoAxeViolations(page);
  }
  await page.goto('/diary');
  await expect(page.getByText(title)).toHaveCount(0);

  await page.goto('/class');
  await todo.getByRole('button', { name: t('homework.hideLabel', { title }) }).click();
  await expect(page.getByText(t('homework.hidden'))).toBeVisible();
  await expect(todo.getByRole('link', { name: title })).toHaveCount(0);
  // Hidden, it is back in its place: this month's feed.
  await expect(page.getByRole('heading', { name: title })).toBeAttached();

  // It stays in Class: the prompt's own page offers Respond.
  await page.goto(`/class/homework/${id}`);
  await page.getByRole('link', { name: t('homework.respond') }).click();
  // The editor stays in Class, with the prompt above it (D48): what was asked, without going back.
  await expect(page).toHaveURL(new RegExp(`/class/write/new\\?homework=${id}$`));
  await expect(page.locator('summary').filter({ hasText: title })).toBeVisible();
  await expect(page.getByText('寫下一個體會。')).toBeVisible();
  // A response has no title of its own: it carries the prompt's.
  await expect(page.getByLabel(t('editor.title'))).toHaveCount(0);

  // Saved for me alone, it is an answer, not a draft: Save goes back to the prompt with my response first.
  await editorBody(page).click();
  await page.keyboard.type('Ten quiet minutes each morning.');
  await page.getByRole('button', { name: t('editor.save'), exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/class/homework/${id}$`));
  await expect(page.getByText(t('homework.savedMe'))).toBeVisible();
  const mine = page.getByRole('region', { name: t('homework.mineTitle') });
  await expect(mine.getByText('Ten quiet minutes each morning.')).toBeVisible();
  await expect(mine.getByText(t('audience.me'), { exact: true })).toBeVisible();

  // Then sent to the class admins from the editor; the prompt says who can read it, not "sent".
  await mine.getByRole('link', { name: t('entry.edit') }).click();
  await page.getByRole('radio', { name: t('audience.homeworkAdmins'), exact: true }).click();
  await page
    .getByRole('dialog', { name: t('audience.sendTitleHomework') })
    .getByRole('button', { name: t('audience.send') })
    .click();
  await expect(page.getByText(t('editor.submittedHomework'))).toBeVisible();
  await page.getByRole('button', { name: t('common.back') }).click();
  await expect(page).toHaveURL(new RegExp(`/class/homework/${id}$`));
  await expect(mine.getByText(t('audience.homeworkAdmins'), { exact: true })).toBeVisible();

  // The TA reads it although it isn't shared, and that reviews it.
  await taPage.goto(`/class/homework/${id}`);
  const who = taPage.getByRole('region', { name: t('homework.whoTitle') });
  const responses = taPage.getByRole('region', { name: t('homework.responsesTitle') });
  // Responses load as they come near the screen; this prompt has just the one.
  await responses.getByRole('listitem').first().scrollIntoViewIfNeeded();
  await expect(responses.getByText('Ten quiet minutes each morning.')).toBeVisible();
  // Not checked as Responded first: it may load, and so be reviewed, before anyone could see that.
  await expect(who.getByText(t('homework.reviewed'), { exact: true })).toBeVisible();

  // Being read isn't shown to the student (D48): just who can read it.
  await page.reload();
  await expect(mine.getByText(t('audience.homeworkAdmins'), { exact: true })).toBeVisible();
  await expect(page.getByText(t('homework.reviewed'))).toHaveCount(0);

  // The Diary shows the response only under All my writing.
  await page.goto('/diary');
  await expect(page.getByRole('heading', { name: title })).toHaveCount(0);
  await page.getByRole('radio', { name: t('diary.showAll'), exact: true }).click();
  await expect(page).toHaveURL(/show=all/);
  await expect(page.getByRole('heading', { name: title })).toBeAttached();
});

test(
  'the homework screens pass axe in both themes and fit the phone at the largest text',
  { tag: '@every' },
  async ({ userPage: page, taPage, t }) => {
    // The seeded TA's prompt, whatever this project's student has done with it.
    const month = thisMonth();
    const sunday = await classIdOf(page);
    const list = await (
      await page.request.get(`/api/announcements?month=${month}&classId=${sunday}`)
    ).json();
    const seeded = (list.pinned as { id: string; kind: string }[]).find(
      (a) => a.kind === 'homework',
    );
    expect(seeded).toBeTruthy();

    const screens: [Page, string, string][] = [
      [page, '/diary', t('diary.title')],
      [page, `/class/homework/${seeded!.id}`, t('homework.sharedTitle')],
      [page, `/class/write/new?homework=${seeded!.id}`, t('editor.newTitle')],
      // What class admins see of a prompt: who has responded, and the responses.
      [taPage, `/class/homework/${seeded!.id}`, t('homework.whoTitle')],
    ];
    for (const [page, path, heading] of screens) {
      await page.goto(path);
      // Exact: "Shared responses" is also part of the empty list's "No shared responses yet".
      await expect(page.getByRole('heading', { name: heading, exact: true })).toBeAttached();
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await expectNoAxeViolations(page);
      }
      await page.evaluate(() => (document.documentElement.style.fontSize = '22px'));
      await expectNoSidewaysScroll(page);
    }
  },
);
