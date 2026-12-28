# End-to-end tests

**Run before each push** by the pre-push hook in `lefthook.yml`, when the push changes the app (since
2026-12-26; they were part of CI before). A failure stops the push. To skip them once:
`LEFTHOOK_EXCLUDE=e2e git push`; run them before merging to `main` or deploying in that case.

To run them on a clean machine, start the "End-to-end tests" workflow (`.github/workflows/e2e.yml`) from
GitHub's Actions tab. On failure it keeps the Playwright report and traces as the `playwright-report` artifact.

Playwright drives the built web app in a browser at 360 px and 1280 px, in each language (five projects; Vietnamese at 360 px only; see
`../playwright.config.ts`). Each project signs in as its own seeded user.

**What runs where (2026-12-10).** Behaviour (what a user does and what the app then does) runs once, in
`phone-en`, one test at a time: those tests all write as the same student and leader. The rules behind
them are proven in the unit and integration tests, so an e2e test checks the screen and its wiring, not the
rule again. What changes with the language or the screen (axe in both themes, the largest text, fonts) is
tagged `@every` and runs in every project. Before adding a test, check that only a browser could catch its
bug.

**One entry a day (D43).** A test that writes today's entry first calls `clearToday(user)` (fixtures), which
moves that user's entries for today to dates in 2001; `diary.spec` and `voice.spec` do it in `beforeEach`.
`classmatePage` signs in a second student, for what a classmate does (comments, D44).

## Their own stack

The tests never touch the development stack. They run against a separate Compose project,
`cultivation-diary-e2e`, with its own database and the ports in `stack.env` (app on http://localhost:8081).
Global setup, on every run:

1. builds and starts that stack, recreating the server so its per-IP limits start fresh;
2. wipes and reseeds its database, keeping the admins' new authenticator keys in `.auth/seed.json`;
3. signs each project's user in once and saves the session in `.auth/`, so tests needn't use the form.

The stack keeps running afterwards so the next run starts faster.

## Running

```sh
npx playwright install chromium   # once
npm run test:e2e                  # about 5 min, including the stack
npm run e2e:down                  # remove the test stack and its data when you're done
```

Needs `.env` from `npm run dev:setup` (it reads `POSTGRES_PASSWORD` and relies on `CAPTCHA_FIXED=true`). Emailed codes are always 123456 here (`stack.env`).

Chromium starts with a fake microphone (a steady tone, allowed without a prompt; `launchOptions` in
`../playwright.config.ts`), so `voice.spec.ts` records real voice notes (MP3, as in every browser).

## Limits

The server's per-IP limits are real: 200 CAPTCHAs and 20 sign-ins a minute, and 5 forgot-password requests
an hour. They reset with each run; behaviour tests run in one project only, which keeps
within them.
