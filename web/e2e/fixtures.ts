/**
 * Shared test setup: each project's language and seeded user, the app's own string table (so tests read
 * the words a user sees in any language), and sign-in helpers.
 */
import { deviceTimeZone, localDate } from '@diary/shared';
import AxeBuilder from '@axe-core/playwright';
import { existsSync, readFileSync } from 'node:fs';
import { test as base, expect, type Browser, type Page } from '@playwright/test';
import pg from 'pg';
import { en } from '../src/i18n/en.js';
import {
  format,
  type Lang,
  type MessageKey,
  type Messages,
  type Vars,
} from '../src/i18n/messages.js';
import { vi } from '../src/i18n/vi.js';
import { zhHans } from '../src/i18n/zh-Hans.js';
import { zhHant } from '../src/i18n/zh-Hant.js';
import { stackAddresses } from './stack.js';

export { expect };

export interface E2eOptions {
  lang: Lang;
  /** The seeded user this project signs in as (all seeded passwords are SEED_PASSWORD). */
  user: string;
  /** The seeded course leader this project signs in as. */
  leader: string;
  /** Whether the phone's install suggestion may appear (it would get in the way of other tests). */
  suggestInstall: boolean;
}

export const SEED_PASSWORD = 'password123';

/** The month the app opens on: the device's local month. The browser runs on this machine, in its zone. */
export function thisMonth(): string {
  return localDate(new Date(), deviceTimeZone()).slice(0, 7);
}
/**
 * Makes room for today's entries (D43: one Diary entry and one Class entry a day), so a test can write one
 * however many earlier tests did: moves the user's entries dated today (their own day, from 04:00 in their
 * zone) to days of their own in 2001, which no month a test opens shows. Homework responses never count.
 */
export async function clearToday(username: string): Promise<void> {
  const client = new pg.Client({ connectionString: stackAddresses().databaseUrl });
  await client.connect();
  try {
    await client.query(
      `WITH me AS (SELECT id, coalesce(time_zone, 'UTC') AS tz FROM users WHERE username = $1),
            todays AS (
              SELECT d.id, row_number() OVER (ORDER BY d.created_at) AS n FROM documents d, me
               WHERE d.owner_id = me.id AND d.origin <> 'homework'
                 AND d.diary_date = ((now() AT TIME ZONE me.tz) - interval '4 hours')::date),
            oldest AS (
              SELECT coalesce(min(diary_date), date '2001-12-31') AS day FROM documents, me
               WHERE owner_id = me.id AND diary_date < date '2002-01-01')
       UPDATE documents SET diary_date = (SELECT day FROM oldest) - todays.n::int,
              -- Lists go by when an entry was posted or started, so those move back too.
              created_at = created_at
                - (diary_date - ((SELECT day FROM oldest) - todays.n::int)) * interval '1 day',
              first_submitted_at = first_submitted_at
                - (diary_date - ((SELECT day FROM oldest) - todays.n::int)) * interval '1 day'
         FROM todays WHERE documents.id = todays.id`,
      [username],
    );
  } finally {
    await client.end();
  }
}

/**
 * A seeded class's ID as the page's user sees it (D53). Everyone in the seed is in the Sunday class; some, such as
 * `leader.reviewer` and `ta.helper`, are in the Weekday class too, so their API calls must say which.
 */
export async function classIdOf(page: Page, name = 'Sunday class'): Promise<string> {
  const me = await (await page.request.get('/api/me')).json();
  const found = (me.classes as { id: string; name: string }[]).find((c) => c.name === name);
  if (!found) throw new Error(`Not in ${name}`);
  return found.id;
}

/** With CAPTCHA_FIXED=true (the dev and CI default) every CAPTCHA asks 1 + 2. */
export const CAPTCHA_ANSWER = '3';
export const AUTH_DIR = new URL('./.auth/', import.meta.url);

export function storageStateFor(user: string): string {
  return new URL(`${user}.json`, AUTH_DIR).pathname;
}

/** Facts from the seed run in global setup, such as the admins' authenticator keys. */
export function seedInfo(): { totpKeys: Record<string, string> } {
  const file = new URL('seed.json', AUTH_DIR);
  if (!existsSync(file)) throw new Error('global setup did not record the seed');
  return JSON.parse(readFileSync(file, 'utf8')) as { totpKeys: Record<string, string> };
}

export interface Fixtures {
  t: (key: MessageKey, vars?: Vars) => string;
  /** A page already signed in as the project's user. */
  userPage: Page;
  /** A page already signed in as the project's course leader. */
  leaderPage: Page;
  /** A page already signed in as a SYS_ADMIN (shared by every project). */
  adminPage: Page;
  /** A page already signed in as the seeded TA (D41; shared by every project). */
  taPage: Page;
  /**
   * A page signed in as another student of the class (`student.daily`, desktop-en's user, whose session
   * global setup saves), for what a classmate does: reading a shared entry and commenting on it (D44).
   */
  classmatePage: Page;
}

export const test = base.extend<E2eOptions & Fixtures>({
  lang: ['zh-Hant', { option: true }],
  user: ['student.full', { option: true }],
  leader: ['leader.voice', { option: true }],
  suggestInstall: [false, { option: true }],

  page: async ({ page, lang, suggestInstall }, use) => {
    await page.addInitScript(setUp, { lang, suggestInstall });
    await use(page);
  },

  t: async ({ lang }, use) => {
    const tables: Record<Lang, Messages> = { 'zh-Hant': zhHant, 'zh-Hans': zhHans, en, vi };
    const messages = tables[lang];
    await use((key, vars) => format(messages, key, vars));
  },

  userPage: async ({ browser, lang, user, suggestInstall }, use) => {
    const page = await signedInPage(browser, { lang, suggestInstall }, user);
    await use(page);
    await page.context().close();
  },

  leaderPage: async ({ browser, lang, leader, suggestInstall }, use) => {
    const page = await signedInPage(browser, { lang, suggestInstall }, leader);
    await use(page);
    await page.context().close();
  },

  taPage: async ({ browser, lang, suggestInstall }, use) => {
    // Matches SESSION_TA in global-setup.ts.
    const page = await signedInPage(browser, { lang, suggestInstall }, 'ta.helper');
    await use(page);
    await page.context().close();
  },

  classmatePage: async ({ browser, lang, suggestInstall }, use) => {
    const page = await signedInPage(browser, { lang, suggestInstall }, 'student.daily');
    await use(page);
    await page.context().close();
  },

  adminPage: async ({ browser, lang, suggestInstall }, use) => {
    // Matches SESSION_ADMIN in global-setup.ts.
    const page = await signedInPage(browser, { lang, suggestInstall }, 'admin.backup');
    await use(page);
    await page.context().close();
  },
});

interface PageSetUp {
  lang: Lang;
  suggestInstall: boolean;
}

/** Runs in the page before the app: the project's language unless the test has switched it (the toggle
 * writes the same key), and the install suggestion out of the way unless the test is about it. */
function setUp({ lang, suggestInstall }: PageSetUp) {
  if (!localStorage.getItem('diary.lang')) localStorage.setItem('diary.lang', lang);
  if (!suggestInstall) localStorage.setItem('diary.installDismissed', 'true');
}

/** A new browser context with a session saved by global setup, in the project's language. */
async function signedInPage(browser: Browser, setup: PageSetUp, username: string): Promise<Page> {
  const context = await browser.newContext({ storageState: storageStateFor(username) });
  await context.addInitScript(setUp, setup);
  return context.newPage();
}

/** With EMAIL_CODE_FIXED=true (e2e/stack.env) every emailed code is this. */
export const EMAIL_CODE = '123456';

/** The first step of signing in: an email leads to the code, a username to the password. */
export async function startSignIn(page: Page, t: Fixtures['t'], login: string): Promise<void> {
  await page.getByLabel(t('auth.emailOrUsername')).fill(login);
  await page.getByLabel(t('auth.captchaAnswer')).fill(CAPTCHA_ANSWER);
  await page.getByRole('button', { name: t('auth.continue'), exact: true }).click();
}

/** Signs in with a username and password, through both steps. */
export async function signIn(
  page: Page,
  t: Fixtures['t'],
  username: string,
  password = SEED_PASSWORD,
): Promise<void> {
  await startSignIn(page, t, username);
  await page.getByLabel(t('auth.passwordOrCode'), { exact: true }).fill(password);
  await page.getByRole('button', { name: t('auth.login'), exact: true }).click();
}

/** An optional text field, whose accessible name is its label followed by "(optional)". */
export function optionalField(page: Page, label: string) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return page.getByRole('textbox', { name: new RegExp(`^${escaped}（`) });
}

/** A username no account has, unique per call, so failures never throttle a real account. */
export function unusedUsername(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
}

/** Fails with every axe violation on the page, by rule and element. */
export async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  expect(
    results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`),
  ).toEqual([]);
}

/** Fails if the page is wider than the screen (FRONTEND.md §1: 360 px and 22 px text). */
export async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

/**
 * Sends the entry on screen to the leaders (D37): the 誰可以閱讀 choice, then its confirmation. `asLeader`: the
 * author is a leader, whose choice reads 其他導師.
 */
export async function sendToLeaders(page: Page, t: Fixtures['t'], asLeader = false) {
  await page
    .getByRole('radio', {
      name: t(asLeader ? 'audience.otherLeaders' : 'audience.leaders'),
      exact: true,
    })
    .click();
  await page
    .getByRole('dialog', { name: t(asLeader ? 'audience.sendTitleLeader' : 'audience.sendTitle') })
    .getByRole('button', { name: t('audience.send') })
    .click();
}
