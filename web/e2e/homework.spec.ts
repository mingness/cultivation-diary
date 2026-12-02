/**
 * Homework (D41, FRONTEND.md §4.9): a TA sets it; a student finds it in My notes and answers it with an entry
 * the class admins read. The seeded TA serves every project and may publish 10 a day, so each project
 * publishes one prompt a run, found by a unique title.
 */
import type { Page } from '@playwright/test';
import { expect, expectNoAxeViolations, expectNoSidewaysScroll, test } from './fixtures.js';

const editorBody = (page: Page) => page.locator('.ProseMirror[contenteditable="true"]');

async function headers(page: Page) {
  const me = await (await page.request.get('/api/me')).json();
  return { 'x-csrf-token': me.csrfToken as string };
}

/** Publishes an unpinned homework prompt as the TA, returning its id. */
async function setHomework(taPage: Page, title: string): Promise<string> {
  const res = await taPage.request.post('/api/announcements', {
    headers: await headers(taPage),
    data: { title, body: '<p>寫下一個體會。</p>', state: 'published', kind: 'homework' },
  });
  expect(res.ok()).toBe(true);
  return (await res.json()).id as string;
}

test('a student unpins homework from My notes, then answers it from Class for the class admins', async ({
  userPage: page,
  taPage,
  t,
}) => {
  const title = `Homework ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const id = await setHomework(taPage, title);

  await page.goto('/diary');
  const list = page.getByRole('region', { name: t('homework.listTitle') });
  await expect(list.getByRole('link', { name: title })).toBeVisible();
  await list.getByRole('button', { name: t('homework.unpinLabel', { title }) }).click();
  await expect(page.getByText(t('homework.unpinned'))).toBeVisible();
  await expect(page.getByRole('link', { name: title })).toHaveCount(0);

  // It stays in Class: the prompt's own page offers Respond.
  await page.goto(`/class/homework/${id}`);
  await page.getByRole('link', { name: t('homework.respond') }).click();
  await expect(page).toHaveURL(new RegExp(`/diary/new/edit\\?homework=${id}$`));
  await expect(page.getByRole('link', { name: t('homework.answering', { title }) })).toBeVisible();
  await expect(page.getByLabel(t('editor.title'))).toHaveValue(title);

  await editorBody(page).click();
  await page.keyboard.type('Ten quiet minutes each morning.');
  await page.getByRole('radio', { name: t('audience.homeworkAdmins'), exact: true }).click();
  await page
    .getByRole('dialog', { name: t('audience.sendTitleHomework') })
    .getByRole('button', { name: t('audience.send') })
    .click();
  await expect(page.getByText(t('editor.submittedHomework'))).toBeVisible();
  const responseId = /\/diary\/([0-9a-f-]{36})\/edit/.exec(page.url())?.[1];
  expect(responseId).toBeTruthy();

  await page.goto(`/class/homework/${id}`);
  await expect(page.getByText(t('homework.mineSent'))).toBeVisible();

  // The TA sees who has sent one, and reads it although it isn't shared: that reviews it.
  await taPage.goto(`/class/homework/${id}`);
  const who = taPage.getByRole('region', { name: t('homework.whoTitle') });
  await expect(who.getByText(t('homework.state.sent'), { exact: true }).first()).toBeVisible();
  const responses = taPage.getByRole('region', { name: t('homework.responsesTitle') });
  // Responses load as they come near the screen; this prompt has just the one.
  await responses.getByRole('listitem').first().scrollIntoViewIfNeeded();
  await expect(responses.getByText('Ten quiet minutes each morning.')).toBeVisible();

  // The student sees that it was reviewed, not by whom.
  await page.reload();
  await expect(page.getByText(t('homework.mineReviewed'))).toBeVisible();
  expect(responseId).toBeTruthy();
});

test('the homework screens pass axe in both themes and fit the phone at the largest text', async ({
  userPage: page,
  taPage,
  t,
}) => {
  // The seeded TA's prompt, whatever this project's student has done with it.
  const month = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());
  const list = await (await page.request.get(`/api/announcements?month=${month}`)).json();
  const seeded = (list.pinned as { id: string; kind: string }[]).find((a) => a.kind === 'homework');
  expect(seeded).toBeTruthy();

  const screens: [Page, string, string][] = [
    [page, '/diary', t('diary.title')],
    [page, `/class/homework/${seeded!.id}`, t('homework.sharedTitle')],
    [page, `/diary/new/edit?homework=${seeded!.id}`, t('editor.newTitle')],
    // What class admins see of a prompt: who has responded, and the responses.
    [taPage, `/class/homework/${seeded!.id}`, t('homework.whoTitle')],
  ];
  for (const [page, path, heading] of screens) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: heading })).toBeAttached();
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expectNoAxeViolations(page);
    }
    await page.evaluate(() => (document.documentElement.style.fontSize = '22px'));
    await expectNoSidewaysScroll(page);
  }
});
