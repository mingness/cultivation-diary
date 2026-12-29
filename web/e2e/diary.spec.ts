/**
 * My diary, the entry view, the editor and open diaries in 課堂 (FRONTEND.md §4.2–4.4, spec §5–6). Each project
 * writes as its own seeded user, and global setup reseeds, so daily limits start fresh every run.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { deviceTimeZone, localDate } from '@diary/shared';
import { clearToday, expect, signIn, test, thisMonth, unusedUsername } from './fixtures.js';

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

// Each test writes today's entry: earlier ones for today move out of the way (D43: one a day). The @every
// checks only read, so they leave the seed alone.
test.beforeEach(async ({ user }, testInfo) => {
  if (!testInfo.tags.includes('@every')) await clearToday(user);
});

test('write and save, send to the leaders with practices, then publish changes with the earlier version kept', async ({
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
  // The list of practices (D59) is open in the page from the start. None chosen: the confirmation suggests them, with Send still in view below the list. Checked here,
  // not in a test of its own, because the student's first sends are capped at 10 a day.
  const picker = page.getByRole('region', { name: t('practice.label') });
  await expect(picker.getByLabel(t('practice.worship_buddhas'))).toBeVisible();
  await page.getByRole('radio', { name: t('audience.leaders'), exact: true }).click();
  const confirm = page.getByRole('dialog', { name: t('audience.sendTitle') });
  await confirm.getByLabel(t('practice.worship_buddhas')).check();
  await confirm.getByLabel(t('practice.bodhi_mind')).check();
  await expect(confirm.getByRole('button', { name: t('audience.send') })).toBeInViewport();
  await confirm.getByRole('button', { name: t('audience.send') }).click();
  await expect(page.getByText(t('editor.submitted'))).toBeVisible();
  await expect(page.getByRole('button', { name: t('editor.saveForLater') })).toBeDisabled();
  await expect(update).toBeDisabled();
  // Folded, the editor's own list shows just the choices.
  await picker.getByText(t('practice.label'), { exact: true }).click();
  await expect(picker.getByRole('listitem')).toHaveText([
    t('practice.worship_buddhas'),
    t('practice.bodhi_mind'),
  ]);
  await picker.getByText(t('practice.label'), { exact: true }).click();
  await picker.getByLabel(t('practice.make_offerings')).check();
  await picker.getByLabel(t('practice.transfer_merit')).check();
  // Changing them is an unpublished change like any other.
  await expect(update).toBeEnabled();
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
  await expect(item).toContainText(t('chip.visibleLeaders'));
  const practices = item.getByRole('list', { name: t('practice.label') }).getByRole('listitem');
  await expect(practices).toHaveCount(3);
  await item.getByRole('button', { name: t('practice.more', { n: 1 }) }).click();
  await expect(practices).toHaveCount(4);
  // One Diary entry a day (D43): the write button now opens this one.
  await page.getByRole('link', { name: t('diary.editToday') }).click();
  await expect(page).toHaveURL(SAVED);
  await expect(page.getByLabel(t('editor.title'))).toHaveValue(title);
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

test.describe('photos', () => {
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
  await expect(page.getByText(t('chip.visibleMe')).first()).toBeVisible();
});

/** What this device keeps for unsaved writing (D60). */
const keptOnDevice = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const request = indexedDB.open('diary-writing');
        request.onerror = () => reject(new Error('indexedDB'));
        request.onsuccess = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains('copies')) {
            db.close();
            return resolve([]);
          }
          const all = db.transaction('copies').objectStore('copies').getAll();
          all.onsuccess = () => {
            db.close();
            resolve((all.result as { body: string }[]).map((copy) => copy.body));
          };
        };
      }),
  );

test('unsaved writing stays on the device, survives a crash, and reaches the server only with Save', async ({
  userPage: page,
  t,
}) => {
  let sent = 0;
  await page.context().route('**/api/documents{,/**}', (route) => {
    if (route.request().method() !== 'GET') sent++;
    return route.continue();
  });
  await page.goto('/diary/new/edit');
  await editorBody(page).click();
  await page.keyboard.type('Before the crash.');
  await expect(page.getByText(t('status.onDevice'))).toBeVisible();
  expect(await keptOnDevice(page)).toEqual(['<p>Before the crash.</p>']);

  // The phone dies: the page goes without a chance to save.
  const next = await page.context().newPage();
  await page.close({ runBeforeUnload: false });

  // Signing out would delete it, so it asks.
  await next.goto('/me');
  await next.getByRole('button', { name: t('account.logout'), exact: true }).click();
  const signOut = next.getByRole('dialog', { name: t('copy.logoutTitle') });
  await signOut.getByRole('button', { name: t('common.cancel') }).click();

  await next.goto('/diary/new/edit');
  await expect(editorBody(next)).toHaveText('Before the crash.');
  await expect(next.getByText(t('status.onDevice'))).toBeVisible();
  expect(sent).toBe(0);
  await next.getByRole('button', { name: t('editor.save'), exact: true }).click();
  await expect(next).toHaveURL(SAVED);
  expect(sent).toBe(1);
  await expect.poll(() => keptOnDevice(next)).toEqual([]);
});

test('an entry written and saved offline uploads by itself later, and asks if a laptop changed it meanwhile', async ({
  userPage: page,
  t,
}) => {
  const save = (p: Page) => p.getByRole('button', { name: t('editor.save'), exact: true });
  const back = page.getByRole('button', { name: t('common.back') });
  await page.goto('/diary');
  const write = page.getByRole('link', { name: t('diary.write') });
  await expect(write).toBeVisible();
  // The editor's code comes from the service worker in the installed app; here it has to be loaded once.
  await write.click();
  await expect(editorBody(page)).toBeVisible();
  await back.click();

  await page.context().setOffline(true);
  await write.click();
  await editorBody(page).click();
  await page.keyboard.type('On the train.');
  await save(page).click();
  await expect(page.getByText(t('copy.queued'))).toBeVisible();
  // It is safe, so leaving doesn't ask.
  await back.click();
  await expect(page.getByRole('heading', { name: t('diary.title') })).toBeVisible();
  await page.context().setOffline(false);
  await expect(page.getByText(t('queue.saved'))).toBeVisible();
  await expect.poll(() => keptOnDevice(page)).toEqual([]);

  // The same entry on a laptop and on this phone, which loses its connection.
  await page.getByRole('link', { name: t('diary.editToday') }).click();
  await expect(editorBody(page)).toHaveText('On the train.');
  await page.context().setOffline(true);
  await editorBody(page).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Phone.');
  await save(page).click();
  await expect(page.getByText(t('copy.queued'))).toBeVisible();
  const entryUrl = page.url();
  await back.click();
  await expect(page.getByRole('heading', { name: t('diary.title') })).toBeVisible();

  const laptop = await page
    .context()
    .browser()!
    .newContext({
      baseURL: new URL(entryUrl).origin,
      storageState: await page.context().storageState(),
    });
  const desk = await laptop.newPage();
  await desk.goto(entryUrl);
  await editorBody(desk).click();
  await desk.keyboard.press('End');
  await desk.keyboard.type(' Laptop.');
  await save(desk).click();
  await expect(save(desk)).toBeDisabled();
  await laptop.close();

  // Back online nothing is replaced: the phone says so, and its writer chooses.
  await page.context().setOffline(false);
  await expect(page.getByText(t('queue.needsYou'))).toBeVisible();
  await expectNoAxeViolations(page);
  await page.getByRole('button', { name: t('queue.open'), exact: true }).click();
  const dialog = page.getByRole('dialog', { name: t('copy.title') });
  await expect(dialog).toContainText('On the train. Phone.');
  await expectNoAxeViolations(page);
  await dialog.getByRole('button', { name: t('copy.both') }).click();
  await expect(editorBody(page).locator('p')).toHaveText([
    'On the train. Laptop.',
    'On the train. Phone.',
  ]);
  await save(page).click();
  await expect(save(page)).toBeDisabled();
  await expect.poll(() => keptOnDevice(page)).toEqual([]);
});

test('writing the server refuses, for today’s entry or a newer version, is offered beside what is saved', async ({
  userPage: page,
  t,
}) => {
  const save = page.getByRole('button', { name: t('editor.save'), exact: true });
  const dialog = page.getByRole('dialog', { name: t('copy.title') });
  await page.goto('/diary/new/edit');
  await editorBody(page).click();
  await page.keyboard.type('First.');
  await save.click();
  await expect(page).toHaveURL(SAVED);
  const saved = page.url();

  // A new entry started although today's exists (on another device, say).
  await page.goto('/diary/new/edit');
  await editorBody(page).click();
  await page.keyboard.type('Elsewhere.');
  await save.click();
  await expect(page).toHaveURL(saved);
  await expect(dialog).toContainText('Elsewhere.');
  await dialog.getByRole('button', { name: t('copy.both') }).click();
  await expect(editorBody(page).locator('p')).toHaveText(['First.', 'Elsewhere.']);
  await save.click();
  await expect.poll(() => keptOnDevice(page)).toEqual([]);

  // Saved from another device while it is open here: saving here doesn't replace that either.
  const { csrfToken } = (await (await page.request.get('/api/me')).json()) as { csrfToken: string };
  const elsewhere = await page.request.put(`/api/documents/${saved.split('/').at(-2)}/draft`, {
    headers: { 'x-csrf-token': csrfToken },
    data: { title: '', body: '<p>From the laptop.</p>' },
  });
  expect(elsewhere.ok()).toBe(true);
  await editorBody(page).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' Later.');
  await save.click();
  await expect(dialog).toContainText('Later.');
  await dialog.getByRole('button', { name: t('copy.saved') }).click();
  await expect(editorBody(page)).toHaveText('From the laptop.');
  await expect(save).toBeDisabled();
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
  await expect(page.getByText(t('audience.classDone', { place: t('place.mine') }))).toBeVisible();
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

test('someone with no leader isn’t offered “my leaders”, but can still share (D53)', async ({
  page,
  adminPage,
  t,
}) => {
  const username = unusedUsername('noleader');
  const me = await (await adminPage.request.get('/api/me')).json();
  const created = await adminPage.request.post('/api/admin/users', {
    headers: { 'x-csrf-token': me.csrfToken as string },
    data: {
      username,
      // Complete, so nothing is asked for on signing in (DetailsGate).
      profile: { name: username, city: 'Sydney', phone: '+61 412 345 678', contact: 'phone' },
      credentials: { password: 'no-leader-pass' },
    },
  });
  expect(created.ok()).toBe(true);
  await page.goto('/login');
  await signIn(page, t, username, 'no-leader-pass');
  await expect(page.getByRole('heading', { name: t('diary.title') })).toBeVisible();

  await page.goto('/diary/new/edit');
  await expect(page.getByRole('radio', { name: t('audience.me'), exact: true })).toBeChecked();
  await expect(page.getByRole('radio', { name: t('audience.leaders'), exact: true })).toHaveCount(
    0,
  );
  await editorBody(page).click();
  await page.keyboard.type('To everyone');
  const everyone = page.getByRole('radio', { name: t('chip.everyone'), exact: true });
  await everyone.click();
  await page
    .getByRole('dialog', { name: t('share.confirmTitle') })
    .getByRole('button', { name: t('share.confirm') })
    .click();
  await expect(everyone).toBeChecked();
  await expect(page.getByText(t('audience.everyoneHint'))).toBeVisible();
});

test('開放日記 is just for reading, and narrows by author and by day', async ({
  userPage: page,
  t,
  user,
}) => {
  const month = thisMonth();
  const list = await (await page.request.get(`/api/documents/open?month=${month}`)).json();
  type Row = {
    id: string;
    title: string;
    postedAt: string;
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
  const day = (row: Row) => localDate(new Date(row.postedAt), deviceTimeZone());
  await page.goto(`/open?date=${day(other!)}`);
  await expect(item(other!.title)).toHaveCount(1);
  const otherDay = rows.find((d) => day(d) !== day(other!));
  if (otherDay) await expect(item(otherDay.title)).toHaveCount(0);
});

test(
  'the diary screens pass axe in both themes and fit the phone at the largest text size',
  { tag: '@every' },
  async ({ userPage: page, t }) => {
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
    // The feeds with whole entries loaded (phone-vi's student.new has written nothing: its empty diary).
    for (const path of ['/diary', '/class?type=diaries']) {
      await page.goto(path);
      await expect(
        page
          .getByRole('article')
          .or(page.getByText(t('diary.empty')))
          .first(),
      ).toBeVisible();
      await expectNoAxeViolations(page);
    }
  },
);
