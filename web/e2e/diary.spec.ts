/**
 * My diary, the entry view, the editor and open diaries in 課堂 (FRONTEND.md §4.2–4.4, spec §5–6). Each project
 * writes as its own seeded user, and global setup reseeds, so daily limits start fresh every run.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, sendToLeaders, test } from './fixtures.js';

/** The editor's address once its entry exists on the server (a new one starts at /diary/new/edit). */
const SAVED = /\/diary\/[0-9a-f-]{36}\/edit$/;

const editorBody = (page: Page) => page.locator('.ProseMirror[contenteditable="true"]');

/** A unique title, so a test finds its own entry among the seeded ones. */
const uniqueTitle = (word: string) => `${word} ${Date.now().toString(36)}`;

/** A photo far over the limits (4000×3000 of noise, which barely compresses), made in the page. */
async function bigPhoto(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 4000;
    canvas.height = 3000;
    const context = canvas.getContext('2d')!;
    const image = context.createImageData(4000, 3000);
    for (let i = 0; i < image.data.length; i++) {
      image.data[i] = i % 4 === 3 ? 255 : Math.random() * 255;
    }
    context.putImageData(image, 0, 0);
    const blob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b!), 'image/jpeg', 0.95),
    );
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
  });
  return Buffer.from(base64, 'base64');
}

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`),
  ).toEqual([]);
}

test('write and save, send to the leaders, then publish changes with the earlier version kept', async ({
  userPage: page,
  t,
}) => {
  const title = uniqueTitle('E2E');
  await page.goto('/diary');
  await page.getByRole('link', { name: t('diary.write') }).click();

  // Before it is sent there is only saving: whatever is saved is the author's alone (D37).
  const save = page.getByRole('button', { name: t('editor.save'), exact: true });
  const update = page.getByRole('button', { name: t('editor.publish') });
  await expect(save).toBeDisabled();
  await expect(update).toHaveCount(0);
  await expect(page.getByRole('radio', { name: t('audience.me') })).toBeChecked();

  await page.getByLabel(t('editor.title')).fill(title);
  await editorBody(page).click();
  await page.keyboard.type('First words.');
  await save.click();

  // The first save creates the entry and gives the editor its own address, without losing anything.
  await expect(page).toHaveURL(SAVED);
  await expect(save).toBeDisabled();
  await sendToLeaders(page, t);
  await expect(page.getByText(t('editor.submitted'))).toBeVisible();
  await expect(page.getByRole('button', { name: t('editor.saveForLater') })).toBeDisabled();
  await expect(update).toBeDisabled();
  await editorBody(page).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' More.');
  await update.click();
  await expect(update).toBeDisabled();

  await page.getByRole('button', { name: t('editor.history') }).click();
  const history = page.getByRole('dialog', { name: t('history.title') });
  await history.getByText(t('history.version', { n: 1 })).click();
  await expect(history.getByText('First words.', { exact: true })).toBeVisible();
  await history.getByRole('button', { name: t('common.close') }).click();

  await page.getByRole('button', { name: t('common.back') }).click();
  const item = page.getByRole('listitem').filter({ hasText: title });
  await item.scrollIntoViewIfNeeded();
  await expect(item).toContainText(t('chip.leaders'));
});

test('formatting survives saving and reopening exactly', async ({ userPage: page, t }) => {
  await page.goto('/diary/new/edit');
  await page.getByLabel(t('editor.title')).fill(uniqueTitle('Format'));
  await editorBody(page).click();
  await page.getByLabel(t('editor.style')).selectOption('h2');
  await expect(editorBody(page)).toBeFocused();
  await page.keyboard.type('Heading');
  await page.keyboard.press('Enter');
  await page.getByLabel(t('editor.style')).selectOption('p');
  await page.getByLabel(t('editor.font')).selectOption('kai');
  await page.getByLabel(t('editor.size')).selectOption('large');
  // A menu keeps focus until the editor takes it back.
  await expect(editorBody(page)).toBeFocused();
  await page.getByRole('button', { name: t('editor.bold') }).click();
  await page.getByRole('button', { name: t('editor.underline') }).click();
  await page.keyboard.type('Styled');
  const before = await editorBody(page).innerHTML();
  await page.getByRole('button', { name: t('editor.save'), exact: true }).click();
  await expect(page).toHaveURL(SAVED);
  await expect(page.getByRole('button', { name: t('editor.save'), exact: true })).toBeDisabled();

  await page.reload();
  await expect(editorBody(page)).toContainText('Styled');
  // The server's sanitiser kept everything the editor wrote, so reopening shows the same and isn't "changed".
  expect(await editorBody(page).innerHTML()).toBe(before);
  await expect(page.getByRole('button', { name: t('editor.save'), exact: true })).toBeDisabled();
  expect(before).toMatch(/<h2>Heading<\/h2>/);
  expect(before).toMatch(/<strong>|<u>/);
  expect(before).toContain('font-size: 1.25em');
  expect(before).toContain('Kaiti TC');
});

test.describe('photos (one project: generating them is slow)', () => {
  test.skip(({ lang, viewport }) => lang !== 'zh-Hant' || (viewport?.width ?? 0) >= 1024);

  test('writing carries on after a photo, below it, and above the first one too', async ({
    userPage: page,
  }) => {
    await page.goto('/diary/new/edit');
    const photo = await bigPhoto(page);
    await editorBody(page).click();
    await page.keyboard.type('Before');
    await page.locator('input[type=file]').setInputFiles({
      name: 'big.jpg',
      mimeType: 'image/jpeg',
      buffer: photo,
    });
    await expect(editorBody(page).locator('img')).toHaveCount(1, { timeout: 20_000 });
    // Straight after inserting, typing goes on below the photo; it never replaces it.
    await page.keyboard.type('After');
    await expect(editorBody(page).locator('img')).toHaveCount(1);
    await expect(editorBody(page).locator('p').last()).toHaveText('After');

    // Clicking below the last photo, or above a photo at the very top, also gives a line to write on.
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Delete');
    await page.locator('input[type=file]').setInputFiles({
      name: 'big.jpg',
      mimeType: 'image/jpeg',
      buffer: photo,
    });
    await expect(editorBody(page).locator('img')).toHaveCount(1, { timeout: 20_000 });
    await editorBody(page).locator('p').last().click();
    await page.keyboard.type('Below');
    await expect(editorBody(page).locator('p').last()).toHaveText('Below');
    await editorBody(page).locator('img').click();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.type('Above');
    await expect(editorBody(page).locator('img')).toHaveCount(1);
    await expect(editorBody(page).locator('p').first()).toHaveText('Above');
  });

  test('large photos are made smaller with a notice, and a third is refused', async ({
    userPage: page,
    t,
  }) => {
    await page.goto('/diary/new/edit');
    const photo = await bigPhoto(page);
    const input = page.locator('input[type=file]');
    const button = page.getByRole('button', { name: t('editor.image') });

    for (let i = 0; i < 2; i++) {
      await input.setInputFiles({ name: 'big.jpg', mimeType: 'image/jpeg', buffer: photo });
      await expect(page.getByText(/4000×3000 .* → 1600×1200/)).toBeVisible({ timeout: 20_000 });
    }
    await expect(editorBody(page).locator('img')).toHaveCount(2);
    await expect(button).toBeDisabled();
    // The count beside the button is the only explanation needed: 2/2 says why it's off.
    await expect(page.getByText(t('editor.imageCount', { n: 2, max: 2 }))).toBeAttached();

    await page.getByRole('button', { name: t('editor.save'), exact: true }).click();
    await expect(page).toHaveURL(SAVED);
    await page.reload();
    await expect(editorBody(page).locator('img')).toHaveCount(2);
  });
});

test('leaving with unsaved changes asks first, and keeping on writing loses nothing', async ({
  userPage: page,
  t,
}) => {
  await page.goto('/diary');
  await page.getByRole('link', { name: t('diary.write') }).click();
  await editorBody(page).click();
  await page.keyboard.type('Not saved yet');

  await page.getByRole('button', { name: t('common.back') }).click();
  const dialog = page.getByRole('dialog', { name: t('leave.title') });
  await dialog.getByRole('button', { name: t('leave.stay') }).click();
  await expect(dialog).toBeHidden();
  await expect(editorBody(page)).toContainText('Not saved yet');

  await page.getByRole('button', { name: t('common.back') }).click();
  await dialog.getByRole('button', { name: t('leave.save') }).click();
  await expect(page.getByRole('heading', { name: t('diary.title') })).toBeVisible();
  await expect(page.getByText(t('chip.me')).first()).toBeVisible();
});

test('over 5,000 characters sending waits, but saving still works', async ({
  userPage: page,
  t,
}) => {
  await page.goto('/diary/new/edit');
  await editorBody(page).click();
  await page.keyboard.insertText('念'.repeat(5_001));

  await expect(page.getByText(t('editor.tooLong', { max: '5,000' })).first()).toBeVisible();
  await expect(
    page.getByRole('radio', { name: t('audience.leaders'), exact: true }),
  ).toBeDisabled();
  await page.getByRole('button', { name: t('editor.save'), exact: true }).click();
  await expect(page).toHaveURL(SAVED);
  await expect(page.getByRole('button', { name: t('editor.save'), exact: true })).toBeDisabled();
});

test('who can read it is the author’s choice: the class after a confirmation, and back to only me', async ({
  userPage: page,
  t,
}) => {
  await page.goto('/diary/new/edit');
  await editorBody(page).click();
  await page.keyboard.type('To share');
  const radio = (key: 'audience.me' | 'audience.leaders' | 'audience.class') =>
    page.getByRole('radio', { name: t(key), exact: true });

  // Straight to the class from a new entry: it is sent and shared in one step.
  await radio('audience.class').click();
  const dialog = page.getByRole('dialog', { name: t('share.confirmTitle') });
  await dialog.getByRole('button', { name: t('share.confirm') }).click();
  await expect(page.getByText(t('audience.classDone'))).toBeVisible();
  await expect(radio('audience.class')).toBeChecked();
  await expect(page.getByText(t('audience.classHint'))).toBeVisible();

  await radio('audience.leaders').click();
  await expect(radio('audience.leaders')).toBeChecked();
  await expect(page.getByText(t('audience.leadersHint'))).toBeVisible();

  // Nobody has commented, so it can go back to the author alone, and the editor offers plain saving again.
  await radio('audience.me').click();
  await page
    .getByRole('dialog', { name: t('audience.backTitle') })
    .getByRole('button', { name: t('audience.back') })
    .click();
  await expect(page.getByText(t('audience.backDone'))).toBeVisible();
  await expect(radio('audience.me')).toBeChecked();
  await expect(page.getByRole('button', { name: t('editor.publish') })).toHaveCount(0);
});

test('開放日記 is just for reading, and narrows by author and by day', async ({
  userPage: page,
  t,
  user,
}) => {
  const month = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());
  const list = await (await page.request.get(`/api/documents/open?month=${month}`)).json();
  type Row = {
    id: string;
    title: string;
    diaryDate: string;
    author: { id: string; username: string };
  };
  const rows = list.documents as Row[];
  const other = rows.find((d) => d.author.username !== user);
  expect(other, 'the seed has an open entry by someone else this month').toBeTruthy();

  // The old 開放日記 address still works: it lands on 課堂's shared entries.
  await page.goto(`/open?user=${other!.author.id}`);
  const articles = page.getByRole('article');
  await expect(articles.first()).toBeVisible();
  // Only that author's entries, read-only: no editing, sharing or comment counts.
  // Their entries are there, and nobody else's (other projects may open more meanwhile, so no exact count).
  const item = (title: string) => page.locator('ol > li').filter({ hasText: title });
  await expect(item(other!.title)).toHaveCount(1);
  const someoneElse = rows.find((d) => d.author.id !== other!.author.id);
  if (someoneElse) await expect(item(someoneElse.title)).toHaveCount(0);
  await expect(page.getByRole('link', { name: t('entry.edit') })).toHaveCount(0);
  await expect(page.getByRole('group', { name: t('audience.label') })).toHaveCount(0);

  // A day on the calendar narrows further; choosing it again lets go.
  await page.goto(`/open?date=${other!.diaryDate}`);
  await expect(item(other!.title)).toHaveCount(1);
  const otherDay = rows.find((d) => d.diaryDate !== other!.diaryDate);
  if (otherDay) await expect(item(otherDay.title)).toHaveCount(0);
});

test('the diary screens pass axe in both themes and fit the phone at the largest text size', async ({
  userPage: page,
  t,
}) => {
  const screens: [string, string][] = [
    ['/diary', t('diary.title')],
    ['/class?type=diaries', t('class.title')],
    ['/diary/new/edit', t('editor.newTitle')],
  ];
  for (const [path, heading] of screens) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: heading })).toBeAttached();
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expectNoAxeViolations(page);
    }
    await page.evaluate(() => (document.documentElement.style.fontSize = '22px'));
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
  // The feeds with whole entries loaded.
  for (const path of ['/diary', '/class?type=diaries']) {
    await page.goto(path);
    await expect(page.getByRole('article').first()).toBeVisible();
    await expectNoAxeViolations(page);
  }
});

test('開放日記 shows the month’s open entries in full, one after another', async ({
  userPage: page,
  t,
}) => {
  await page.goto('/class?type=diaries');
  const articles = page.getByRole('article');
  await expect(articles.first()).toBeVisible();
  await expect(
    articles
      .first()
      .getByRole('button', { name: t('translate.button') })
      .first(),
  ).toBeVisible();
  await expect(page.getByText(t('reading.end'))).toBeAttached();
});

test('a new comment is marked 新 the first time the feed shows it, and not after', async ({
  userPage: page,
  leaderPage,
  t,
}) => {
  // The student submits; the leader comments, both through the API.
  const csrf = async (p: Page) =>
    (await (await p.request.get('/api/me')).json()).csrfToken as string;
  const title = uniqueTitle('Seen');
  const body = '<p>今天念佛。</p>';
  const mine = { 'x-csrf-token': await csrf(page) };
  const { id } = await (
    await page.request.post('/api/documents', { headers: mine, data: { title, body } })
  ).json();
  await page.request.post(`/api/documents/${id}/submit`, { headers: mine, data: { title, body } });
  const comment = await leaderPage.request.put(`/api/documents/${id}/comments/mine`, {
    headers: { 'x-csrf-token': await csrf(leaderPage) },
    data: { body: '<p>Good.</p>', state: 'submitted' },
  });
  expect(comment.ok()).toBe(true);

  await page.goto('/diary');
  const item = page.getByRole('listitem').filter({ hasText: title });
  await item.scrollIntoViewIfNeeded();
  await expect(item.getByText(t('entry.newComment'), { exact: true })).toBeVisible();

  // Shown once, so seen: no longer new.
  await page.reload();
  await item.scrollIntoViewIfNeeded();
  await expect(item.getByRole('article')).toBeVisible();
  await expect(item.getByText(t('entry.newComment'), { exact: true })).toHaveCount(0);
});
