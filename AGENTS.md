# AGENTS.md

Working notes for anyone (human or AI) changing this repo. Read `docs/project_prompt.md` (what to build),
`docs/project_prompt_engineering.md` (how), `docs/ARCHITECTURE.md` and `docs/FRONTEND.md` (the design) first.
Day-to-day workflows (sample data, testing the authenticator, recovery, phones) are in `docs/DEVELOPING.md`;
a single-server test deploy (`deploy/`) is in `docs/DEPLOY-EC2.md`, the AWS Lambda one (`infra/`) in `docs/DEPLOY-AWS.md`.
Keep this file up to date when commands, conventions or pitfalls change.

## Commands

| Task                                                   | Command                                                                                                                |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Install                                                | `npm ci` (Node version in `.nvmrc`; `fnm use` / `nvm use`)                                                             |
| First-time setup                                       | `npm run dev:setup` (writes `.env` with throwaway keys; never commit it)                                               |
| Start the database                                     | `npm run db:up`                                                                                                        |
| Run the API with reload                                | `npm run dev` (http://localhost:3000, needs the database)                                                              |
| Run the web app with reload                            | `npm run dev:web` (http://localhost:5173, forwards `/api` to `npm run dev`)                                            |
| API explorer (try every endpoint in the browser)       | http://localhost:3000/docs (OpenAPI JSON at `/docs/json`)                                                              |
| Run the whole stack in Docker                          | `docker compose up -d --wait --build` (diary on http://localhost:8080, API on :3000)                                   |
| Same, in one step (creates `.env` if missing)          | `./run.sh` (`--seed` adds sample data, wiping; `./run.sh down` stops it)                                               |
| CI's fast checks (no image build, e2e or scans)        | `npm run check`                                                                                                        |
| Format / lint / types                                  | `npm run format`, `npm run lint`, `npm run typecheck`                                                                  |
| Unit tests (no database)                               | `npm run test:unit`                                                                                                    |
| Integration tests                                      | `npm run test:integration` (needs `npm run db:up`; each file gets a fresh database)                                    |
| All tests / unit tests on save                         | `npm test`, `npm run test:watch`                                                                                       |
| Coverage report (all tests; HTML in `coverage/`)       | `npm run test:coverage`                                                                                                |
| Functional tests (live stack, real config; local only) | `npm run test:functional` after `docker compose restart server`; see `server/test/functional/README.md`                |
| End-to-end tests (browser; pre-push)                   | `npm run test:e2e` (starts and reseeds its own stack on :8081; `npm run e2e:down` removes it); see `web/e2e/README.md` |
| Sample users and entries (dev; wipes)                  | `npm run seed -- --reset` (every password is `password123`; admins' authenticator keys are printed)                    |
| Current code for a seeded admin's authenticator key    | `npm run cli -w server -- totp-code <key>` (only needed with `SKIP_TOTP=false`; dev skips the code)                    |
| First admin / recovery (production, in the container)  | `node server/dist/cli.js create-sysadmin <name>` · `set-password <name>` · `reset-totp <name>`                         |
| Check that email works                                 | `node server/dist/cli.js test-email <address>`                                                                         |
| New migration after editing `server/src/db/schema.ts`  | `npm run db:generate -w server`, then review the SQL                                                                   |
| Apply migrations now (the server also does at start)   | `npm run db:migrate` (production: `node server/dist/cli.js migrate`)                                                   |
| Regenerate the app icons (after changing the design)   | `node web/scripts/make-icons.mjs` (writes both sites' `icons/`)                                                        |
| Build the AWS packages, and check that they start      | `node infra/build.mjs --arch x64 && node infra/smoke.mjs` (deploys build for arm64: no `--arch`)                       |
| Stop the database                                      | `npm run db:down` (add `-v` to `docker compose down` to wipe data)                                                     |

## Layout

- `shared/`: zod schemas and types used by both server and web. Error codes live here.
- `server/src/`: `main.ts` (process entry), `app.ts` (builds Fastify; tests use it), `config.ts`, `db/`,
  `routes/`. Pure logic lives in `server/src/domain/` (crypto, authz, diary, count) with no HTTP or DB code;
  rules shared with the web app (e.g. 報數 input) live in `shared/src/`.
- `web/`: the React app (Vite). `src/api/` (the one fetch wrapper and the session), `src/i18n/` (every UI
  string, every language: zh-Hant, zh-Hans, en, vi), `src/components/` (shared UI), `src/screens/` (one folder per screen group),
  `src/lib/` (pure helpers), `src/styles/` (tokens). Unit tests in `web/test/`, Playwright in `web/e2e/`.
  `web/Dockerfile` builds it into nginx, which serves it on 8080 and forwards `/api` to the server. (The
  community's 報數 site is a separate app since 2026-11-16, ARCHITECTURE.md §8.11: changes to it go there.)
- `server/test/unit/` and `server/test/integration/`; helpers in `server/test/helpers/`. The test scripts also
  work from inside `server/` (`npm test`, `npm run test:unit`, …); they share the root `vitest.config.ts`.
- `infra/`: the AWS Lambda deployment (D57): CloudFormation templates and scripts. Its entry points are
  `server/src/lambda/` (`web.ts` for the API; `jobs.ts` for schedules, emails and migrations).
- `db/migrations/`: generated SQL plus `meta/_journal.json`. Append-only once shipped.

## Conventions

- **Plan first, small slices.** Follow the delivery plan in `docs/ARCHITECTURE.md` §11. Each slice ends with
  `npm run check` green and `docker compose up` working. Nothing half-built is reachable.
- **Test layers:** unit (pure logic, no I/O), integration (the app on a fresh database, with a controllable
  clock), functional (the running stack over real HTTP with its real configuration; for behaviour like per-IP
  rate limits that only means something end to end), and e2e (the web app in a browser against the running
  stack).
- **What CI runs:** format, lint, typecheck, unit and integration tests, an image build with a start-up check,
  the secret scan and the dependency audit. A behaviour worth protecting gets a unit, integration or
  e2e test. The e2e run takes several minutes, so it isn't run per slice: run it locally every few slices as a
  check. The pre-push hook also runs it when a push changes the app (`LEFTHOOK_EXCLUDE=e2e git push` skips it
  once), and `.github/workflows/e2e.yml` runs it on GitHub when started by hand. Functional tests are for the developer: run
  them locally before merging a change they cover; they are never in CI.
- **Tests ship with the code.** A bug fix starts with a failing test. Integration tests cover every role,
  allowed and denied.
- **What to test.** Unit tests pin exact input → output where the spec defines it (permission tables, 報數
  input, Beijing dates) and exercise the error paths that are hard to hit for real (tampered data, missing
  keys, bad config). Integration tests check that the pieces work together, not logic the unit tests already
  prove. Tests drive real user actions and real data flows (the app on a real database, the browser against the
  stack); a fake stands in only for an outside service (SMTP, translation) and is never what the test checks.
  Real-impact tests beat coverage numbers. After updating tests, check that each one is still needed.
  Before adding a test, name the bug only it would catch. Skip tests of Node or library behaviour,
  copies of the code's own tables, repeats of an exhaustive table's rows, and names that promise more than
  the test checks.
- **Ask before:** adding a runtime dependency, changing encryption or key handling, changing the auth flow, or
  writing a destructive migration.
- **Routes declare zod schemas** for params, body and every response (use `app.withTypeProvider<ZodTypeProvider>()`).
  That validates requests and feeds the API explorer; a route without a response schema is incomplete.
- **Auth in routes:** guard with `onRequest: requireAuth()` or `onRequest: requireCapability(...)` from
  `server/src/plugins/auth.ts` (not `preHandler`, which runs after body validation, so anonymous callers would
  get 400 instead of 401),
  and read the session with `authOf(request)`. Anything that changes data automatically needs the
  `X-CSRF-Token` header. Never trust a role or user ID sent in a request body.
- **Emailed codes** (D51) go through `services/email-codes.ts`. Asking for a sign-in code must look the same for every
  address: same answer, limits and refusals, and never wait for the email. Never log a code or an address. With
  `EMAIL_CODE_FIXED=true` (dev, e2e) every code is 123456. A test account that signs in through the page needs a city and a
  contact (`contact: 'phone'` avoids confirming an email), or `DetailsGate` asks for them first.
- **Issued codes** (spec §4.3, `services/issued-codes.ts`): an admin passes one on by hand, and it is typed as the password. Whoever
  makes one can read that diary, so change who may (`classAdminMayIssue`) only with the owner's agreement, and never log a
  code. `reset_pending` means locked by a SYS_ADMIN; Forgot password only sets `reset_requested_at`.
- **Invite links** (D55, `services/invites.ts`): the code stays after `#` in the address and in request bodies, never in a
  URL a server sees, and is never logged. Joining goes through `joinClass`, which locks the invite's row to keep its limit.
  An account made by joining has no password (`password_hash` null, `hasPassword` in `/api/me`), so never assume one.
- **More than one copy of the server** may run, and one may stop at any moment (Lambda, D57). Keep nothing in memory that must
  outlive a request: limits go through `Throttle` (`services/throttle.ts`, in the database; `take` before checking a secret,
  `reset` if it was right). Nothing may run after the answer: await it, or hand it to the jobs function as emails are
  (`Mailer.handOver`). No session-level Postgres features (`SET`, session advisory locks, `LISTEN`): the pooler breaks them.
- **Migrations only add:** on Lambda the previous version keeps running on the new schema during a deploy, and after going back.
  Remove a column in a later deploy.
- **Time and randomness** come from the context (`ctx.clock()`, `ctx.captchaQuestion()`), never `new Date()`
  inside services, so tests can control them.
- **The user's day** (D45) starts at 04:00 in the zone their device last sent: use `todayOf` from
  `server/src/services/day.ts` (or `dayOf`/`dayStart` from `shared/`), never a fixed zone. Integration tests'
  `as()` sends `X-Time-Zone: Asia/Shanghai`, so the test clock's 02:00 UTC is 10:00 on the same date; pass
  another zone as its second argument to test from elsewhere. `diary_date` is only for the
  one-a-day rule: entries are shown, ordered and grouped by `first_submitted_at` (until then `created_at`), as
  a date and time in the viewer's zone (`monthSpan`, `formatDateTime`), under the plain local date from
  midnight (`localDate`), not the 04:00 day.
- **One entry a day** (D43): a writer has one Diary entry and one Class entry per day, and the class one place
  a day; any write that could take a place calls `lockWriter` before locking the entry. An integration test
  that needs several entries from one writer calls `shiftEntriesBack(t, ownerId)` (test helpers) before each,
  or uses another writer; homework responses (`origin = 'homework'`) never count.
- **Classes and Everyone** (D53, `docs/ARCHITECTURE.md` §8.20): a role belongs to a class. On the server ask `isAdminIn` /
  `roleIn` (`policy.ts`) about the class concerned, get a request's class from `classFor` (`classToPostIn` when
  it posts something new: an archived class refuses) and an entry's facts from
  `loadFacts` (`services/classes.ts`); `actor.role` is only the highest role in any class. In the web app use
  `useRuns(classId)` and name classes with `usePlaceNames` (`screens/class/places.ts`), never `me.role`. Everyone has
  no member rows. Tests that need an `Actor` use `actorOf(t, id)`. Seeded users in two classes must send `classId`.
- **SYS_ADMIN is not a class role** (D50): the database keeps `is_sys_admin` beside `role` (`highestRole` in the
  code, never SYS_ADMIN). It is a switch on top of the class role: ask `isSysAdmin` about management and the class role
  about everything else, in the server (`Actor`) and the web app (`me`). It must never widen what someone reads.
  `role` in API answers and `accountRole` merge the two for apps installed before slice 49; don't use them for permissions.
- **Installed apps can be old:** a new request field must be optional to the server, and leaving it out must keep
  what is saved, never clear it.
- **Errors:** always `{code, message, requestId}`. Codes come from `ErrorCode` in `shared/`; the web app
  translates them. Never put stack traces or secrets in responses. Throw `HttpError` for anything the client
  should understand (even a 5xx such as 504); any other error becomes a generic `internal_error`.
- **Logging:** structured, via `request.log` / `app.log`. Never log passwords, tokens, keys, diary content,
  comments or profile fields; the redaction list in `server/src/logging.ts` is a backstop, not permission.
- **Diary content** is only handled in `server/src/services/diary/`: bodies go through `inspectBody` (sanitise +
  measure) before anything else, are sealed with the entry's DEK and the matching `fieldAad` label, and are
  never logged. Caps come from `shared/src/limits.ts`; the levels that only warn a SYS_ADMIN from
  `shared/src/warning-levels.ts`. Limits exist to spot misuse, keep leaders' reading load manageable and keep
  entries lean; keep all three in mind when changing one.
- **Editor schema = sanitiser allowlist.** `web/src/screens/diary/schema.ts` (Tiptap) and
  `server/src/domain/diary/sanitize.ts` must allow exactly the same tags, attributes and style values; change
  them together. A value the sanitiser doesn't match is dropped silently on save, so
  `web/test/sanitiser-agreement.test.ts` checks every toolbar choice against it, and an e2e test reopens a
  formatted entry and compares the HTML.
- **The diary keyring** is only for `server/src/services/diary/`; lint enforces it (tested in
  `server/test/unit/lint-rules.test.ts`). Never work around the rule.
- **Activity events:** record them with `recordActivity`/`recordLogin` wrapped in `safely(...)` so a logging
  failure never breaks the user's request. `detail` holds small facts only (device label, reason, which
  limit); never content, titles or profile fields.
- **Scheduled jobs** live in `server/src/jobs.ts` and run via `server/src/scheduler.ts` (started by `main.ts`
  only; on Lambda by the schedules in `infra/app.yaml`, which a unit test compares). Tests call a job's function directly, or `runJob` to check run records and locking.
- **Email** goes through `ctx.mailer`; tests pass a `FakeMailer` to `createTestApp({ mailer })`. Without
  `SMTP_URL` there is no mailer and alerts stay in the app.
- **Translation** goes through `ctx.translator`; tests pass a `FakeTranslator` to
  `createTestApp({ translator })` and never call a real provider. Only plain text the caller may read is sent
  (`services/diary/translation-source.ts`), and it is never logged.
- **Race conditions** (e.g. always two SYS_ADMINs) are tested at the service level with simultaneous calls over
  several rounds; over HTTP the first request usually finishes first and hides the race.
- **Config:** only through `loadConfig` in `server/src/config.ts`. Add every new variable to `.env.example`
  with a comment, and to `scripts/dev-setup.mjs` if it is a secret.
- **Web app:** no UI text outside `web/src/i18n/` (the zh-Hant table defines the keys; a missing Simplified Chinese,
  English or Vietnamese string or untranslated `ErrorCode` fails the type check). Vietnamese and Simplified
  Chinese are drafted, not yet reviewed, but offered in the switch: add new strings to `vi.ts` and `zh-Hans.ts` too
  (mainland wording, not converted characters; a reworded zh-Hant string needs its zh-Hans changed) and mark them for the reviewer. Every API call goes through `api()` in
  `web/src/api/client.ts` inside TanStack Query; screens show `ApiError` codes with `tError` and the request
  ID. Styles are CSS modules using the tokens in `web/src/styles/tokens.css`, sized in rem. A new screen gets
  an axe check in both themes in `web/e2e/` and works at 360 px and 22 px text.
- **Recitations** (what 持誦 counts, D40) are the list `RECITATIONS` in `shared/src/count.ts`, named in every
  language as `recitation.<key>`. Keys are append-only once used; see `docs/DEVELOPING.md` to add one.
- **Practices** (what a Diary entry touches on, D59) are the list `PRACTICES` in `shared/src/practices.ts`, named as
  `practice.<key>`; append-only too. Diary entries only. They move with the title: `draft_practices` until published.
- **Unsaved writing:** an editor that can lose typing calls `useReportUnsaved(dirty)` (`web/src/lib/unsaved.ts`);
  the new-version banner waits while any editor reports unsaved changes.
- **Writing kept on the device** (D60, `web/src/lib/deviceCopy.ts`): the only user content the app may store there, and only while
  unsaved. Every way of saving, discarding or signing out must delete it. An editor uses `useDeviceCopy`, which is its only autosave:
  never send writing to the server without the writer pressing a button (mobile data). Entry saves carry `base`; keep the
  409 `entry_changed` path working, as it stops one device overwriting another.
- **Entries written offline keep their day** (D62): `written` on create is the only way to date an entry other than now. On the device
  a waiting new entry is kept under `dayName(…)`, one a day; unsaved writing under the plain `new:…` name.
- **Opening without a connection** (D61, `web/src/api/kept.ts`): a remembered device keeps the session and my own entries, by following
  the query cache. Never keep anyone else's words, and strip them from what is kept (`partToKeep`). A read shown from it has
  `dataUpdatedAt` 0 (`FROM_DEVICE`). Screens check `failedToLoad(query)`, not `isError`, where kept data may show. Signing out goes through
  `useLogout`. Mutations never wait for a connection.
- **Downloads** (D63, `services/downloads.ts`, `web/src/screens/download/`): their filters must match what the lists show, so share those
  lists' conditions. They must not touch any reading record (`read_audit`, seen
  comments, announcement reads, homework reviews). A tag added to the sanitiser and editor needs a line in `web/src/lib/docx.ts` too.
- **Service worker:** it caches the built app files only. Never add runtime caching of `/api/` (diary content
  must not sit in the device's cache); `web/e2e/pwa.spec.ts` checks the cache.
- **E2E tests** read strings from the app's own tables via the `t` fixture. Behaviour runs once, in the
  `phone-en` project, one test at a time; what varies with language or screen (axe, largest text, fonts) is
  tagged `@every` and runs in all five projects. An e2e test checks a screen and its wiring, never a rule the
  integration tests already prove. A test that writes today's entry calls `clearToday(user)` first (D43);
  `classmatePage` is a second student. All projects share one SYS_ADMIN session (`adminPage`,
  `admin.backup`), signed in once with its authenticator code: a code can't be used twice, so admin tests
  never sign in through the form (only `auth.spec` does, as `admin.main`). The stack's per-IP limits are
  real: sign in through the saved sessions (`userPage`) rather than the form where the form isn't the point.
  A dev or e2e database from before a one-a-day migration needs wiping (`npm run e2e:down` for the e2e one).
- **Comments** explain why, not what. Public functions get a doc comment.
- **Commits:** Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `test:`).

## Known pitfalls

- **Small files become `data:` URLs:** Vite inlines assets under 4 KB, and the Content-Security-Policy
  (`web/nginx/security-headers.conf`) refuses `data:` scripts. A script the browser loads by URL (the
  voice-note audio worklet) is imported with `?url&no-inline`.

- **Git hooks can't find Node** (`npx`/`node: command not found` on commit): your git client's PATH lacks
  Node (common when nvm/fnm is set up only in interactive shells). Create a git-ignored
  `lefthook-local.yml` containing `rc: ./.lefthook-node.sh`, and in that script put Node on PATH (for fnm:
  `eval "$(fnm env --shell bash)"`). Then run `npx lefthook install`, which bakes the rc line into the hook.
- **Node version:** the system Node may be newer than `.nvmrc`. Use `fnm use` (or `fnm exec --using=26 …`).
  The production image pins the same version.
- **Migrations on two branches:** Drizzle runs every migration whose journal `when` is later than the newest
  one the database has applied; the number in the file name means nothing to it. When two branches each add a
  migration, the branch merged second must delete its own (SQL file, snapshot, journal entry) and run
  `npm run db:generate -w server` again on top of the other, so it gets the next number and a newer `when`.
  Renumbering by hand keeps the old `when`, and databases that already ran the other branch's migration then
  skip it silently (fresh test databases don't, so tests won't notice). A dev database that ran the other
  branch's migration has one too many for `/readyz`: wipe it (`docker compose down -v`) and reseed.
- **New enum values in a migration:** all pending migrations run in one transaction, and Postgres refuses to use an
  enum value added in the same one (55P04). Compare as text instead (`role::text = 'TA'`), as `0024_classes.sql` does.
- **Empty journal:** `db/migrations/meta/_journal.json` exists even with no migrations, so `/readyz` can tell
  "never migrated" from "up to date". Don't delete it.
- **Dev-only audit warnings:** `npm audit` reports moderate issues in an old esbuild inside `drizzle-kit`
  (dev tool only, never shipped or served). CI fails only on production-dependency findings.
- **Stale web image:** if the app at :8080 doesn't show a change, `docker compose up --build` may have kept
  the old image. Run `docker compose build web && docker compose up -d web`
  and compare the `/assets/index-*.js` name in the page source.
- **`.env` and gitleaks:** a local secret scan of the working tree flags `.env`. That's expected (it's
  git-ignored and holds throwaway keys); CI scans git history, which must stay clean.
