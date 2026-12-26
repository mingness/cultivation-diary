/**
 * End-to-end tests (engineering standards §12.5): the built app against its own Docker stack, at a phone and
 * a desktop width, in each language. Runs before each push
 * (lefthook.yml) and by hand. See e2e/README.md.
 */
import { defineConfig, devices } from '@playwright/test';
import type { E2eOptions } from './e2e/fixtures.js';
import { stackAddresses } from './e2e/stack.js';

// Always the tests' own stack (e2e/stack.ts), which global setup starts and reseeds.
const { baseURL } = stackAddresses();
const phone = { ...devices['Pixel 7'], viewport: { width: 360, height: 740 } };
const desktop = { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } };

export default defineConfig<E2eOptions>({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  // The server's per-IP sign-in limits are real here, so keep the pace modest.
  workers: 2,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // A fake microphone (a steady tone), allowed without a prompt, for the voice-note recorder (D35).
    launchOptions: {
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
    },
  },
  // Behaviour (what a user does and what the app then does) runs once, in phone-en: English is the default
  // language and phones the main device, and the rules behind it are proven in the unit and integration
  // tests. What changes with the language or the screen (accessibility, layout at the largest text, fonts)
  // is tagged @every and runs in every project. Each project signs in as its own seeded user.
  projects: [
    {
      name: 'phone-en',
      // One test at a time: they all write as the same student and leader, so two at once would race for
      // the same day's entry (D43). The @every projects use the other worker meanwhile.
      workers: 1,
      use: { ...phone, lang: 'en', user: 'student.shared', leader: 'leader.reviewer' },
    },
    {
      name: 'phone-zh',
      grep: /@every/,
      use: { ...phone, lang: 'zh-Hant', user: 'student.full', leader: 'leader.voice' },
    },
    {
      name: 'desktop-zh',
      grep: /@every/,
      use: { ...desktop, lang: 'zh-Hant', user: 'student.commented', leader: 'leader.voice' },
    },
    {
      name: 'desktop-en',
      grep: /@every/,
      use: { ...desktop, lang: 'en', user: 'student.daily', leader: 'leader.reviewer' },
    },
    // Vietnamese runs longest, so it gets the narrow screen (D34).
    {
      name: 'phone-vi',
      grep: /@every/,
      use: { ...phone, lang: 'vi', user: 'student.new', leader: 'leader.voice' },
    },
  ],
});
