# 修行日記 (Cultivation Diary) — Architecture

> Status: **draft for review**, derived from `docs/project_prompt.md` (§1–11, *what*) and
> `docs/project_prompt_engineering.md` (§12, *how*), both revised 2026-10-14 to match the decisions below.
> The screens are designed in `docs/FRONTEND.md` (decisions F1–F6 agreed); §5 and §7 below include what those
> screens need. Implementation follows the delivery plan in §11: backend first, then the frontend.
> Open items are marked in §12; each agreed decision becomes an ADR in `docs/decisions/`.

## 1. Goals and non-goals

**Goals**
- A private diary platform, 修行日記, in English (default since D45), 繁體中文 and Tiếng Việt (D34), with supervision:
  users write encrypted diaries; course leaders read *submitted* entries; everyone who can read an entry may
  comment on it once, with no reply chains (D44); authors choose to share an entry with their class, and any
  leader can stop sharing it (D29). Users are worldwide: each writer's day is their own (D45).
- Course announcements (公告) from leaders, written or recorded and transcribed, that the class reads, hears
  and replies to in one visible thread (D32, D33, §8.12–§8.13).
- A collective daily-count activity (报数) with a 10,000,000 goal and a nightly auto-submit (§7), for diary
  members. The wider community counts in a separate app (D39, §8.11).
- Installable on phones as a web app (manifest + service worker), with an Android wrapper only as a fallback.
- Built to §12: tested, observable, no secrets in git, CI-gated, reproducible.

**Non-goals**
- Protecting diaries from people with server access. The server holds the keys (§6), so anyone who can read
  the server's secrets can read diaries. `docs/SECURITY.md` must say so plainly.
- Courses (isolated groups of users). The app behaves as one course for now. Keep the schema open to adding a
  `courses` table later, but build nothing for it.
- Phone verification (an email is confirmed before it can sign in, D51), multi-tenant support.

### 1.1 Changes from the original spec (agreed 2026-10-14, now folded into the spec)

| Original | Now |
|---|---|
| Exactly one SUPER_ADMIN reads every diary, including drafts | **COURSE_LEADER**, one or more. Leaders read *submitted* entries only and comment; each leader has their own comment. |
| Exactly one SYS_ADMIN | **One or more**, with TOTP required. The last one cannot be deleted or demoted. (D50, since slice 49: at least two, as a switch on top of any class role.) |
| DEK wrapped with a password-derived key *and* the SUPER_ADMIN key | **Option A (§6):** random DEK per document, wrapped by server-held keys only. Passwords are for login only. |
| Android WebView app with APK self-update | **Installable web app**; the Android wrapper is a fallback (D10). |
| 200+ seeded users, admins "system-generated" | Test environment only. Production starts empty, and the first SYS_ADMIN is created with a CLI command. |
| Title 日记 | **修行日記** (English: Cultivation Diary) |
| The user picks a diary's date | The server sets it to the creation date in the writer's own day (D45; was Beijing); one Diary entry and one entry per class per day (D43; was several); no backdating (D22) |
| One 提交 button for every submit | 提交 for the first submit, **更新** for later updates (D22) |
| No usage limits | Daily and per-entry limits (D21), SYS_ADMIN-only deletes (D24), SYS_ADMIN activity log, Attention list and email alerts (D26, D27) |

## 2. Stack (D1, agreed)

| Layer | Choice | Why |
|---|---|---|
| Language | **TypeScript (strict)**, server and web | §12.9 static types; one language across the repo |
| Runtime | **Node.js 24 LTS**, pinned in `.nvmrc` | Built-in `crypto`: AES-GCM, HKDF, `randomInt`, `timingSafeEqual` |
| HTTP | **Fastify** | Schema-validated routes, body limits, pino logging, request IDs |
| Validation | **zod**, in `/shared` for server and web | One schema for server validation and client types |
| DB | **PostgreSQL 16** (pinned tag) | Real DB in integration tests (§12.5) |
| DB access | **Drizzle ORM** on `pg`; `drizzle-zod` | Typed schema, parameterised by construction |
| Migrations | **drizzle-kit** generates SQL into `/db/migrations`; applied at startup | Versioned SQL files, never edited after shipping (§12.6) |
| Password hash | **argon2id** (`@node-rs/argon2`) | §12.4 |
| HTML sanitising | **sanitize-html** on the server (editor tags only) | Stored-XSS defence for shared entries |
| Web | **React 19 + Vite**, react-router (data router) | Static build, served by nginx in the `web` container. React 19 rather than 18: 18 no longer gets fixes, and nothing we use needs 18 (changed 2026-10-15) |
| Server state (web) | **TanStack Query** (F4, agreed) | Polling that pauses, retries, cache invalidation after writes; see FRONTEND.md §10 |
| Rich text (web) | **Tiptap** on ProseMirror (F4, agreed) | Replaces deprecated `execCommand`; its schema mirrors the server's sanitiser allowlist |
| PWA | **vite-plugin-pwa** (Workbox) | Manifest, service worker and update prompt |
| Tests | **Vitest**, **Playwright**; Postgres from `docker compose` locally and a service container in CI | §12.5; each test file gets its own fresh database; injectable clock and RNG |
| Email | **nodemailer** over SMTP (D27) | Admin alert emails from a QQ or 163 mailbox; no extra DNS setup |
| API explorer | **OpenAPI** generated from the zod route schemas, shown with **Swagger UI** (dev and staging only) | The "dashboard" for checking the API by hand before there is a frontend, at `/docs`. Agreed (D20); `API_DOCS` turns it on or off |
| Lint/format | ESLint + Prettier, **lefthook** pre-commit, **gitleaks** | §12.3, §12.9 |

Any runtime dependency not listed here needs approval (§12.1).

## 3. Repository layout

```
/server            Fastify API. Pure modules in src/domain (crypto, authz, diary, sharing, count) have no HTTP code
/web               React app + PWA (strings only in src/i18n)
/shared            zod schemas and types shared by server and web
/db/migrations     generated by drizzle-kit, reviewed, append-only
/deploy            compose files, reverse proxy with TLS, server setup (written fresh)
/scripts           dev-setup (throwaway keys), seed, backup, restore, rotate-keys
/docs              ARCHITECTURE.md, decisions/, RUNBOOK.md, SECURITY.md, PRIVACY.md
/.github/workflows ci.yml, release.yml, deploy.yml
AGENTS.md          build/test/run commands, conventions, pitfalls
```

`/android` is added only if D10 calls for it.

## 4. Components

```
 Browser / installed web app
        │  HTTPS, HttpOnly session cookie, CSRF header
        ▼
   reverse proxy (TLS, CSP, rate limits, body limit, denies /internal/)
        │ /api                         └──► web static assets + manifest + service worker
        ▼
   server (Fastify)
     ├─ routes/          validate → load actor → authz → domain → shape response
     ├─ domain/crypto    keyring, DEK wrap/unwrap, AES-GCM (pure)
     ├─ domain/authz     policy: can(actor, action, resource) (pure, default-deny)
     ├─ domain/diary     lifecycle, history cap, sharing state machine, comments
     ├─ domain/count     trim/clamp, count-date window, aggregation, auto-submit job
     ├─ domain/limits    daily and per-entry limits, attention rules (pure)
     ├─ alerts           Attention list, email outbox sender (SMTP, optional)
     ├─ scheduler        02:00 count job, activity retention, alert sender;
     │                   Asia/Shanghai, injected clock, advisory lock
     ├─ cli              create-sysadmin, rotate-keys, run-count-job
     └─ db/              Drizzle schema + queries
        ▼
   PostgreSQL
```

## 5. Data model

All timestamps are `timestamptz`. "Today" for counting is **the user's own day**: their device's local date,
starting at 04:00 (D45, `dayOf` in `shared/`; was Asia/Shanghai).

All `id`s are **UUIDs generated by the server** before insert, not database sequences. Each ciphertext is
bound to its record's ID (§6.2), so the ID must exist before encrypting; UUIDs also stop anyone guessing
other entries' IDs by counting.

```
users
  id, username UNIQUE (immutable), email UNIQUE NULL
  role ENUM(NORMAL_USER, TA, COURSE_LEADER)   -- the highest in any class (D53), never SYS_ADMIN; `highestRole` in the code
  is_sys_admin BOOL                       -- D50; a switch on top of the class role
  email_verified_at NULL, pending_email NULL, phone_lookup UNIQUE NULL   -- D51; written from slices 50 and 52
  password_hash NULL                      -- argon2id PHC string (parameters inside, upgraded on login); NULL: no password signs in
  password_outdated BOOL                  -- a SYS_ADMIN's broke the rules when last typed (D51), so the app asks for a better one
  reset_pending BOOL                      -- locked by a SYS_ADMIN: login refused until one sets a password or issues a code
  reset_requested_at NULL                 -- pressed Forgot password; locks nothing, cleared by the next sign-in
  totp_secret_ct/nonce NULL, totp_enabled_at NULL    -- secret encrypted with the profile DEK; required for SYS_ADMIN
  totp_last_step NULL                     -- last accepted code's time step, so a code can't be replayed
  font_size SMALLINT DEFAULT 18, theme ENUM(light, dark, system) DEFAULT system,
  palette TEXT DEFAULT 'paper'   -- D54; the list is `Palette` in shared/, the colours are in the web app's CSS
  time_zone NULL                          -- D45; the device's IANA zone, latest seen, for jobs and email
  deleted_at NULL                         -- D47; a deleted account is never removed: it can't sign in, its writing stays
  profile_ct, profile_nonce, profile_dek_wrapped     -- {name, city, phone, contact, photo} (D49, D56)
  created_at, updated_at

classes                                   -- D53, §8.20
  id, name UNIQUE (ignoring case), created_at    -- Everyone is one of these, with a fixed ID

class_members
  class_id, user_id, role ENUM(student, ta, leader), joined_at    PK (class_id, user_id); none for Everyone

documents
  id, owner_id FK CASCADE
  class_id NULL                           -- D53; the class it is written for, shared with or answers homework of
  title (plaintext, §3)                   -- the submitted title (before the first submit, the working title)
  draft_title NULL                        -- a pending title change leaders don't see until 更新
  practices TEXT[], draft_practices NULL  -- D59 (§8.23); plaintext keys, submitted and pending like the title
  diary_date DATE                         -- set by the server at creation: the writer's day (D45), from the device's time zone
  origin ENUM(diary, class, homework)     -- D43; where it was written, fixed at creation; a posted Class entry is always shared
  UNIQUE indexes per D43 (§8.18): one Diary entry and one entry for the class per owner per diary_date
  content_ct, content_nonce               -- last *submitted* content; leaders see only this
  draft_ct, draft_nonce, draft_saved_at   -- owner only, never shown to leaders
  first_submitted_at NULL                 -- NULL = never submitted = invisible to leaders
  last_submitted_at NULL
  CHECKs: ciphertext/nonce pairs set together; content exists iff first_submitted_at is set; only submitted
  entries can be anything but private
  access ENUM(private, course, everyone)  -- who it's shared with (D29); `everyone` is not offered yet
  access_decided_by FK users NULL, access_decided_at NULL   -- last sharing change
  unshared_by_leader_at NULL              -- a leader stopped sharing; cleared by the next 更新 with a change
  homework_id FK announcements NULL       -- D41; set at creation and never changed: an entry is a response or it isn't
                                          -- diary_date is set at creation; only an unposted Class draft moves to a later day (D43)
  UNIQUE (owner_id, homework_id) WHERE homework_id IS NOT NULL   -- one response per person per prompt
  dek_wrapped, key_version
  created_at, updated_at
  INDEX (diary_date) WHERE first_submitted_at IS NOT NULL, INDEX (owner_id, diary_date), INDEX (access)

document_versions                         -- max 3 per document, enforced in one transaction
  id, document_id FK CASCADE, version_no, content_ct, content_nonce, created_at

comments                                  -- one per (document, reader); the entry's author may write any number (D44)
  id, document_id FK CASCADE, author_id FK users
  body_ct, body_nonce                     -- encrypted with the document's DEK
  state ENUM(draft, submitted), submitted_at NULL, created_at, updated_at
  seen_by_owner_at NULL                   -- set when the owner opens the entry; drives the "new comment" marker
  unpublished_by FK users NULL, unpublished_at NULL   -- D44: a class admin sent it back to its writer as a draft
  by_owner BOOL                           -- D44; set at insert: written by the entry's author
  UNIQUE (document_id, author_id) WHERE NOT by_owner

document_audio                            -- D35; voice notes on a COURSE_LEADER's own entry, at most 6 per entry
  id, document_id FK CASCADE
  audio_ct, audio_nonce                   -- bytea, sealed with the entry's DEK, AAD document:{id}:audio:{audioId}
  mime ENUM(audio/mpeg)                   -- from the file's magic bytes, never the request header
  duration_ms (1..120000), bytes, created_at
  pending ENUM(add, remove) NULL          -- NULL = part of the submitted entry; add/remove wait for 提交/更新
  INDEX (document_id, created_at)

announcements                             -- D32; the whole class (one class for now)
  id, author_id FK users                  -- a deleted leader's announcements stay, marked Former (D47)
  title (plaintext, like documents.title)
  body_ct, body_nonce                     -- sanitised like an entry; sealed with the announcement's DEK, AAD announcement:{id}:body
  state ENUM(draft, published), published_at NULL, edited_at NULL, pinned BOOL DEFAULT false
  kind ENUM(notice, homework) DEFAULT notice   -- D41; fixed once published
  due_on DATE NULL                        -- D41; homework only; after it, the prompt leaves Class's pinned section
  CHECK: published_at is set iff state = published
  dek_wrapped, key_version                -- wrapped by DIARY_KEYRING (D32)
  created_at, updated_at
  INDEX (state, pinned, published_at)

announcement_audio                        -- D33; at most one recording per announcement, replaced by re-recording
  announcement_id PK FK CASCADE
  audio_ct, audio_nonce                   -- bytea, sealed with the announcement's DEK, AAD announcement:{id}:audio
  mime ENUM(audio/mpeg)                   -- as document_audio (§8.14: MP3 everywhere)
  duration_ms, bytes, created_at

announcement_replies                      -- one visible thread per announcement (D32)
  id, announcement_id FK CASCADE, author_id FK users   -- kept when the account is deleted (D47)
  body_ct, body_nonce                     -- plain text, sealed with the announcement's DEK, AAD announcement:{id}:reply:{replyId}
  created_at, edited_at NULL
  INDEX (announcement_id, created_at)

announcement_reads                        -- the unread badge, "new replies" and the leaders' "seen by N" count
  announcement_id FK CASCADE, user_id FK CASCADE, last_read_at
  PRIMARY KEY (announcement_id, user_id)

count_entries
  id, user_id FK CASCADE, daily_count INT CHECK (1..5000), count_date DATE, submitted_at, auto BOOL
  INDEX (user_id, count_date)             -- count_date is today or up to 4 days earlier, checked by the server

count_settings
  user_id PK, auto_submit BOOL, saved_count INT CHECK (0..5000), updated_at
  auto_stopped_at NULL                    -- auto-submit was switched off because the recitation changed (D40); cleared when the user chooses again

count_recitations                         -- what is recited from each date on (D40); never deleted
  id, starts_on DATE UNIQUE               -- applies to count dates from here until the next row's starts_on
  recitation TEXT                         -- a key from RECITATIONS (shared/src/count.ts); names live in the web string tables
  goal INT NULL CHECK (> 0)               -- null: no goal, the page shows the total only
  restart BOOL                            -- a new round starts here: the page counts from this date
  set_by FK SET NULL, created_at, updated_at   -- set_by: who set it, kept for leaders and SYS_ADMINs

daily_usage                               -- counters for the daily caps and warning levels (D21, D28); survive deletes, so an admin delete refunds nothing
  user_id FK CASCADE, day DATE, kind ENUM(create, submit, update, comment, announce, reply), n INT   -- comment: warn only, no cap
  PRIMARY KEY (user_id, day, kind)        -- checked and incremented in the same transaction as the write

activity_events                           -- metadata only, never content; kept 90 days; never shown to the user it describes
  id, user_id FK SET NULL, username       -- username kept so events survive the user's deletion
  kind                                    -- entry_created/submitted/updated, count_entry, announcement_published, announcement_reply, limit_reached, elevated_activity,
                                          -- login, login_failed, new_device, password_changed
  detail JSONB NULL                       -- e.g. {limit: "submit"}; no content, titles or profile fields
  created_at
  INDEX (user_id, created_at), INDEX (kind, created_at)

alerts                                    -- the Attention list and the email outbox
  id, user_id FK SET NULL, username, rule, created_at
  handled_by FK users NULL, handled_at NULL
  emailed_at NULL, email_attempts INT, last_error NULL

job_runs                                  -- one row per run of each daily job, so missed or failed runs show
  id, job, started_at, finished_at NULL, status ENUM(running, ok, failed)
  summary JSONB NULL                      -- counts only, e.g. {"deleted": 12}
  error NULL

sessions
  id_hash (SHA-256 of the cookie value), user_id, kind ENUM(browser, device)
  device_label                            -- from the user agent at login ("iPhone · Safari"); no IP geolocation
  csrf_token, mfa ENUM(not_required, pending, enrolment_required, verified)
  created_at, last_seen_at, expires_at, revoked_at NULL

homework_reviews                          -- D41; a class admin (not the author) opened a homework response
  document_id FK CASCADE, reviewer_id FK users CASCADE, read_at   -- read_at: their latest opening
  PRIMARY KEY (document_id, reviewer_id)  -- reviewed = some row with read_at >= the entry's last_submitted_at

homework_unpins                           -- D41; a student took an unanswered prompt off their own notes list
  announcement_id FK CASCADE, user_id FK CASCADE, created_at
  PRIMARY KEY (announcement_id, user_id)

read_audit                                -- security log only; never shown to diary owners; kept 90 days
  id, leader_id FK SET NULL, leader_username, document_id FK CASCADE, read_at
                                          -- one row per leader read of an entry or its history

captchas
  id, answer_hash (HMAC under SESSION_SECRET), expires_at   -- single use, 5 minutes
```

Deleting a user sets `users.deleted_at` and removes nothing (D47): their entries, comments, replies,
announcements and count reports stay under the same ID, shown with their name greyed and marked Former. No
row in `users` is ever deleted, so the `ON DELETE` actions above never fire. A SYS_ADMIN can still delete
entries one by one (D24).

## 6. Encryption (Option A, agreed)

### 6.1 What it protects, and what it doesn't

| Threat | Protected? | By what |
|---|---|---|
| Stolen DB dump or backup | **Yes**, even with weak passwords | Keys never live in the DB |
| SQL injection or read-only DB access | **Yes** | Same |
| SYS_ADMIN, through the app | **Yes** | Authz; SYS_ADMIN code never loads the diary key (tested) |
| Anyone with server access + secrets | **No** | Out of scope (§1); documented in SECURITY.md |
| A stolen leader account | Partly | 30-day cap on leader device sessions, optional TOTP, internal read audit log |

### 6.2 Keys

| Key | Where | Used for |
|---|---|---|
| `DIARY_KEYRING` | Server secret: `v2:<hex>,v1:<hex>`, current key first | Wraps each document DEK |
| `PROFILE_KEYRING` | Server secret, same format | Wraps each profile DEK |
| `SESSION_SECRET` | Server secret | CSRF token derivation |
| `PHONE_LOOKUP_KEY` | Server secret, from slice 52 (D51) | Keyed hash of phone numbers, to find an account by phone |
| `CRON_SECRET` | Server secret | Bearer token for `/internal/count/auto-run` |
| `SMTP_URL` | Server secret, optional | Sending sign-in codes and admin alert emails; holds the mailbox's app password, never its real one |
| DEK | 32 random bytes per document and per profile, stored wrapped | AES-256-GCM over content, drafts, versions, comments and profiles |

- Every encryption uses a random 96-bit nonce.
- The associated data binds each ciphertext to where it belongs (`doc:{id}:draft`, `comment:{id}`), so
  ciphertexts can't be moved between rows.
- A wrapped DEK starts with its key version, so `scripts/rotate-keys` can re-wrap in batches. The script is
  idempotent and resumable, and the RUNBOOK documents it. Content itself is never re-encrypted.
- **Key custody:** losing `DIARY_KEYRING` loses every diary. The keys are generated by `scripts/dev-setup` (dev)
  or by hand (prod), stored offline and separately from DB backups, and their recovery is rehearsed (RUNBOOK).

### 6.3 Consequences

- Passwords only authenticate. Self-service changes, admin resets and forgot-password never touch encrypted
  data, and users never lose access to their old entries. The spec's "admin reset makes old documents
  unreadable" no longer applies.
- Sessions are plain random tokens. No key material is held per session.
- Structural separation: only `domain/diary` imports the diary keyring. A lint rule (import restriction) plus a
  test that calls every SYS_ADMIN endpoint and greps the responses for seeded plaintext enforce it.
- **Profile fields are covered too:** the name, phone and photo (D49) are encrypted with a per-user DEK
  wrapped by `PROFILE_KEYRING`. Username and email stay plaintext, because login and uniqueness checks need them.
  The server decrypts names where screens need them (the count table, leader lists).

## 7. Authorisation

Default deny. Every route declares an action, and the pure function `can(actor, action, resource)` decides
using `actor.role`, the actor's role in each class (D53), `isOwner`, and the document's `first_submitted_at`,
`access` and class.

### 7.1 Who can read an entry

| Reader | Can read when |
|---|---|
| Owner | Always, including draft and history |
| Leader of one of the author's classes, for a Diary entry (unless it was sent after that class was archived); leader of its class, for a Class entry or homework response (not the owner; D53) | `first_submitted_at` is set. They see the submitted content, history versions, all submitted comments, and their own draft comment. Never the owner's unsubmitted draft. |
| Everyone in its class (`class_id`; D53) | It is shared (`access` isn't `private`). In the Everyone group that is every diary member. They see submitted content + submitted comments, and they may write their own comment (D44) |
| TA of its class (not the owner; D41) | Like a leader, but **only for entries shared with that class and sent homework responses** (`homework_id` set, from slice 38). An ordinary entry sent to leaders only doesn't exist for a TA. |
| SYS_ADMIN | Nothing for the switch itself (D50): what their class role gives. The management list has metadata only (title, date, owner, access state) |

### 7.2 Sharing (revised 2026-10-19, D29; taking back added 2026-11-16, D37)

```
owner:   sent ──withdraw (confirm dialog)──► never sent (draft), private
                                              refused (409 has_comments) once someone else sent a comment
owner:   private ──share(scope) (confirm dialog)──► scope    refused while a leader's unshare stands
owner:   scope ──share(other scope)──► other scope
owner:   scope ──unshare──► private
leader:  scope ──unshare (confirm dialog)──► private, and unshared_by_leader_at = now
owner:   更新 with a change ──► unshared_by_leader_at = NULL (sharing is the owner's call again)

Class entries (origin = class, D43) never become private or leaders-only:
owner:   draft ──Post to class (confirm the first time)──► sent and shared with the class
owner:   sent ──withdraw──► unposted draft         refused once someone else sent a comment
leader:  shared ──unshare (confirm)──► back to its author as a draft, out of the class; keeps its day's place
owner:   unshared ──發佈修改 with a change──► shared with the class again (one update clears the flag and shares)
```

Nobody approves sharing; leaders only unshare, which keeps their work light. With several classes, sharing
names the class, or Everyone, and sending to leaders never does (D53, §8.20). An entry is in one place at a time; its author may
move it straight from one to another. A leader unsharing their own entry acts as its author, so it sets no
lock. `scope` stays `course`: which class, Everyone included, is `documents.class_id`.

Only submitted entries can be shared. All transitions are server-enforced; access fields in draft or submit
bodies are ignored.

### 7.3 Endpoint matrix

| Endpoint | Anon | NORMAL_USER | COURSE_LEADER | SYS_ADMIN |
|---|---|---|---|---|
| `GET /api/auth/captcha`; `POST /api/auth/login`, `/forgot-password` | ✅ rate-limited | – | – | – |
| `POST /api/auth/logout`; `GET/PUT /api/me` (includes `storageBytes`); `POST /api/me/password`; `GET/DELETE /api/me/sessions…` | – | ✅ | ✅ | ✅ |
| `POST /api/me/totp/setup`, `/confirm` | – | ✅ optional | ✅ optional | ✅ required |
| `GET /api/documents/mine?month=` → per entry `state, access, homework, commentCount, hasUnseenComment` | – | ✅ | ✅ | ❌ |
| `POST /api/documents`, `PUT /:id/draft`, `POST /:id/submit` (first submit or update) | – | own, daily limits | own, daily limits | ❌ |
| `GET /api/documents/open?month=` | – | ✅ | ✅ | ❌ |
| `GET /api/documents/:id`, `/:id/versions` | – | per §7.1 | per §7.1 | ❌ |
| `POST /api/documents/:id/access` (`{action: share, scope: course}` / `{action: unshare}`) | – | own | own | ❌ |
| `POST /api/documents/:id/withdraw` (back to 只有我, D37) | – | own, no comment by others | own, no comment by others | ❌ |
| `POST /api/documents/:id/access` (`{action: unshare}`) | – | ❌ | ✅ submitted | ❌ |
| `GET /api/leader/documents?month=&audience=leaders` and `?unread=true&page=&size=` (D42) → per entry `myCommentState, otherLeaderCommented, unread, access` | – | ❌ | ✅ submitted only | ❌ |
| `PUT /api/documents/:id/comments/mine` (`{body, state}`) | – | readable by them, not own (D44) | ✅ submitted, not own (D44) | ❌ |
| `POST /api/documents/:id/comments`, `PUT`/`DELETE …/comments/:commentId` (the author's own comments, D44) | – | own sent entries | own sent entries | ❌ |
| `POST /api/documents/:id/comments/:commentId/unpublish` (D44) | – | ❌ | ✅ (TAs too, where they can read the entry) | ❌ |
| `POST /api/documents/:id/audio?durationMs=` (raw `audio/mpeg` body), `DELETE /:id/audio/:audioId` (D35) | – | ❌ (delete: own, if once a leader) | own; daily limit | ❌ |
| `GET /api/documents/:id/audio/:audioId` (D35) | – | per §7.1, submitted notes | per §7.1, submitted notes; own: all | ❌ |
| `GET /api/downloads/mine?month=&show=`; `GET /api/downloads/entries/:id` (D63) | – | own | own; those they review | ❌ |
| `GET /api/downloads/class?classId=&type=&month=&date=&user=`; `GET /api/downloads/announcements/:id` (D63) | – | ❌ | classes they run (`type=leaders`: its leaders) | ❌ |
| `GET /api/admin/users?q=&role=&status=&page=&size=`; `GET /api/admin/users/:id` | – | ❌ | ❌ | ✅ incl. decrypted profiles |
| `POST /api/admin/users`; `PATCH /api/admin/users/:id` (role, `isSysAdmin`, email, profile; never username) | – | ❌ | ❌ | ✅ at least two SYS_ADMINs stay |
| `DELETE /api/admin/users/:id`; `POST /api/admin/users/batch-delete` (NORMAL_USER only) | – | ❌ | ❌ | ✅ not yourself; at least two SYS_ADMINs stay |
| `POST /api/admin/users/:id/password` (chosen or generated; unlocks a locked account); `POST …/code` (§8.19; not for a SYS_ADMIN); `DELETE /api/admin/users/:id/totp` | – | ❌ | ❌ | ✅ (TOTP: not your own) |
| `GET /api/admin/documents?user&date`, `DELETE /:id` | – | ❌ | ❌ | ✅ metadata only |
| `GET /api/count/summary` (with the current recitation and goal), `/latest`; `POST /api/count` (`{count, countDate}`); `GET/PUT /api/count/settings` | – | ✅ | ✅ | ✅ |
| `PUT /api/count/recitation` (`{recitation, goal, restart}`, D40) | – | ❌ | ✅ | ✅ |
| `GET /api/admin/count/users`, `PUT /:u/auto`, `DELETE /:u/entries?from=&to=`, `GET /job-runs`, `POST /run-now` | – | ❌ | ❌ | ✅ |
| `GET /api/admin/attention?status=`, `/attention/status`, `POST /api/admin/attention/:id/handled`; `GET /api/admin/activity?userId=&kind=&from=&to=`, `/activity/summary?sort=` | – | ❌ | ❌ | ✅ metadata only |
| `POST /api/admin/users/:id/sign-out-all`, `/lock` | – | ❌ | ❌ | ✅ (lock: not yourself, never the last usable SYS_ADMIN) |
| `POST /api/translate` (`{documentId}`, `{commentId}`, `{announcementId}` or `{replyId}`, `target`) | – | readable only, rate-limited | same | ❌ |
| `GET /api/announcements?month=` → `{pinned, announcements, drafts}` with `unread` flags; `GET /unread` → `{count}`; `GET /:id` (marks read) | – | published | published + own drafts; `seenBy` count | metadata only (admin list) |
| `POST /api/announcements`, `PUT /:id` (`{title, body, state, pinned}`) | – | ❌ | ✅ own; daily limit | ❌ |
| `DELETE /api/announcements/:id` | – | ❌ | ✅ any (moderation) | ✅ metadata only |
| `GET /api/admin/announcements?page=&size=`, `DELETE /:id` | – | ❌ | ❌ | ✅ metadata only |
| `PUT /api/announcements/:id/audio` (raw `audio/mpeg` body), `DELETE /:id/audio` | – | ❌ | ✅ own | ❌ |
| `GET /api/announcements/:id/audio` | – | published | published + own drafts | ❌ |
| `POST /api/announcements/:id/transcribe` (`{language: en \| zh}`) | – | ❌ | ✅ own, rate-limited | ❌ |
| `POST /api/announcements/:id/replies`; `PUT`/`DELETE /api/announcement-replies/:id` | – | published; edit/delete own | same; delete any | ❌ |
| `POST /internal/count/auto-run` | Bearer `CRON_SECRET`, internal network only | | | |
| `GET /healthz`, `/readyz` | ✅ | | | |

Translate takes an **id**, not free text. The server checks read access and decrypts the text itself, which
keeps the endpoint from becoming a free LLM proxy.

Routes are refused by capability (`hasCapability`), never by a role list in the route.

A **TA** (D41) has the COURSE_LEADER column throughout, except that every document row and list reaches only
homework responses and shared entries (§7.1, §8.16). New for D41: `POST /api/documents` takes `{homeworkId}`;
announcements take `{kind, dueOn}`; `PUT /api/homework/:id/unpin` (students, own list);
`GET /api/homework/:id/responses` (class admins).

**Classes** (D53): "leader" and "TA" above mean their role in the class the entry or announcement belongs to. The
lists of a class take `classId` (`/announcements?month=`, `/documents/open?month=`, `/documents/today`,
`/homework/open`, `/leader/documents`), as do creating a Class entry or announcement and sharing; left out, it is
the caller's only class, and 400 with several. `GET`/`POST /api/admin/classes` and `PUT /:id` are SYS_ADMIN's.
`GET`/`POST /api/classes/:id/members` and `DELETE …/:userId` are for SYS_ADMINs and the class's own admins, who
may only add and remove students; anyone else gets 404. `POST …/:userId/code` makes a sign-in code for a student
(`canIssueCode` in the member list, §8.19).

**SYS_ADMIN is a switch on top of a class role** (D50, §8.19): the SYS_ADMIN column is what the switch adds, and the same
person also has the column of their class role, or NORMAL_USER's in Everyone if they are in no class. The switch adds no
access to content anywhere (`documentView` doesn't look at it), but a SYS_ADMIN can give themselves a class role; that and
every other role change is in the activity log (`role_changed`).
A leader's own entries follow the owner rows and the leader rows alike: leaders may comment on and unshare
any submitted entry, their own included, and the review lists include their own entries.

## 8. Feature design notes

### 8.1 Bootstrapping and environments

- **Production** starts with an empty DB. `docker compose exec server node dist/cli.js create-sysadmin <username>`
  prompts for a password and prints a TOTP enrolment QR code in the terminal. From then on, SYS_ADMINs create
  leaders and other admins in the UI.
- **Dev/test seed** (`scripts/seed`, refused when `NODE_ENV=production`): matches the spec's §11 seed list.
  Seeded passwords, keys and TOTP secrets are throwaway.

### 8.2 Auth and sessions

> What runs today. §8.19 (D50–D52, Phase M) replaces passwords for everyone but SYS_ADMINs.

- **CAPTCHA (§4.1):** server-rendered SVG whose glyphs are paths. The answer is never sent to the client and is
  stored hashed; each CAPTCHA is single-use and refreshes on failure.
- **Rate limits:** per IP at the proxy, per username in the app.
- **Forgot password (§4.3):** answers the same for any name, so it doesn't reveal which usernames exist, and locks nothing
  (2026-12-28; it used to lock the account, which let anyone who knew a username shut its owner out).
  It needs the CAPTCHA and is rate-limited, because anyone can lock any account by name. SYS_ADMIN accounts
  can't be locked from this public form (otherwise anyone could lock every admin out); a locked-out admin is
  recovered by another admin or the CLI (`set-password`, `reset-totp`).
- **No registration (D39):** SYS_ADMINs create every account. Self-registration, `REGISTRATION_OPEN`,
  `GET /api/auth/options` and the COUNT_USER role went with the mantra site on 2026-11-16 (migration 0013
  deletes any COUNT_USER accounts, then drops the role).
- **Changing one's own authenticator (Q1):** a SYS_ADMIN who still has their app can move to a new one from
  the account page. Step one (`POST /api/me/totp/change`) needs the password and a current code (both on the
  sign-in throttles) and stores a new secret as pending (sealed under its own label, `profile:<id>:totp-pending`);
  the old app keeps working. Step two (`POST /api/me/totp/change/confirm`) needs a code from the new app,
  swaps the secrets, signs out every other device, and records `totp_changed`, which always raises a 注意
  alert, so the other admins hear of it if a stolen session did it. A lost phone stays a recovery task.
- **Accounts:** usernames are 3–32 characters (letters, digits, `.` `_` `-`), unique ignoring case; passwords
  8–256 characters. Failed logins answer the same and take the same time for unknown users, wrong passwords
  and locked accounts. Five failures for a username within 15 minutes block it for the rest of the window;
  the same applies to wrong authenticator codes, which also end the half-open session. These counters, and
  the per-IP limits, live in memory: right for the single server instance we plan to run. Moving them to the
  database is not scheduled; it becomes necessary only if we ever run several instances behind a load
  balancer. A SYS_ADMIN issues a password from an alphabet without look-alike characters using
  `crypto.randomInt`. It is shown once, and all of the user's sessions are revoked.
- **Sessions:** an HttpOnly, Secure, SameSite=Lax cookie holds a random token; the DB stores only its hash.
  Plus a CSRF header.
  - **Browser session:** 12 h idle timeout.
  - **"Remember this device"**, the device token: 90-day sliding expiry. It's listed under Account → Devices
    and can be revoked there.
  - Leaders and SYS_ADMINs: device sessions capped at 30 days.
  - Waiting for an authenticator code: 5 minutes.
  - Production uses the `__Host-sid` cookie name, which browsers only accept with Secure, path=/ and no domain.
  - Signing in replaces any session the browser already had (prevents session fixation).
- **TOTP:** required for SYS_ADMIN, enrolled on first login (or through the CLI for the first admin); optional
  for others. Recovery is another SYS_ADMIN resetting it, or the CLI for the last admin.
  - `SKIP_TOTP=true` (development only, written by `dev-setup`; the server refuses to start with it in
    production) skips the code at sign-in, so admins use a password alone locally. The e2e stack forces it
    off, so the browser tests still go through the authenticator (agreed 2026-10-15).
  - Password changes and resets revoke all the user's sessions except the current one. Changing one's own
    password needs the current one; wrong guesses share the sign-in throttle, so a stolen session can't be
    used to guess it.

### 8.3 Diary

- **Editor (§5.2):** Tiptap with only the extensions matching the allowlisted tags (`p, h1–h3, b, strong, u,
  span[style=font-family|font-size], img[src=data:image/(jpeg|png|webp)], br`). The server sanitiser uses the
  same allowlist, so anything the editor can produce survives sanitising unchanged.
- **Buttons and audience (D37):** the enable logic is a unit-tested reducer (`editorButtons`). Before the
  first submit there is only 儲存; sending is the 誰可以閱讀 choice (導師, or the class, which also shares).
  Once sent, 先儲存 writes the draft and 發佈修改 submits (the API's `submit`, unchanged). Auto-save runs every
  5 minutes while there are unsaved changes.
- **Taking back (D37):** `POST /api/documents/:id/withdraw` returns a sent entry to never-sent: the newest
  writing (the pending draft, else the submitted text) becomes the draft, `first_submitted_at` and the
  content are cleared, sharing goes, submitted voice notes become `pending = add` and those pending
  removal are deleted. History versions stay. Refused with 409 `has_comments` when someone other than the
  author has a submitted comment; a reader's draft comment stays hidden with them and returns if the entry
  is sent again. The entry row is locked, as comment saves lock it, so a comment and a withdrawal can't
  both succeed. Sending again counts as a first submission (daily limit). The read audit keeps earlier
  reads.
- **Entry date (D22, D45):** `diary_date` is the writer's day at `created_at` (their device's zone, from 04:00),
  set on insert. Create and draft bodies carry no date, so the date is never picked. It is
  only for the one-a-day rule (D43). What everyone sees, the writer included, is the date and time the entry was
  first submitted (until then, started: `created_at`), in the viewer's current zone; lists, months and the
  calendar go by the same instant (2026-12-26).
- **One a day (D43):** one Diary entry and one entry per class (written in the class or a Diary entry
  shared with it) per writer per day; see §8.18.
- **Images (D6, agreed):**
  - The client downscales any image over 500 KB or 1600 px on its long edge to fit within 1600 px, as JPEG at
    quality 0.8, stepping down to 0.6 until it's under 500 KB. Re-encoding also drops EXIF/GPS data.
  - A notice reports the change, e.g. "圖片已縮小：4032×3024 (3.2 MB) → 1600×1200 (310 KB)".
  - The server caps each image at 1 MB, each document at 8 MB and each request at 10 MB.
  - At most **2 images per entry** (D21), counted in the sanitised body of drafts and submissions alike. Once
    the first is in, the toolbar shows "Photos 1/2" beside the photo button (in every editor that takes
    photos; comments take none, D44), so the limit is seen before it's reached. At 2/2 the button is disabled and
    the count is the explanation; there is no separate note. *(Built 2026-12-10: `Toolbar` in
    `screens/diary/editorParts.tsx`.)*
- **Limits (D21):** the values live in `shared/src/limits.ts`, so the editor's counter and the server agree.
  - Daily, per user, per day of their own (D45): first submissions and 50 updates, tracked in `daily_usage`
    within the write's transaction. New entries are bounded by D43 rather than a cap (§8.18).
  - Per entry: 2 images; 5,000 characters of visible body text after sanitising, **whitespace not counted**
    (`visibleCharCount` in `shared/src/limits.ts`; the editor and the server then agree exactly however each
    represents paragraph breaks). A draft over 5,000 characters still saves; only submit/update is refused, so
    text is never lost.
  - Submitting exactly what is already submitted (same title and body) changes nothing and counts nothing, so
    a double click is harmless.
  - A refused write returns `LIMIT_REACHED` with `{limit, resetsAt}` (409), records a `limit_reached` activity
    event, and raises an alert only for a daily cap (D28). Warning levels below the caps flag without refusing
    (§8.9).
  - No storage quota. `storageBytes` is the sum of the user's ciphertext sizes (content, draft, versions,
    comments on their entries, profile), computed on request; cache it only if it proves slow.
- **Deleting (D24):** users can't delete entries. Only a SYS_ADMIN deletes, immediately, cascading to
  versions and comments.
- **Comments (revised by D44, §8.18):** everyone who can read a sent entry has at most one comment on it (its
  author may write any number), which they can save as a draft or submit, and edit again later; there are no replies to
  comments. Class admins can unpublish one. The owner and permitted readers see all submitted comments, each
  labelled with its author's name.
  A submitted comment the owner hasn't opened yet (`seen_by_owner_at` is NULL) shows as new and raises the
  有新批注 toast.
  - A comment has one body and one state, so saving a submitted comment as a draft takes it back out of the
    owner's view until it is submitted again. Resubmitting changed text marks it new for the owner again;
    resubmitting identical text changes nothing.
  - Every comment has the same limits, whoever writes it (D44, §8.18): no photos, and 1,000 visible
    characters on submit (a draft may be longer); 30 submitted a day, warning at 15. Refusals are recorded as
    for entries (D28). A submitted comment also needs some visible text.
  - The owner's `GET /api/documents/:id` returns everyone else's submitted comments with `isNew` and then
    marks exactly those seen, and the author's own as `ownComments` (every state, never marked new). A
    reader's own comment is `myComment` in the leader and reader views, never one of `comments`; there the
    author's submitted comments are among `comments`, marked `byOwner`.

### 8.4 Pages

Designed in `docs/FRONTEND.md`: role-based tab bar on phones and top bar on desktop; a read view before the
editor (F1); cards on phones and tables on desktop (F2); a 取消開放 button for leaders (F3, revised by D29);
traditional characters throughout (F5); unsaved writing is kept on the device (F6, revised by D60, §8.24).

### 8.5 报数

- **Switched off until needed (2026-12-09):** `RECITATION_ENABLED` (default `false`) turns the page on. Off,
  the 持誦 tab and its screens are gone (`features.recitation` in `/api/me`), its API (`/api/count`,
  `/api/admin/count`, `/internal/count/auto-run`) isn't registered, so it answers 404, and the auto-submit job
  isn't scheduled. Nothing is deleted. A server setting rather than an in-app switch, because turning it on
  is a one-off decision and the leaders' recitation settings live on the page it hides; with groups it may
  become a per-group setting.
- App-wide: one shared total (agreed), for the current round (D40).
- `normaliseDailyCount` in `shared/src/count.ts` trims non-digits and clamps to 1–5000 (a misuse guard, raised from 1080
  in D40), returning notices. The same function runs in
  the client (UX) and the server (enforcement), and DB CHECKs are the backstop.
- **Count date (D23):** today or up to 4 days earlier (the user's own day, D45; was Asia/Shanghai), from `countDateChoices` in
  `shared/src/count.ts` (the summary returns the allowed dates for the chips); never in the future. Manual entries are limited to 20 per user per `count_date` (the auto entry is exempt), so backdating
  can't multiply the limit; the 5th warns (`COUNT_WARNING`).
- **A report replaces the day's number:** every total uses each user's latest report per `count_date`
  (`DISTINCT ON … ORDER BY seq DESC`; `seq` is an identity column, because two reports can share a timestamp).
  All rows are kept as traffic. The auto job skips users who already reported for today. Auto-submit always uses today. "Today's count" and "first count date" use
  `count_date`.
- Every role reports; the board shows each person's name, or their username when they have none.
- SYS_ADMINs can delete a user's count entries by `count_date` range, so cleaning up after a hijacked account
  keeps the user's honest history.
- The scheduler fires at 02:00 Asia/Shanghai (to follow each user's own 02:00 when the page returns, D45) using an injected clock and `pg_try_advisory_lock`, and records a
  `job_runs` row. A missed or failed run shows a banner to SYS_ADMINs: the latest run failed, or no run
  succeeded within 15 minutes of the last 02:00. A manual entry also becomes the user's saved number.
- `POST /internal/count/auto-run` (Bearer `CRON_SECRET`, compared in constant time) runs the same job for an
  external cron. The proxy must not route `/internal/` from the internet (Phase C).
- **What is recited (D40, spec §7.5):** `count_recitations` rows apply by count date: a date's recitation is the
  row with the latest `starts_on` on or before it, and the current round starts at the latest such row with
  `restart`. Everything is decided by date, so a report never needs a recitation column, replacing a day's
  number keeps working unchanged, and a report for a date before a restart counts in the earlier round. Migration
  0014 adds the first row (`great_compassion_mantra`, goal 10,000,000, from 2000-01-01, so every past and backdated date is
  covered); no row is ever deleted, so every date always has one.
- **The list is in the code**, not the database: `RECITATIONS` in `shared/src/count.ts` holds the keys, and each
  language names them as `recitation.<key>` in `web/src/i18n/`, so the type check fails if a name is missing. The
  zod schema accepts only listed keys; the column has no CHECK, so adding an option needs no migration. Keys are
  append-only (a stored key must still have a name); `RETIRED_RECITATIONS` withdraws one from the dropdown.
  Rejected: free text typed by the leader (one language only) and machine translation (no provider yet, and
  unreliable for these names).
- `PUT /api/count/recitation` (COURSE_LEADER and SYS_ADMIN, `Capability.SetRecitation`) sets the recitation, goal
  and restart from today: if the current row started today it is corrected in place, otherwise a new row starts
  today. Nothing changing is a no-op. A change of recitation switches off everyone's auto-submit and stamps
  `auto_stopped_at`, in the same transaction; the user's page shows a notice until they choose again. Changes
  are serialised with a transaction-level advisory lock, so two leaders saving at once can't both insert a row
  for today.

### 8.6 Translation (§8)

The server calls an OpenAI-compatible API (base URL, key and model from env) with a 10-second timeout, which
returns 504 and a toast. It's rate-limited per user and faked in tests. PRIVACY.md must say that translating
sends that text to a third-party provider.

- **Optional:** `TRANSLATE_API_URL`, `TRANSLATE_API_KEY` and `TRANSLATE_MODEL`, all three or none (https only in
  production). Without them `POST /api/translate` answers 503 `translation_unavailable`, and `GET /api/me`
  reports `features.translation: false` so the app greys out the buttons. `ctx.translator` is
  the seam, like `ctx.mailer`; it uses Node's `fetch`, so no new dependency.
- **What is sent:** the text the caller may read, as `toPlainText` of the sanitised body (no markup, no images):
  the owner's newest version (their draft if pending), otherwise the last submitted one; a submitted comment,
  or a leader's own draft comment. Translating is not reading: no read audit, nothing marked seen.
- **Failures:** 504 `translation_timeout`, 502 `translation_failed`; the text and the provider's error body are
  never logged. Capped at 60 translations per user per hour (429) and 10,000 characters (413), in
  `TRANSLATE_LIMITS`; reaching the cap doesn't flag the account (it's cost control, not a misuse signal).
- The prompt names the target language (for Chinese, also asking to convert the other script), keeps Buddhist terms and paragraph breaks, and treats the text as
  text, never as instructions.
- **Targets (D34, replaces `direction`):** the request names a `target` of `zh-Hant`, `zh-Hans` (D58), `en` or `vi`, and the
  model works out the source language itself. The app offers one button, "translate into the language I'm
  using". The prompt per target keeps Buddhist terms in that language's usual form (for Vietnamese, the
  Hán-Việt terms Vietnamese Buddhists use). The server accepts the old `direction` field for one release, so
  an installed app that hasn't reloaded yet keeps working.
- Announcements and replies (§8.12) are translatable like entries and comments: any reader of the announcement
  may translate it.

### 8.7 Installable web app (primary mobile path)

- **Manifest:** name and short name (D8), icons (192/512 + maskable), `display: standalone`, theme colour.
- **Service worker:** precaches **only the app shell** (HTML/JS/CSS/fonts/icons). `/api/*` is network-only and
  never cached, so diary content never sits in the device cache. When a new version is waiting, a toast offers
  "新版本可用 — 重新載入", which replaces §9's self-update.
- **Install UX:** use `beforeinstallprompt` where the browser supports it (Chrome-based browsers); elsewhere
  (iOS Safari, many Chinese-OEM browsers) show a short how-to sheet. In WeChat's built-in browser, show "open in
  browser" guidance, because installing isn't possible there.
- **Staying logged in:** the "remember this device" session cookie (§8.2) is shared by the installed app and
  the site, and is not subject to Safari's 7-day storage purge (HttpOnly server cookie).
- **Font size (§9):** becomes a per-user setting in Account, stored server-side.
- **Fonts and assets** are bundled, with no CDN (§12.4).

### 8.11 The mantra app (D39, 2026-11-16; replaces D30, D31)

From 2026-11-02 the community's 報數 ran as a second build of this web app ("the mantra site",
mantra.gcdr.org.au) on the same server and database, with self-registered COUNT_USER accounts. On 2026-11-16 it
became a standalone app with its own repository, server, database and accounts (`mantra-count`, a trimmed copy
of this codebase). This repository now has one site and no self-registration; the mantra palette, icons,
`VITE_SITE`, nginx's port 8082, Caddy's second block, `MANTRA_URL` and `REGISTRATION_OPEN` are gone. Diary
members keep 報數 here; the two tallies are separate.

### 8.12 Course announcements (D32)

A class admin (a leader or, since D41, a TA) posts to the whole class; diary members read, listen and reply in
one thread everyone in the class can see. Wherever this section says "leader", TAs count too.

- **Writing:** the announcement editor is the diary editor (same Tiptap schema and sanitiser, so the
  allowlist stays one list) with the entry's per-entry limits: 2 photos and 5,000 visible characters. A draft
  is visible only to its author; 發布 publishes it to the class. The author may edit a published announcement
  (it shows 已編輯 with the time); any leader may delete one, and a SYS_ADMIN may delete one from the metadata
  list (for a departed leader's or a mistaken post). The author may pin announcements; pinned ones come first.
  Publishing needs a title (the body may be empty: "class cancelled tonight" is a whole announcement). A
  published announcement can't go back to a draft (409 `invalid_transition`); it is edited or deleted. Saving
  exactly what is stored changes nothing, so it isn't marked 已編輯. A deleted leader's drafts stay, unseen,
  like everything else of theirs (D47).
- **Replies:** plain text (no formatting, no photos), up to 140 visible characters (2026-12-10: a question or
  a quick answer), in time order under the
  announcement, each labelled with its author's name. Everyone who can read the announcement sees every reply
  (D32). Authors edit or delete their own replies; any leader may delete a reply.
- **Limits (D21, D28):** per day, 10 announcements published per leader and 30 replies per user, counted in
  `daily_usage` (`announce`, `reply`); warning levels at about half. The reply length cap is what keeps
  leaders' reading load bounded, since leaders read every reply. Values in `shared/src/limits.ts` and
  `shared/src/warning-levels.ts`.
- **Unread:** `announcement_reads.last_read_at` drives an unread badge (published announcements never opened,
  or with replies from others newer than the reader's last visit) and a "new" mark on those replies.
  `GET /api/announcements/:id` of a published announcement records the read, after working out which replies
  are new; so do replying and publishing (the author has read their own). Announcements published before a
  member's account was created aren't unread for them (a new student isn't greeted by a badge for every old
  notice), though replies after they joined are. Leaders see how many
  of the class have opened an announcement ("已讀 14/20"), not who: reading an announcement isn't something to
  be checked up on (in the spirit of D14). "Of" is the diary members other than the author.
- **Encryption:** bodies, replies and recordings are sealed with a per-announcement DEK wrapped by
  `DIARY_KEYRING`, so the service lives in `server/src/services/diary/announcements/` and the keyring lint rule
  stays as it is. The "no plaintext for SYS_ADMIN" test covers the new GET endpoints automatically. Titles are
  plaintext, like entry titles.
- **Activity:** `announcement_published` and `announcement_reply` events (metadata only), for the activity
  summary and the warning levels. Reading isn't recorded in the read audit; that log is for leaders reading
  diaries.
- **One screen with 開放日記:** announcements and shared entries live in one tab, 班級 / "Class" / "Lớp" (planned
  as 課堂 and merged with D38's 班級 on 2026-12-01), the 開放日記 screen. It is the existing month feed with a type
  filter (全部 · 公告 · 開放日記) beside the day and author filters; pinned announcements, then pinned entries
  (D36), sit above the feed. Cards show their type, so an announcement (leader's name, 🔊 if recorded, reply
  count) doesn't read as an entry. Tabs stay within five (FRONTEND.md §3). The tab's badge counts unread
  announcements only (shared entries have no unread state for readers).
  - The API stays two lists: `GET /api/announcements?month=` matches `GET /api/documents/open?month=`, and the
    screen merges the two by date (announcement `published_at`, entry `first_submitted_at`). A combined endpoint would
    mix two read rules in one query for no gain. The month is the reader's month of `published_at`, in their own time zone (D45); pinned
    announcements come back separately (`pinned`, every month) and are left out of the month's list, and a
    leader's own drafts come back as `drafts`.
- **SYS_ADMIN** lists and deletes announcements through `/api/admin/announcements` (metadata only: title,
  author, state, times, pin, reply count), in a module outside `services/diary/`, like document management.
- **Polling:** the badge refetches every minute while the app is visible, like the old requests badge. No
  push notifications (D27: web push is blocked on Android in mainland China).

### 8.13 Voice recordings and transcription (D33)

A leader can record the announcement instead of typing it. The recording is kept and the class can play it;
the transcript becomes the announcement's text, which the leader corrects before publishing.

- **Recording:** in the browser with `MediaRecorder`, at a modest bitrate (`audioBitsPerSecond: 32000`, which
  browsers treat as a hint). Chrome and Android produce WebM/Opus; iOS Safari produces MP4/AAC. Both are kept
  as recorded: transcoding would need ffmpeg on the server (a new dependency), so we first check on real
  phones (with D10) that each plays the other's format, and decide on transcoding only if one doesn't.
- **Caps:** 10 minutes and 8 MB per recording (`shared/src/limits.ts`), shown as a countdown while
  recording; the server refuses larger bodies (413) and checks the magic bytes (WebM `1A45DFA3`, MP4 `ftyp`).
  One recording per announcement; recording again replaces it after a confirm.
- **Upload:** `PUT /api/announcements/:id/audio` takes the raw `audio/*` body (a Fastify content-type parser
  with a per-route body limit; no multipart dependency). Uploading and transcribing are separate calls, so a
  failed or slow transcription never loses the recording, and the leader can retry or type instead.
- **Playback:** the app fetches the audio through `api()` as a blob and plays it from an object URL. That
  keeps the session cookie and error handling in one place and avoids Safari's need for byte-range responses
  on a direct `<audio src>`. Responses are `Cache-Control: no-store`, and the service worker never caches
  `/api/` (§8.7), so recordings don't stay on devices. Recordings also count towards the author's storage.
- **Transcription:** `POST /api/announcements/:id/transcribe` with `{language: en | zh}`. The leader picks
  the language before recording (English or 中文; the default follows the interface language). The server
  decrypts the stored recording and sends it to `ctx.transcriber`, set up like the translator:
  `TRANSCRIBE_API_URL`, `TRANSCRIBE_API_KEY`, `TRANSCRIBE_MODEL` (all three or none), an OpenAI-compatible
  `/audio/transcriptions` endpoint called with Node's `fetch` and `FormData` (no new dependency), a 60-second
  timeout, faked in tests (`FakeTranscriber`). Without it, `features.transcription` is false: recording and
  playback still work, and the transcribe button is greyed out.
  - A glossary of Buddhist terms goes in the provider's `prompt` field, which improves their accuracy.
  - **Chinese comes back in Simplified characters** from most speech models. The transcript is converted to
    Traditional before it reaches the editor; how (an OpenCC library, a runtime dependency to approve, or a
    pass through the translator) is open until the provider is chosen.
  - The result is inserted into the draft at the cursor (or replaces an empty body); nothing is published
    automatically.
  - Capped at 20 transcriptions per leader per hour (`TRANSCRIBE_LIMITS`; cost control, doesn't flag).
    Failures answer 504 `transcription_timeout`, 502 `transcription_failed` or 503
    `transcription_unavailable`; the audio, the transcript and the provider's error body are never logged.
- **Privacy:** PRIVACY.md must say that recordings are stored encrypted, played to the class, and sent to the
  transcription provider when the leader asks for a transcript. Choosing the provider is open, like the
  translation provider's (check what it keeps, and that it is reachable from Hong Kong).

### 8.14 Voice notes on leaders' entries (D35, agreed 2026-11-15)

A COURSE_LEADER can record short voice notes on their own diary entry, for the class to play. A note is part
of the entry, like its text: it goes out with 提交/更新 and reaches exactly the readers the entry does (§7.1),
so students hear it once the leader shares the entry. Students can't record. Announcements (D32, D33) are set
aside for now; when they return they should reuse this recorder and player.

- **Caps (`shared/src/limits.ts`):** 6 notes per entry (`ENTRY_LIMITS.audioNotes`), 2 minutes each
  (`audioMs: 120000`), 1.5 MB each (`audioBytes`), and 40 uploads per user per day (`DAILY_LIMITS.audio`,
  warning level 20). These are boundaries against a hijacked account, not a limit on how much a leader says,
  so they sit well above honest use. Re-recording counts as an upload; the daily cap is what bounds storage,
  since there is still no quota (D25). Notes count towards `storageBytes`.
- **Recording (MP3 everywhere, changed 2026-11-16):** browsers' own `MediaRecorder` formats differ (Safari
  MP4/AAC, Chrome MP4 with AAC or Opus, Firefox and some Androids WebM), and not every phone plays every one.
  So the app records through Web Audio (an `AudioWorklet`, `web/src/screens/diary/pcm-worklet.js`) and
  encodes MP3 itself with LAME (`@breezystack/lamejs`, LGPL-3.0, named with its source on 我的), mono at
  48 kbps (about 6 KB a second, 720 KB for two minutes). The encoder loads only when a recording starts, so
  students never download it. iPhones start audio only from a tap, so the 錄音 tap creates
  the audio context (`unlockAudio`). The length is counted from the samples. The microphone's first second is discarded ("麥克風準
  備中…") and the start fades in over 20 ms: a headset measured on 2026-11-16 sent about a second of
  full-scale clicks while it started up; the countdown starts after that. No server transcoding (no
  ffmpeg: decoding untrusted media on the server is a risk we don't need). A countdown from 2:00 stops the
  recording at the limit; the leader listens back, then keeps it, records again or discards it. Playback
  plays a downloaded copy from memory (`media-src blob:` in the CSP), since Safari won't play straight from a
  server that doesn't answer byte-range requests. Recording and playback on iPhone and Android are checked on
  real phones (with D10).
- **Server checks:** a per-route body limit refuses anything over `audioBytes` (413 `payload_too_large`); the magic
  bytes decide the type, and only MP3 is accepted (an `ID3` tag, or an MPEG Layer III frame header), otherwise
  400. The duration comes from the
  client (reading it from the file would need a parser), so it is checked to be 1..120000; the byte cap is
  the real guard. Only a COURSE_LEADER uploads, and only to their own entry (403 otherwise; 404 for someone
  else's entry). A leader made a NORMAL_USER keeps their notes and may still remove them.
- **Draft and submitted (D35):** a new note is stored straight away with `pending = add`; removing a
  submitted note marks it `pending = remove` (an unsubmitted one is deleted outright). Readers and other
  leaders get the submitted set (`pending` NULL or `remove`); the owner's editor works on the working set
  (`pending` NULL or `add`), and the 6-note cap counts that set. 提交/更新 applies the pending changes in its
  transaction. Pending audio makes a submitted entry `submitted_with_draft` like a text draft does, and an
  更新 that changes only audio is a change: it counts toward the update limit and clears a leader's unshare
  (§7.2). History versions keep text only, so an audio-only 更新 adds no version.
- **Playback:** the read view lists the notes under the body, each with play/pause, elapsed time and length
  (from `duration_ms`). The audio is fetched through `api()` as a blob only when play is first tapped (saves
  mobile data) and played from an object URL, which keeps the session and error handling in one place and
  avoids Safari's byte-range needs. Responses are `Cache-Control: no-store`; the service worker never caches
  `/api/`, so recordings don't stay on devices. Playing isn't recorded anywhere (D14); a leader's read of the
  entry is already in the read audit.
- **Encryption:** sealed with the entry's DEK, AAD `document:{id}:audio:{audioId}`, in
  `server/src/services/diary/`, so the keyring rule and the "no plaintext for SYS_ADMIN" test apply as they
  are. SYS_ADMINs see no audio; deleting an entry or user deletes its notes.
- **Accepted gap:** a voice note can't be read by a deaf member or translated; no labels and no
  transcription for now (D35).

### 8.15 Leaders' colours (D36, agreed 2026-11-16; pinned entries removed 2026-12-01)

- **Pinned entries are gone (2026-12-01):** leaders pinned their own shared entries to the top of 開放日記 as a
  stand-in for announcements; pinned announcements (§8.12) do that now. Migration 0017 drops
  `documents.pinned_at`. The colours below stay, for review with the rest of the colour coding.
- **Leaders' colours:** each current class admin (leader or TA) has a number in the order their accounts were made
  (`EntryAuthor.leaderColour`, `SubmittedComment.authorColour`, and `leaderColour` in `GET /api/me` for a
  leader's own comments and entries); students get null. The app maps it onto six `--leader-*` tokens
  (FRONTEND.md §2.1), so a leader's name, entry edge and comment cards keep one colour. Numbering rather than
  hashing the ID means a handful of leaders never share a colour; a seventh shares the first's. Demoting a
  leader renumbers those added after them. The name still reads 「…導師」, so colour is never the only sign.
- **Own entries:** outside 我的日記 (開放日記, 批閱), the reader's own entry is tinted and marked 我的.

### 8.16 Homework and TAs (D41, agreed 2026-12-01)

Class admins (leaders and TAs) post homework prompts; students answer them in their notes; class admins read
and comment. Everything is guided: nobody is graded, and it's up to each student how much they take part.
UI labels below are English first; the Chinese and Vietnamese are drafts for review.

- **TA role** ("TA", 助教, Trợ giảng): a fourth role. A TA does everything a COURSE_LEADER does to run the
  class (announcements and homework prompts, pinning, recordings, deleting replies and announcements,
  unsharing shared entries, recitation settings, voice notes on their own entries, the review
  screens) **except read entries sent to leaders and not shared** (§7.1). A TA keeps a diary, which leaders
  read like a student's. TAs aren't expected to do homework but may. "Class admins" means leaders and TAs; it
  is a term for these docs, not a UI label. TAs get the leaders' shorter remembered-device expiry (§8.2),
  since they read others' writing, and a colour number (§8.15), which now counts class admins.
  - `documentView` gains the rule; every review query (`/api/leader/documents` and its unread count; until D42
    also the day, calendar and 學員 lists) must filter the same way, through one SQL helper, and integration tests check that a TA's lists,
    counts and direct reads never include an ordinary sent entry. Demoting a leader to TA hides those entries
    at once; their comments stay.
  - TAs' reads go into `read_audit` like leaders' (it also drives their unread marks); the columns keep
    their `leader_` names, which in the code mean "class admin", as the review screens' code names do.
- **Prompts:** an announcement with `kind = homework`, written in the announcement editor with the same limits
  (counts toward `announce`). It is published pinned (the author may untick that) and may have an optional
  **due date**. In Class it stays in the pinned section until the due date passes or a class admin unpins it,
  then sits in the feed by publish date. Its reply thread stays: students ask questions there, and everyone
  in the class sees them (D32).
- **Responding:** a **Respond** button (回應, Trả lời) on the prompt card in Class, on the prompt's own page
  (`/class/homework/:id`, also reached from a response's "Homework: …" link) and in a **Homework** list
  (作業, Bài tập) at the top of My notes. The prompt's author has no Respond on their own prompt. `POST /api/documents` with `{homeworkId}` creates the response,
  titled from the prompt, and refuses a second one (409, opens the existing one instead in the app). The editor shows the
  prompt above the writing. An ordinary entry can never become a response or the other way round, so writing
  meant for leaders only never reaches a TA.
  - My notes lists every published prompt the student hasn't sent a response to, **due date or not**, until
    they send one or unpin it themselves (`homework_unpins`; the prompt stays in Class). *Revised by D48:* To do
    holds only prompts not yet due. A draft response
    shows **Continue** instead of Respond.
- **Who can read a response:** the same choice as an entry (D37), worded for homework: **Only me** / **Leaders
  and TAs** (導師和助教, Người hướng dẫn và trợ giảng) / **Leaders, TAs and class** (導師、助教和同班學員,
  Người hướng dẫn, trợ giảng và cả lớp). Ordinary entries keep **My leaders**, and its hint says TAs don't
  see it. Taking back works as D37 (until a class admin comments).
- **Reviewed = read.** When a class admin other than the author opens a sent response, `homework_reviews`
  records it. Publishing a change makes it "sent" again until a class admin opens the new version, so the
  class admins' list shows what's new. *Revised by D48:* the student no longer sees that it was reviewed (they
  see only Sent), and nobody comments on a response.
- **Who has responded (class admins only):** per prompt, `GET /api/homework/:id/responses` lists every student
  with **Not sent** / **Sent** / **Reviewed** (and which class admins read it), linking to the response. A
  draft counts as not sent: drafts are the owner's alone. Class admins and other TAs appear only if they
  responded. Students never see anyone else's status.
- **The student's own status in Class:** the prompt card shows a line such as "My response: Sent" (D48: no
  Reviewed, no comment count), linking to it (`myResponse` on the announcement). Not the response itself.
- **Shared responses** are labelled as homework with the prompt's title in Class, and the prompt card shows
  "3 shared responses", opening them together.
- **Read counts:** unchanged. Announcements and prompts keep the "seen by N" count for class admins (§8.12).
- **SYS_ADMIN:** prompts appear in the announcement metadata list and responses in the document list, marked
  as homework; never content.

### 8.17 One Class tab; the Diary is your own writing (D42, agreed 2026-12-09)

Review (批閱) merges into Class, and the first tab goes back to Diary. Everything written *for* the class
starts in Class; the Diary holds what you wrote.

- **Tabs:** everyone has Diary · Class · Me (plus 持誦 when switched on, §8.5). Class admins land on Class;
  `/review` redirects there.
- **Class for class admins:** the type filter reads Everything · Announcements · Homework · Shared, and a
  COURSE_LEADER also has **To leaders**: the month's entries sent to leaders only (not shared, not homework).
  Those appear **only** under that filter, never in Everything. A TA has no To leaders (they can't read
  those entries; homework responses are under Homework). **Unread (n)** is the old review list of what this
  class admin hasn't read since it was last submitted (90 days), paged, in place of the month. The calendar
  and the authors list work on whatever the filter shows. Entries show as in review: the other class admins'
  comments, my comment and Stop sharing.
- **API:** `GET /api/leader/documents` takes `?month=&audience=leaders` (the To leaders month) or
  `?unread=true` (paged). The day, student-month, calendar and 學員 lists served only the Review screen and
  are removed.
- **Homework (slice 41):** an unanswered prompt shows once, in **To do** at the top of Class (*D48: only while
  upcoming, due today or later, or posted in the last two weeks if undated*), with Respond / Continue and Hide, until answered or hidden; then it returns to its place
  (pinned until due, then the feed). The Diary loses its homework list. Respond opens the editor from Class.
- **The Diary (slice 41):** a filter **Diary entries** (default) / **All my writing**, which adds Class entries
  and homework responses. Announcements and prompts are class upkeep and never appear there. Sent entries carry their
  audience ("To leaders", "Shared").
- **Writing in Class (slice 42):** **+ Write** opens, for a student, the entry editor with the class chosen;
  for a class admin, a choice of Announcement, Homework or Entry. The Diary editor keeps its who-can-read
  choice; with several classes it names the class (one class per entry, chosen from those the writer is in).

### 8.18 One entry a day, everyone comments, a global day, several classes, kept accounts (D43–D47, agreed 2026-12-10)

The class now spans the world rather than East Asia, and dialogue matters more than the lighter
administration that kept comments to class admins. UI labels below are English first; Chinese and Vietnamese
are drafts for review. Items marked *proposed* are suggestions not yet confirmed. The numbers are a first
guess, to change if people find them too tight.

**D43: where you write decides who reads it; one Diary entry a day, and one entry a day per class.**

- **The Diary is private by default.** A Diary entry starts as Only me and may be sent to leaders or shared
  with a class later, with the who-can-read choice as now (D37).
- **Writing in a class is writing for the class.** An entry written from Class (+ Write → Entry) is for
  everyone in that class. Its editor has no who-can-read choice: **Post to class** (with a confirm the first
  time) both sends and shares it, then **Save** / **Publish changes** as for any sent entry. It can be taken
  back to an unposted draft until someone else comments (as D37), but it never becomes a private or
  leaders-only Diary entry. Homework responses keep their own choice (D41) and are outside these rules.
- **Class drafts carry over.** A Class entry can be saved as a draft before it's posted. A draft not posted
  on the day it was started is carried into that class's next **Today's entry**: when the writer opens it
  and the class has no entry of theirs for the day, their newest unposted Class draft moves to the day,
  text and all, and they continue the thought or erase the text. It moves by changing its `diary_date`,
  which only a Class draft never posted may do: it was never sent, so nobody has seen its date. An entry
  posted and then taken back has been seen and keeps its date (`access_decided_at` is set by posting, so it
  tells them apart); if the class already has the day's entry (a shared Diary entry), the draft waits.
  Diary drafts keep their date, as before. The app asks `POST /api/documents/today/class` when + Write →
  Entry is tapped; it answers today's entry, the carried draft, or null for a new one.
- **A class admin stopping sharing of a Class entry** sends it back to its author as a draft: the class no
  longer sees it and the author's editor opens on what was sent. Leaders still read it as a sent entry,
  its comments stay, and it keeps its day's place. **Publish changes** with a change shares it with the
  class again (unchanged text is refused, as D29); there is no other way back and no other audience.
- **The rule per day** (the writer's own day, D45; leaders and TAs alike; homework responses never count):
  - one **Diary entry**, whatever its audience (private, leaders or shared);
  - one **entry per class**: either one written in that class, or a Diary entry shared with it. Sharing a
    Diary entry with a class uses up that class's entry for the day.
- **Explaining it without words:** once the day's Diary entry exists, the Diary's **+ New** reads
  **Today's entry** and opens it. Once a class has the day's entry, that class's **+ Write → Entry** reads
  **Today's entry** and opens it (wherever it was written). In a Diary entry's who-can-read choice, a class
  that already has the day's entry is greyed out, with a short reason, as the other unavailable choices are
  (D37). After the rollover everything is open again.
- **Data model:**
  - `documents.origin ENUM(diary, class, homework)`, fixed at creation. A homework response is `homework`
    (built 2026-12-10): a deleted prompt clears `homework_id`, and the response must still stay outside these
    rules rather than collide with that day's Diary entry. Entries from before D43 on the test server that shared
    a day with another by the same writer took the same state in migration 0021 (one per day stays `diary`, a
    shared one first), so nothing was redated or lost. A CHECK keeps a posted Class entry shared:
    `origin <> 'class' OR first_submitted_at IS NULL OR access = 'course' OR unshared_by_leader_at IS NOT NULL`.
  - `UNIQUE (owner_id, diary_date) WHERE origin = 'diary'`: one Diary entry a day.
  - `UNIQUE (owner_id, diary_date) WHERE origin = 'class'`: one Class entry a day, posted or not (per class
    once there are several, below). A homework response opened from Class never takes the day's place.
  - The CHECK holds through a leader's unshare (`unshared_by_leader_at` is set) and through Publish changes,
    which clears that flag and sets `access = 'course'` in the same update.
  - `UNIQUE (owner_id, diary_date) WHERE origin <> 'homework' AND (access = 'course' OR unshared_by_leader_at
    IS NOT NULL)`: one entry a day for the class, however it got there. (With one class this index is the
    per-class rule; D46 moves it to `document_shares`.) An entry a leader stopped sharing keeps its day's place, so
    writing another can't get round the leader; an author's own unsharing frees it.
  - The day counted is the entry's `diary_date`, the day it was written, not the day it was shared. Sharing
    yesterday's Diary entry today is allowed if the class has no entry of yours for yesterday. This keeps the rule a plain
    index; counting by the day of sharing would need a counter in `daily_usage` instead.
- **Refusals** are 409s carrying the other entry's ID, so the app can open it: `day_has_entry` (a second
  Diary or Class entry), `day_has_shared_entry` (sharing a Diary entry with a class, or posting a Class entry,
  when that class already has the writer's entry for that date). The buttons and greyed-out choices above
  mean users rarely meet them.
- With several classes (D46), a Class entry belongs to the class it was written in (`class_id`), and the
  limit is per class: a student in A and B may have one entry in each per day, plus their Diary entry.
- Daily caps: the `create` cap and warning go, since these indexes allow at most two new entries a day.
  `submit` stays as a backstop against send/take-back cycles, lowered to 10 (warning 5). `update` stays
  at 50 (it protects the 3-version history).
- The 5,000-character cap now bounds a whole day's writing in each place. That fits its purpose (the
  leader's reading load, lean entries) and needs no change.
- Later, if writers want more private entries, Diary entries never sent can be exempted from the first
  index. Nothing is built for it.

**D44: everyone who can read an entry may comment, once, by the same rules, and comments have no replies.**

- Previously only class admins commented, to keep administration simple at the expense of dialogue. Now
  **anyone who may read a sent entry** may write **one comment** on it: leaders, TAs (on what they can read,
  §7.1) and, for an entry shared with the class, classmates. A comment is a response to the writer. The
  author may comment on their own entry **any number of times**.
- **One set of rules for every comment** (2026-12-10). Whoever writes it, a comment is the same: one per
  reader per entry (the author any number), no photos, up to 1,000 visible characters, 30 submitted a day
  (warning at 15), and any class admin may unpublish it. Class admins differ from members only outside
  comments: they write and manage announcements, unpublish comments and stop sharing entries, and leaders
  read the entries sent to leaders (which stay in the Diary section, §7.1), so they are the ones who comment
  there. This replaces the earlier per-entry limits for leaders' comments (2 photos, 5,000 characters).
- **No reply chains.** There's no reply to a comment, no threads and no @-mentions. Each reader has one
  comment per entry, which they can edit, take back to a draft or resubmit, exactly like a leader's comment
  today (`UNIQUE (document_id, author_id) WHERE NOT by_owner`). Readers can't answer one another, and each
  has said their piece once, so a disagreement between readers can't escalate in public. Whoever wants a conversation can write their own entry.
- **The author's comments** (added 2026-12-10): the author may add as many comments as they like to their
  own sent entry, for an afterthought, a thank-you or an answer to the readers as a whole. Each is its own
  card in time order, with no link to any reader's comment, so the page stays one conversation around the
  entry rather than threads. The author edits, takes back or deletes each one; `comments.by_owner` marks
  them (set at insert, so the one-per-reader index can skip them). Each has the limits above, and they count
  toward the daily comment cap and warning like any comment. They never mark the entry as having
  someone else's comment, so they don't stop the author taking it back (D37). Class admins can unpublish
  them like any comment. (D19 already let a leader comment on their own entry; this extends it to everyone,
  without the one-comment limit.)
- Readers see every submitted comment under the entry in the order sent, each with its author's name.
  Entries sent to leaders only (not shared) are read by leaders, so only leaders comment there.
- **Class admins can unpublish a comment.** A leader, or a TA who can read the entry, unpublishes a
  submitted comment. It goes back to its writer as a draft marked "unpublished by a class admin" (columns
  `unpublished_by`, `unpublished_at`). The writer can edit it and send it again; sending unchanged text is
  refused, as with D29's unshare. The admin action is recorded as a `comment_unpublished` activity event
  (metadata only).
- Limits in code: `DAILY_LIMITS.comment = 30` and `DAILY_WARNINGS.comment = 15`, and `COMMENT_LIMITS.chars
  = 1000` in `shared/src/limits.ts`. The comment editor has no photo button and the reply box's counter
  (from 800). The server refuses a comment holding a photo.
- Consequences: taking an entry back to Only me (D37) is refused once *anyone* else, a classmate included,
  has sent a comment. A deleted account's comments stay, marked Former (D47). Comments remain translatable
  (§8.6).
- Authorisation: the `Comment` action, and `PUT /api/documents/:id/comments/mine`, move from class
  admins to "can read this entry and isn't its author" (the route's guard becomes `ReadOpenDiaries`). The
  author's comments are `POST /api/documents/:id/comments` and `PUT`/`DELETE
  /api/documents/:id/comments/:commentId`. Unpublishing is a new
  `POST /api/documents/:id/comments/:commentId/unpublish`, for class admins who can read the entry.

**D45: a global audience, so the day is the writer's own.**

- **The writer's device decides the day.** The app sends the device's IANA time zone (`Intl` in the
  browser) as `X-Time-Zone` on every request. The auth hook checks that the zone is real and keeps the
  latest one, canonically named, in `users.time_zone`; services read it there (`services/day.ts`), so none
  needs the request. A missing or unknown zone is ignored: the saved one applies, or UTC if none was ever
  sent. Trusting the device is accepted (D45 replaces the "never
  from the client" rule of D22): at worst a writer moves their day by a few hours, and the date is still
  never picked.
- **A day starts at 04:00 local time**, so writing after midnight still belongs to the evening before.
  A user's day is the local date, or the day before while the local clock reads before 04:00, in one
  shared helper used by client and server (`dayOf`, `dayStart`, `nextDayStart` in `shared/src/day.ts`),
  unit-tested across zones and daylight-saving changes.
- What uses the writer's day: `diary_date` (still set by the server, at creation), D43's one-a-day rule,
  every daily cap and warning (`daily_usage.day`; `resetsAt` is the next local 04:00) and 報數 count dates
  (D23; the recitation page is off for now).
- What uses the reader's own zone, by the plain local date from midnight (`localDate`, 2026-12-26; was the
  04:00 day), so a post is listed under the date shown on it: times shown, "today" on the calendar, the month a
  list opens on, and the day and month an announcement was published or an entry posted (the server's month
  lists too). A homework due date still passes when the reader's 04:00 day after it starts, and the SYS_ADMIN
  activity summary counts "today" and "this week" in the viewing admin's 04:00 days.
- **報數 follows the user's day too** (2026-12-10): a report's count date, the 4-day backdating window and
  "today" on the page are the user's own day, and the auto-submit runs at each user's own 02:00 (an
  hourly job picking the users for whom it is 02:00, from `users.time_zone`). A change of what is recited
  applies from the day of whoever makes it. The page is off, so this is built when it comes back, not in
  Phase L.
- Wording: "It resets at 4 am", with no city named.
- **English is the default language** (was 繁體中文): a new visitor and a new account start in English, and
  switch to 繁體中文 or Tiếng Việt in the language switch.
- Future questions (not now): the hosting region (D9, Hong Kong; likely Australia), the alert mailbox
  (D27: QQ/163 suited mainland China) and whether web push is worth offering outside China (D27).

**D46: several classes (designed 2026-12-10; built 2026-12-27 as D53, §8.20, which says what changed: no
`document_shares` table, and an Everyone group).**

The case to get right: a leader leads classes A and B, and a student is in both.

- **Sending to leaders asks nothing about classes.** "My leaders" means every leader of every class the
  author is in, each counted once. The student in A and B sends to leaders and their leader reads it once;
  nobody is asked which class.
- **Sharing names the class only when there's a choice.** Sharing a Diary entry opens the class choice
  only when the author is in more than one class. A Class entry is shared with the class it was written in.
  A homework response belongs to its prompt's class.
- Data model:
  - `classes (id, name, created_at)` and `class_members (class_id, user_id, role ENUM(student, ta,
    leader))`, so a role can differ per class. (Today's global roles become the default membership role;
    D11 "courses dropped" is reopened by this.)
  - `announcements.class_id`. Homework responses get their class from the prompt.
  - `documents.class_id NULL`: set for Class entries (the class it was written in), null for Diary entries.
  - `document_shares (document_id, class_id, owner_id, diary_date, shared_by, shared_at,
    unshared_by_leader_at)` says which classes. A Class entry gets its row when posted; a shared Diary entry
    when shared. D43's per-class rule becomes `UNIQUE (class_id, owner_id, diary_date)` here (owner and date
    copied from the entry when it's posted or shared; a sent entry's date never changes); a row a leader unshared stays, holding its place.
    `access = course` stays as "shared with at least one class". An entry is shared with one class through the UI at first; the table allows several
    later without a migration. A leader or TA of class A stops sharing with A only. `access` keeps
    `private | leaders` (and `everyone`, still not offered).
- Who reads what:
  - Leaders: entries sent by members of any class they lead.
  - TAs: entries shared with a class they help in, and homework responses to that class's prompts.
  - Classmates: entries shared with a class they belong to.
  - Comments (D44): readable by everyone who can read the entry, so comments on an entry shared with A and
    B are seen by both classes.

**D47: accounts are never removed; Former marks a deleted account.**

- **Deleting a user marks the account and removes nothing.** `users.deleted_at` is set. Their entries,
  comments, replies, announcements, count reports and drafts stay under the same ID, so what others read
  keeps its context; drafts stay unseen, as before. The account can't be used again: its sessions and
  remembered devices are revoked, and its password, authenticator and email are cleared, so neither a
  sign-in nor a password reset can reach it. The username stays taken. Name and photo stay, to show with
  their writing. The last two SYS_ADMINs can't be deleted (D50); batch delete marks each student the same way.
- **How it shows:** wherever a deleted account's name appears (entries, comments, announcements, replies,
  lists), its icon is greyed and "Former" follows the name. Leaders' colours give way to the grey.
- **Role changes (agreed 2026-12-10, simpler than a second meaning of Former):** people are shown as they are
  now. A comment or announcement shows its writer's current name, colour and badge; a leader who becomes a
  member simply shows as a member on everything they wrote. Former then means one thing, a deleted
  account, and nothing stores the role someone had when they wrote. Since D44 gives every comment the same
  rules, that role no longer matters for anything. (The alternative, Former also after a lowered role,
  needs the writer's role saved with every comment, announcement and entry.)
- Deleted accounts are left out wherever the class is counted or offered: the author filters, the leaders
  an entry is sent to, and seen counts such as 已讀 14/20. The SYS_ADMIN user list hides them unless a
  filter asks for them.
- Later, if wanted: tools for a SYS_ADMIN or class admin to remove a deleted account's writing. A SYS_ADMIN
  can already delete entries one by one (D24). Replaces D18 and the spec's "deleting a user deletes all
  their documents".

### 8.19 Signing in without passwords; SYS_ADMIN as a switch (D50–D52, agreed 2026-12-27)

The rules are in the spec (§2, §4.1–§4.3). This section holds the reasons, the stored data and the move from
passwords on a server that is already in use. **Built so far: D50, D52, the SYS_ADMIN password rules and emailed codes (slices 47–50).** Passwords (§8.2) work
beside them until slice 53.

**Why.** People should have as little new to remember as possible. Outside China everyone has an email. In
mainland China many don't, but they talk to their class admin on WeChat; about 20 people at most are expected
to need that route.

| Considered | Decision |
|---|---|
| SMS codes | No. Sending to mainland China needs a registered sender and message templates; delivery without them is best effort |
| WeChat login | No. It needs an approved website app on WeChat's platform; the class won't register for one |
| Passkeys | Not now. On Android they often rely on Google services, which many phones in China lack. Possible later for SYS_ADMINs, as they resist fake sign-in pages |
| Links instead of codes | No. WeChat opens them in its own browser, so the sign-in lands in the wrong place |
| An optional password for members | No. An account is as weak as its weakest way in, and the reset process would have to stay |
| No password for SYS_ADMINs either | No. A password keeps sign-in independent of the mailbox: with email codes, one break-in (a mailbox whose account also syncs the authenticator) could give both factors, and an email outage would lock every admin out |

**D50: the SYS_ADMIN switch.**

- `users.is_sys_admin BOOL`, independent of classes (revised after D53): a new server has no class when its first admin
  is made, and leaving a class must not end someone's admin rights. `role` keeps only the highest class role. `hasCapability` becomes the class role's capabilities plus the admin ones when the switch is on;
  `documentView` looks at the class role alone, and gives `metadata` only to the management endpoints.
- Class roles are in `class_members` (D53); the switch stays on the account.
- Everything that tests `role = SYS_ADMIN` must follow the switch: the authenticator requirement
  (`initialMfaState`), the 30-day device limit, alert recipients, the last-admin rules, the CLI and the seed. Missing the
  first would silently drop the second factor, so it gets its own test.
- For apps installed before slice 49, `/api/me` and the user list still send `role: SYS_ADMIN` for anyone with the switch,
  beside `highestRole` and `isSysAdmin`; and a user saved with a `role` but no `isSysAdmin` means what it did then.
- Turning the switch on or off revokes the account's sessions, as a role change does. Turning it on
  gives them a new password, shown once. From slice 53, turning it off clears the password and
  requires a confirmed email or a phone number.
- The "at least two" rule applies to deleting and switching off, checked under the same lock as today's last-admin
  rule. Locking keeps today's rule (never the last usable one), so a hijacked account can always be stopped.
- **What it changes about privacy:** separation of duties no longer comes from the account type. The promise is
  that the switch gives no access to diaries. A SYS_ADMIN could still issue themselves a code for someone else's
  account, as they can reset a password today; the person's notice and the activity log make that visible.
  SECURITY.md and PRIVACY.md must say so.

**D51: codes and contacts.**

```
users          + is_sys_admin BOOL
               + email_verified_at NULL     -- an email signs in only when set, or if last_login_at is NULL (new account)
               + pending_email NULL         -- a changed email, until its owner confirms it
               + phone_lookup UNIQUE NULL   -- HMAC-SHA-256 of the number with country code, under PHONE_LOOKUP_KEY
               password_hash NULL           -- SYS_ADMINs only, once Phase M is finished
sign_in_codes  id, kind ENUM(email, confirm_email, join, issued, device), user_id NULL, address_hash, code_hash,
               attempts, expires_at, used_at NULL, issued_by NULL, used_device NULL, created_at
```

- `code_hash` is an HMAC that includes the row's ID. An emailed code is bound to the browser that asked: the
  response carries the row's ID, and the code works only with it, so nobody can use up another person's tries.
  An unknown address gets an ID too (`user_id` NULL) and no email. `address_hash` is an HMAC of the address, so a code can't
  confirm an address other than the one it was sent to, and "Send again" can check it is for the same one without a
  new CAPTCHA.
- **Limits:** per account, one email code a minute and five an hour, and five wrong codes of any kind in 15
  minutes block further tries, counted per address whether or not it has an account. Per IP, ten email codes a minute and sixty an hour:
  one a minute per IP would stop a class joining together on one Wi-Fi network, or behind one mobile carrier address.
- **Issued codes** (slice 52a, `services/issued-codes.ts`) are typed with the username in the password's box, through
  `POST /api/auth/login`: whoever has one needs no other page, and installed apps from before can use them. The password
  throttle covers wrong ones, and issuing clears it, since the person has often just used up their tries. Issuing replaces
  the last code. A row is kept 90 days, like the activity log, for its owner to see (`issuedCodes` in `/api/me`).
- **Who a class admin may issue for** (`classAdminMayIssue`): not only a student there with no confirmed email, but one who
  is nowhere more than a student, isn't locked, and wasn't put in the class by a class admin typing their username
  (`class_members.added_by`). Otherwise an admin could add any account to their class and sign in as it.
- A SYS_ADMIN's code unlocks a locked account and removes its password: it may be locked because someone else knew that.
- Locking an account or setting its password voids its codes; deleting also clears `phone_lookup`.
- Every sign-in checks `is_sys_admin` again when the code is used, not only when it was issued.
- Email codes go through `ctx.mailer`, addressed to the person, in the language their app is using, after the answer is
  decided: neither its time nor a failed send tells anyone whether an account exists. Production then needs `SMTP_URL`;
  without it the page says so and offers the password. Codes and addresses are never logged.
- **Sent from Gmail** (2026-12-27): there is no domain, so a dedicated Gmail mailbox sends, with an app password. Delivery to
  QQ and 163 isn't relied on: members in China use codes issued by hand (slice 52), which is why the rule there is "no
  *confirmed* email". If Gmail fails, remembered devices and SYS_ADMINs' passwords still work.
- **Changing a confirmed email** waits in `pending_email` until confirmed; the old address is then told, so a stolen session
  can't move the account quietly. An email typed by a SYS_ADMIN counts as unconfirmed.
- **New secret:** `PHONE_LOOKUP_KEY`. A plain hash of a phone number can be reversed by trying every number.
  Losing the key loses nothing: the hashes are rebuilt from the encrypted profiles.
- An authenticator someone other than a SYS_ADMIN has set up (optional, D12) is still asked for after a code.
- **SYS_ADMIN passwords** (14+ characters) are checked by a pure function in `shared/`, with a bundled list of common
  passwords, so nothing is sent outside and no dependency is added. A stored hash doesn't show its length, so an
  older password is checked when it is next typed (`password_outdated`). One that fails still signs in, and the app then
  reminds its owner until it is changed (agreed 2026-12-27: a reminder, so nobody is locked out).

**D52: usernames.** New accounts get `m-` and six random characters without look-alikes. A name in pinyin or a
cleaned-up email was rejected: it can expose an email, it never changes while names do, it clashes, and pinyin is
ambiguous (曾 is Zeng or Ceng). Name is required, so the username is never shown in its place to the class.

**Moving a server in use.** The server runs `ta-homework` at `5aebe5d` (migrations to 0023) since 2026-12-27.

- Sessions and entries are tied to the user's ID and the cookie holds only a random token, so changing profiles,
  roles or sign-in details signs nobody out and moves no entry. The web address must stay the same: the cookie
  and the installed app belong to it.
- An installed app keeps its old screens until the person taps Reload. The server therefore keeps the old
  sign-in request and response shapes until slice 53, and new fields are only added.
- Each slice adds before anything is removed, and is deployed on its own after a backup.
- Existing SYS_ADMINs keep their admin tools, sessions, password and authenticator, and get no class role by themselves:
  someone adds them to a class as TA. From slice 49 they are ordinary members of Everyone, so they read what is
  shared there.
- SYS_ADMINs can keep signing in with their username until they have an email or phone number on file.
- Existing emails count as unconfirmed, because a typing mistake could send a code to a stranger. Phone numbers are
  inside encrypted profiles, which SQL can't read, and many have no country code: people confirm theirs in the app,
  and the server writes `phone_lookup` then. A number already taken is refused, and a SYS_ADMIN sorts it out.

### 8.20 Classes and Everyone (D53, agreed 2026-12-27)

Builds D46 (§8.18) and adds a group that holds everybody. Class is now called **Community** (社群 / Cộng đồng); each
class I'm in is a tab there, then **Everyone**.

- **Everyone holds announcements and shared entries**, with the same rules as a class: one entry a day from each
  person, comments, Stop sharing. It has **no homework**. **Every leader and TA, of any class, runs it.**
- **Who manages what:** a SYS_ADMIN creates and renames classes and assigns leaders and TAs. A class's own leaders
  and TAs bring in its **students** with an invite link and may remove them, on its Members screen (§8.21). The user list isn't secret.
- **A role belongs to a class.** Someone can lead one class and be a student in another, and there they are only a
  student: they can't stop sharing, unpublish comments, delete posts or see who has answered homework.
- **Who reads:** a Diary entry sent to leaders reaches the leaders of all its author's classes (D46). An entry
  written in a class, or answering its homework, reaches that class's leaders only. Shared with a class, an entry is
  read by that class; shared with Everyone, by every member.
- **Leaving a class:** what the person shared there stays; its leaders no longer see what they sent to leaders only.

Stored data (migration `0024_classes`):

- `classes (id, name, created_at)`. Everyone is a row with a fixed ID (`EVERYONE_CLASS_ID` in `shared/`) and **no
  member rows**: membership and role there are worked out from the account (`roleIn` in `policy.ts`), so nobody can be
  left out. The app names it in the reader's language.
- `class_members (class_id, user_id, role student|ta|leader, joined_at)`.
- `users.role` stays, as the **highest** role the person has in any class, kept so by `syncRole` in
  `services/classes.ts`. It answers "runs some class" (session length, colours, running Everyone). A change of it
  signs the person out, as before.
- `announcements.class_id`, required and fixed when it's created.
- `documents.class_id`, null for a Diary entry not shared. **This replaces D46's `document_shares` table:** an entry
  is shared with one place at a time, and one column gives all the behaviour agreed, with a migration that only adds.
  Sharing one entry with several classes at once would need that table.
- **The upgrade** puts every account in one class named "Class" with the role it had, and every announcement and
  shared or Class entry in that class. A SYS_ADMIN can rename it.

**Archiving and deleting (agreed 2026-12-27; migration `0025_archived_classes`, `classes.archived_at`):**

- **A finished class is archived** by a SYS_ADMIN, who can bring it back. It leaves its members' tabs for their
  **Archive**, the last tab, shown to those who have one. They go on reading and commenting there, but nothing new is
  posted: no entries, shares, announcements or homework answers (409 `class_archived`, `classToPostIn`). It has no
  unread count, and it isn't offered when choosing a class.
- **Its leaders get nothing new:** they keep the Diary entries sent to them before it was archived (later edits to
  those included), but one first sent afterwards reaches only the leaders of its author's other classes. Bringing
  the class back opens those too.
- **"My leaders" is offered only to someone who has one:** another live account leading a class of theirs that
  isn't archived (`hasLeaders` in `/api/me`). It is a matter of what the app offers (`offersLeaders`); the server
  refuses nothing, since sharing sends the entry first. It stays on an entry already sent to leaders, and on a
  shared one with comments, where it is the only way to stop sharing.
- **Deleting is for a class made by mistake:** SYS_ADMINs only, and only while nothing is written in it, drafts
  included (409 `class_not_empty`), so it never destroys anyone's writing.

**Onboarding** is §8.21. Still later: class admins setting up a class that is staged before it opens.

### 8.21 Joining a class by invite link; City (D55, D56, agreed 2026-12-27, revised 2026-12-28; links built, requests with slice 52)

The rules are in the spec (§4.5).

```
class_invites  id, class_id FK CASCADE, created_by NULL, places, joined, created_at, expires_at, closed_at NULL
               UNIQUE (class_id) WHERE closed_at IS NULL
class_members  + invite_id NULL            -- how they joined, for the member list
               + added_by NULL             -- the class admin who added them by username (§8.19)
sign_in_codes  kind + 'join'
-- slice 52:
join_requests  id, invite_id FK, class_id FK CASCADE, contact_lookup, profile_ct, profile_nonce, profile_dek_wrapped,
               created_at, expires_at, answered_by NULL, answered_at NULL
```

- **The link** is `/join#<code>`. The code is the invite's ID with an HMAC of it under `SESSION_SECRET`: nothing secret is
  stored, and a class admin can show the same link again. Browsers never send the part after `#`, so it stays out of
  every request log; the page sends it in request bodies. The server draws the QR code, for the origin the page says it is on.
- **A join link is not a sign-in link** (§8.19 rejects those): holding it lets a new person in and signs nobody in.
- **Joining** (`joinClass` in `services/invites.ts`) locks the invite's row, checks that it is open and has a place, adds the
  member and counts them, in one transaction, so simultaneous joins can't pass the limit. Someone already in the class
  keeps their role and takes no place. Archiving a class closes its link.
- **A new person's details are never stored before the account:** the right code is answered with a proof (an HMAC of the used code's
  ID, good for 30 minutes), and the page sends it back with the email, Name and City. The account, its membership and
  the end of the proof are one transaction. The account has no password.
- **Limits:** a class joining together shares one connection, so the join routes' per-IP limits are loose. In their place
  each link may ask for twice its places in codes an hour (at least 10), beside the usual limits per address.
- **Same answer for everyone:** the page never says whether an email or phone number has an account. An existing email gets a
  code that signs in to its account. An existing phone number shows only to the class admin, and refuses a code.
- **A SYS_ADMIN's email** on a join page gets no code (D51). They sign in as usual and open the link again.
- **Telling class admins** reuses `ctx.mailer` and the retry pattern of alert emails, outside the request. Without
  `SMTP_URL`, or for an admin with no confirmed email, the badge is the only notice.
- **WeChat and iPhones:** WeChat's browser shows the "open in your browser" guide first, with the link kept. An app added
  to an iPhone's home screen may not share the browser's sign-in, so the last step says to sign in once more there
  if asked. To be checked on real phones before release.
- **City** isn't secret (anyone may see it), but is stored in the encrypted profile with the name. It shows in member
  lists, "Waiting to join" and the user list, not beside every entry. Required when joining; existing people start
  with none and are asked for it when they next open the app (slice 50).

### 8.22 Serverless hosting (D57, agreed 2026-12-28; built, not yet tried on AWS)

A new deployment, from scratch, on AWS Lambda Web Functions in the EU, with the databases at Neon. How to deploy it is in
DEPLOY-AWS.md. The current EC2 server stays as it is
and no data moves. Dev and prod are two copies of one template, each with its own database, keyrings and secrets.

```
browser → CloudFront ─ /*     → S3 (the built web app)
                     └ /api/* → Web Function (Fastify, arm64 zip) → PostgreSQL (Neon, pooled)
EventBridge Scheduler ─┐
sign-in emails ────────┴→ jobs function (ordinary Lambda)         → PostgreSQL (direct), SMTP
```

- **Why:** it scales to zero and grows without resizing a server. The cost is close to a production EC2 server's once a paid
  database is counted, so smoother growth and no server to patch are the main reasons, not price.
- **CloudFront replaces nginx and Caddy:** a response-headers policy carries the headers in `web/nginx/security-headers.conf`,
  and a CloudFront function sends screen paths to `index.html` (not custom error pages, which would also rewrite the
  API's 404s). `/internal/`, `/healthz` and `/readyz` aren't routed.
- **Only CloudFront may call the function:** endpoint auth `IamAuth` with origin access control and a resource policy naming the
  distribution. `TRUST_PROXY_HOPS` should be 2 (CloudFront, then Lambda); the trial checks it.
- **Limits are in the database** (`Throttle`, table `throttle_hits`) for every deployment: in memory they would be forgotten when
  the function scales to zero, and multiplied by the number of copies. One statement checks and counts, so simultaneous guesses can't
  pass together. Keys are stored as HMACs, because a typed username is often a password. The coarse per-IP limits stay in memory,
  so there they are per copy.
- **Sign-in emails** go to the jobs function, because AWS doesn't document work after a response. It is called the same way for
  known and unknown addresses, so timing still tells nothing (D51). The code and address are never logged; they pass through
  Lambda's own queue for at most 5 minutes.
- **Scheduled jobs** run in the jobs function through `runJob`. Alert emails go out every 15 minutes there, so a database that
  sleeps when idle can. The lock that stops a job running twice belongs to a transaction, so it also holds through a pooler.
- **Migrations** run once per deploy, as a CloudFormation custom resource before traffic moves (a failure undoes the deploy), and must keep working with the previous version so it can be
  rolled back to. The function never migrates at start-up (it has 10 seconds to begin listening).
- **Database connections:** a smaller pool per copy, a cap on copies (`MaxEnvironments`), and `sslmode=verify-full`, without which
  it refuses to start. Access isn't limited by IP: that needs Neon's Scale plan.
- **Secrets** are read at start-up from Parameter Store with the AWS SDK (a new runtime dependency, approved), never put
  in the function's environment variables. Keyrings are also backed up offline, apart from database backups.
- **Infrastructure as code:** plain CloudFormation in `infra/`. GitHub deploys by signing in as a role per environment, with no
  stored key; a permissions boundary keeps dev's roles from prod's secrets.
- **Unchanged:** Docker Compose for development and e2e, and `deploy/` for the EC2 server, with in-process timers.
- **Open:** the region (the team decides). Neon has Frankfurt and London; Web Functions launched in Ireland, and whether Frankfurt has
  them is to be checked. Apart, each query crosses between the two.

### 8.23 Practices (D59, built 2026-12-28; for the team to look at)

A Diary entry's writer can say which practices it touches on: Samantabhadra's ten vows and the Bodhi mind.

- **One list for everyone**, `PRACTICES` in `shared/src/practices.ts`, named per language in the string tables like
  recitations. Keys are append-only. Any number may be chosen.
- **Diary entries only**, also when shared with a class. Class entries and homework responses store none, whatever is sent.
- **Optional but suggested:** the editor asks "Which practices does this entry touch on?" with the whole list open in the
  page (it folds; a line that opened a sheet was too easy to ignore, 2026-12-29), and the first send
  of an entry with none shows the list in the confirmation it already has. Send works either way.
- **Stored** (migration `0033_practices`, which only adds columns) as plaintext keys, like the title, so someone with the
  database can see them, on private entries too. Like the title they wait in the draft until published. Changing
  only them counts as an update, but adds no history version, which holds text only.
- **Older installed apps** leave `practices` out of a save, which keeps the writer's newest choice.
- **No counts** or totals anywhere (D48). Filtering by practice isn't built.

### 8.24 Writing kept on the device (D60, built 2026-12-29)

So that a dead battery or lost mobile data doesn't take what was just written, and an entry can be written while travelling.

- **Autosave is to the device only**, in the diary, announcement and comment editors: about a second after a change (5 with
  photos) and when the app goes to the background, to the browser's IndexedDB (`web/src/lib/deviceCopy.ts`, through
  `useDeviceCopy`). Only the buttons send anything to the server: automatic saves would use up mobile data. So unsaved writing
  isn't on the writer's other devices.
- **A copy is deleted** by saving, "Leave without saving", Cancel on a comment, and signing out (Me asks first). One nobody came back
  for goes after 30 days.
- **The trade-off (agreed):** the copy isn't encrypted, so someone with the unlocked device and developer tools could read it.
  It is kept under its writer's ID, so another person signing in is never shown it. The service worker still caches no API replies.
- **Save without a connection** on a diary entry queues it (`queued` on the copy). The open editor, or `UploadQueue` from any other
  screen, uploads it as a draft when the connection returns; the app has to be open. Sending, posting and publishing are never
  queued: they reach other people, so their writer presses them online. Announcements and comments aren't queued either;
  they are kept, and need Save again.
- **Two devices:** a save carries `base`, the saved version it was written on. If the entry was saved from elsewhere since with other
  content, the server refuses with 409 `entry_changed`, and the app shows the choice: keep both (one below the other), this
  device's, or the saved one. No automatic merging. The same content passes, as that is a save whose answer got lost. A
  new entry refused because today's exists takes its text along to that entry in the same way. Apps from before leave `base` out and
  overwrite as before.
- **Dates (D62):** a new entry saved without a connection is dated by when Save was first pressed, not by when it arrives. The device
  sends that time and the zone it was in (`written` on create; the writer may have travelled since), and the server works out
  the day (`writtenDay` in `services/day.ts`) for `diary_date`, and uses the time as `created_at`. The time is the device's word, so one in the future or more than 30
  days back counts as now. This is the only way to date an entry other than now; sending it still dates it by then, as always.
- **One waiting entry a day (D62):** the first such Save moves the copy from `new:diary` to `new:diary:<day>` (Class entries likewise), so
  + Write on a later day starts another. Writing whose Save was never pressed has no day and carries on. If the day has an entry by
  the time it arrives, the choice above is offered there.
- **Opening the app without a connection** is §8.25.

### 8.25 Opening without a connection (D61, built 2026-12-29)

So that someone travelling can open the app, read their own diary and write, although the phone has closed it.

- **What is kept** (`web/src/api/kept.ts`, IndexedDB `diary-kept`): the last `/api/me` answer, without the CSRF token and issued
  codes, and my own month lists and entries as I open them. It follows the query cache, so the server's next answer replaces
  it and nothing extra is downloaded. Never classmates' entries, the class, admin pages, or others' comments on my entries:
  those are other people's words, and they may take them back. At most 60 entries, the last fetched.
- **When:** only on a device signed in with "Remember this device" (`remembered` in `/api/me`), and while "Keep my diary on this
  device" in Me is on (the default). Turning it off deletes what is kept.
- **Opening:** the app starts from the kept session at once and asks `/api/me` meanwhile, then again when the connection
  returns and every 30 s. It only opens the app: the session cookie still decides every request. The first change waits
  for that answer, as it brings the CSRF token. Kept entries show until the server's arrive; the editor first gives the
  server 4 s, so writing doesn't start on an old version (`base`, §8.24, catches it if it does).
- **Deleted** by signing out, by the server saying nobody is signed in (expired, signed out from another device, locked), by
  someone else signing in, and after 30 days without reaching the server, when the app is next opened. Writing not yet uploaded is
  apart from it (§8.24) and stays for the same person's next sign-in, except after signing out here.
- **Signing out without a connection** shows the sign-in page at once and remembers to end the session on the server when it
  can be reached (`finishSignOut`); until then the app never opens as that person again.
- **The trade-off (agreed):** nothing kept is encrypted, and a device signed out from elsewhere keeps its copy until it next
  reaches the server. Encrypting it would need a key on the same device, or a PIN at each opening.
- **Changes never wait** for a connection by themselves (`networkMode: 'always'` for mutations): they fail at once and say so. Only a
  diary entry's Save is queued.

### 8.26 Downloading writing (D63, built 2026-12-30)

So that people can keep what they wrote, and a class's leaders what the class wrote, apart from any one server.

- **Who:** everyone, their own writing, from My diary (Diary entries or All my writing). In Community only the class's admins,
  who get what its filters match (type, month or day, author) as far as they can review it: a TA gets no entry sent to leaders only.
  Students can't download classmates' shared entries, whose authors may stop sharing them. Either way: the month (or day) on screen, or all months.
- **What:** one Word file, oldest first: title, date, author, practices, homework prompt and formatted text with photos. Voice notes are left out (the file says how many there were). Every entry has its submitted comments and every
  announcement its replies, with who wrote them (the owner's choice, 2026-12-30: much of the meaning is there); never unsent drafts. My own entries are as my Diary shows them, unpublished changes
  included; in a class download everyone's are as last submitted.
- **How:** the server lists the matching IDs (`GET /api/downloads/mine`, `/class`) and gives one item per request, checking access
  again; the app builds the file (`web/src/lib/docx.ts`, `zip.ts`). So no request nears Lambda's time or size limits, and there is no
  new dependency. Nothing goes through the query cache or is kept on the device but the file. An item gone since the list was made is left
  out; any other failure stops the download.
- **Not reading:** a download marks nothing read, seen or reviewed, and isn't written to `read_audit`, which drives the unread
  lists (the owner's choice, 2026-12-30). So no record in the database says who downloaded what.
- **The trade-off:** the file isn't encrypted, and neither stopping sharing nor deleting an entry reaches it. The sheet says so to class admins.

### 8.8 Android fallback (only if D10 says so)

A minimal Kotlin WebView that loads the **remote** HTTPS site, not bundled assets. The site updates itself as
it does for every other user, so the APK only changes when the wrapper changes. It uses the same session
cookies, so no credentials are stored on the device. It needs a file chooser for image inserts. Self-update
follows §9, with a SHA-256 check and signer-match check before installing (§12.4).

### 8.9 Activity, Attention list and alerts (D26, D27)

- **Activity log:** routes record `activity_events` for the kinds listed in §5. Recording never breaks the
  request it describes (a failure is logged and the request carries on). Failed logins are recorded only for
  usernames that exist: a mistyped username is often a password typed into the wrong box. A device is "new"
  when the account hasn't signed in from the same coarse device label in 90 days. Metadata only: the same rule as
  logging (no content, comments, titles or profile fields), with a test that greps events for seeded
  plaintext. A nightly job deletes events older than 90 days. PRIVACY.md says what is recorded and for how long.
- **Attention rules** (pure, in `domain/limits/attention.ts`; the thresholds are constants in
  `shared/src/warning-levels.ts`, to tune after real use): a `limit_reached` for a daily cap (not the per-entry
  limits, which honest writers meet); `elevated_activity`, a daily warning level reached (D28); a burst of
  `login_failed` for one username; several `new_device` events in one day. A rule
  that fires creates one `alerts` row, not one per event, while an unhandled alert for the same user and rule
  exists.
- **In-app first:** the Attention list (badge with the unhandled count) is always on and is the source of
  truth. It works with no email configured.
- **Thresholds (initial):** 10 failed logins for one username within an hour; 3 new devices within 24 hours;
  per day 10 creates, 10 first submissions, 25 updates, 40 submitted comments. A daily warning is counted in
  `daily_usage` with the write and fires on the write whose count lands exactly on the level, so concurrent
  writes produce one event; the route records it after the commit. All in `shared/src/warning-levels.ts`.
- **Locking** can't target yourself, and two admins locking each other at once can't leave nobody able to
  sign in (admin rows are locked and counted in one transaction, as for demotion).
- **Email, optional:** when `SMTP_URL` is set, a scheduler task sends unsent alerts to every SYS_ADMIN's account
  email, with retries, at most one email per flagged user per hour, plus a daily summary. Sending never runs in
  the request that raised the alert, so a slow or failed mailbox can't affect users. Failures are recorded on
  the alert and shown to SYS_ADMINs. Emails carry the username and rule only, written in 繁體中文 then English
  in the same message (the server doesn't know a reader's language), from the server string table (§8.10).
  - Mailbox: the dedicated Gmail account that also sends sign-in codes (§8.19), with an app password
    (docs/DEPLOY-EC2.md §7). Sending from the provider's own domain avoids SPF/DKIM setup.
  - Dev and CI leave `SMTP_URL` unset (alerts stay in-app), and tests fake the mailer. A Mailpit container can
    be added to the dev compose file to see real emails locally.
- The admin screen shows the mode: "Email alerts: off", or on with the recipient count and last send.

### 8.10 i18n

`web/src/i18n/{zh-Hant,zh-Hans,en,vi}.ts` share a typed key set, so a missing key fails the type check. The server
returns error codes, not display strings. The app offers all four languages (D34, D58); the default is
English (D45, 2026-12-10; was 繁體中文; not built yet) and the choice is remembered on the device.

- **Vietnamese wording** is drafted with the code and reviewed by a Vietnamese practitioner. It is offered in
  the switch ahead of that review (changed 2026-11-14). A language can still ship unoffered (`OFFERED_LANGS`
  in `web/src/i18n/messages.ts`); `?lang=` then opens it on that device, and the switch keeps it there
  (`langPreview`).
  Buddhist terms follow Vietnamese Buddhist usage, not a literal rendering of the Chinese.
- **Simplified Chinese (D58)** is its own table in mainland wording, not a conversion at run time: a
  character-by-character one reads wrongly (登出 must be 退出登录; 注销 means deleting an account). Drafted from
  zh-Hant and waiting for a reader's review; a change to one Chinese table needs the same change in the other.
  Only the interface changes script: what people write is shown as written, and 翻譯 converts it on request.
- **The switch** shows four short labels (繁體 · 简体 · EN · VI, full names as tooltips) instead of full names,
  so it still fits at 360 px and 22 px text.
- **Fonts:** `:root:lang(zh-Hans)` puts the mainland (SC) fonts first. `:root:lang(vi)` uses the Latin stack (like `:lang(en)`), because CJK fonts' Latin glyphs handle
  stacked diacritics (ệ, ở) poorly. Vietnamese text read in the Chinese interface still falls back to the CJK
  font's Latin glyphs; check it on real phones and, if it reads badly, put a Latin font first in the zh stack
  too. Vietnamese strings run longer than English, so each screen's 360 px check runs in Vietnamese as well.
- **Alert email** stays 繁體中文 then English: it goes to SYS_ADMINs only.

The one exception is alert email, which the server writes itself. Its text lives in
`server/src/i18n/{zh-Hant,en}.ts`, with the same typed-key pattern: one subject and body per attention rule, plus
the daily summary. These two string tables are the only places user-facing wording lives, so wording reviews
cover just those files.

## 9. Observability and operations (§12.7)

- pino JSON logs. A request ID goes into the `X-Request-Id` header and appears in error toasts.
- Logs redact passwords, cookies, content, comments and profile fields. A test greps the captured logs for
  seeded plaintext.
- **Activity log** for SYS_ADMINs (§8.9), metadata only, kept 90 days.
- **Read audit log:** every time a leader opens an entry, the server records (leader, document, time). It's a
  security log for investigating a stolen leader account and is **not shown to diary owners** (agreed). It
  also gives each leader their own 未讀 list (entries they haven't opened since the last submission; last 90
  days, the log's retention; never their own entries), agreed 2026-10-15.
- Error responses use the shape `{code, message, requestId}`.
- **Health checks:** `/healthz` reports that the process is up. `/readyz` checks the DB, that migrations are
  current, and that the keyrings are loaded and valid.
- **Fail-fast config:** in production the server refuses to start if a secret is missing, malformed, or equal
  to a value from `.env.example`. It logs the variable name only.
- **Backups:** a nightly `pg_dump`, encrypted to an offline recipient. The restore is tested in CI. Keyrings
  are backed up separately.

## 10. CI/CD and deploy (§12.8)

- **`ci.yml`** runs on every push and PR: format → lint → typecheck → unit → integration (Postgres service) →
  build the server and web images and smoke-test the stack → gitleaks → `npm audit`.
- **Playwright e2e** runs locally in the pre-push hook, and on GitHub only when started by hand (`e2e.yml`;
  changed 2026-12-26, it was in `ci.yml` from 2026-11-14 but too slow for every push): against
  its own `docker compose` stack, in every language, at 360 px and 1280 px, including PWA install and an
  offline shell check. Run it before merging to `main` or deploying.
- **`release.yml`** runs on `v*` tags. It pushes an immutably tagged server image (with the web build inside or
  alongside) to a registry.
- **Deploy is written fresh.** It runs compose on the server with a TLS-terminating reverse proxy, and the
  `/internal/` paths are blocked at the proxy. A deploy backs up the DB, pulls the tag, migrates and checks
  `/readyz`. A one-command rollback returns to the previous tag. Hosting is planned for Hong Kong (D9).

## 11. Delivery plan

**Always deployable.** Every slice ends with `main` green and runnable: `docker compose up` brings up a working
stack, `/healthz` and `/readyz` pass, migrations apply from empty, and the seed loads. Nothing half-built is
reachable; unfinished routes simply don't exist yet.

### Phase A: backend first, proven by tests

Each slice delivers its API, its unit and integration tests (every role, allowed and denied), its seed data, and
its entries in the API explorer (D20), so it can be checked by hand before any screen exists.

1. **Skeleton:** workspaces, toolchain pins, lint/format/hooks, CI, compose dev stack, `scripts/dev-setup`,
   fail-fast config, structured logging with request IDs, error shape, `/healthz` + `/readyz`, migrations at
   startup, `AGENTS.md`.
2. **Core domain:** crypto keyring + DEK, authz policy table, sharing state machine, count input rules. Pure
   modules, unit-tested exhaustively.
3. **Users and auth:** schema, `create-sysadmin` CLI, CAPTCHA, login/logout, sessions and devices, register,
   forgot password, TOTP, rate limits, seed users. Activity events for logins, failed logins and new devices.
4. **SYS_ADMIN API:** users and roles, password resets, the lint rules keeping the diary keyring out of admin
   code, activity log and summary, Attention list, sign-out-all and lock, the scheduler (`job_runs`,
   advisory locks, retention) and the email sender (optional SMTP). *(Done; step 3's activity events for
   logins, failed logins and new devices were added here.)*
5. **Diary API:** create, draft, submit and update, history cap, sanitising, size caps, server-set entry date,
   daily and per-entry limits, storage usage extended to entries, seed entries in every state; SYS_ADMIN
   document metadata and deletes, and the "no plaintext for SYS_ADMIN" test (it discovers every GET endpoint
   from the OpenAPI document). *(Done. The comments table exists already, so list counts are real; the
   comment API arrives in slice 6. Until slices 6–7 add the leader and reader views, an entry answers 404 to
   anyone but its owner.)*
6. **Leader API:** lists, calendar counts, comments, open approvals, read audit. *(Done. The whole sharing
   endpoint `POST /api/documents/:id/access` arrived here, owner actions included, because approvals need
   requests and the seed now goes through it.)*
7. **Open diaries API:** the month list of open entries and the reader view of an open entry. *(Done. The
   list carries no content; expanding a row reads the entry through `GET /api/documents/:id`, which checks
   access again. Readers' reads aren't audited: the audit is for leaders.)*
8. **Account API:** profile, password change, devices, preferences. *(Done. A wrong current password answers
   `wrong_password` (403, not 401, so the app doesn't treat it as signed out) and counts toward the same
   per-username throttle as sign-in.)*
9. **報數 API:** summary, latest, settings, count date and per-date limit, admin list, delete by date range,
   scheduler, job runs. *(Done. One auto entry per user per date, enforced by a unique index, so running the
   job again the same day changes nothing. Only manual entries are `count_entry` activity. Reaching the
   per-date cap flags the account like the daily caps.)*
10. **Translation API** (faked in tests). *(Done. The app's error handler now passes deliberate `HttpError`s
    through at 5xx too, so 502/503/504 keep their codes; only unexpected errors become `internal_error`.)*

### Phase B: frontend, iteratively, against seeded data

The dev stack runs the real API with seed data, so every screen is built against realistic content in all
states. Each slice is one screen group, with Playwright e2e tests at 360 px and 1280 px in both languages.

11. **App shell:** tokens, themes, text sizes, i18n, tab bar/top bar, toasts, error states. *(Done. The
    `web` container (nginx) serves the build, sets the CSP and forwards `/api`; it is the reverse proxy that
    Phase C adds TLS to. Tabs appear as their screens are built; until then every landing goes to 我的,
    which has appearance and sign-out. Playwright visual snapshots (FRONTEND.md §5) are deferred: CJK fonts
    differ between machines, so they need a pinned browser image first.)*
12. **Login, register, forgot password.** *(Done, with the authenticator step and first-time authenticator
    setup for SYS_ADMINs. Registration takes no photo yet; it arrives with the account page in slice 16.)*
13. **My diary, entry view, editor** (Tiptap, image downscaling, photo and length limits, 提交/更新).
    *(Done, with 開放日記 (no slice listed it; it reuses the entry view). A new entry is created by its first
    save, not by 撰寫日記, so an abandoned blank page uses none of the 20 daily creates. Stored HTML is shown
    through a read-only editor with the same schema, so the browser drops anything outside the allowlist a
    second time. The CSP now allows inline style attributes (`style-src-attr`) for the font and size spans;
    `<style>` and scripts stay blocked. Font sizes are `85%`, `1.25em` and `1.5em`, because the sanitiser's
    pattern rejects `125%`; `web/test/sanitiser-agreement.test.ts` checks every toolbar value against it.
    Leaders' own diaries use these screens; the leader's review and comment editor are slice 14.)*
14. **Leader review and open requests.** *(Done. 批閱 opens on today's submitted entries; the day, page,
    page size, student and open entry live in the address. Three panes on desktop, two on tablets, and on
    phones an entry opens full screen. The comment editor shares the diary editor's toolbar and photo
    handling; its autosave only runs while the comment isn't submitted, since saving a submitted comment as a
    draft takes it away from the student. The requests badge polls every minute. Leaders' tabs: 批閱 · 申請 ·
    日記 · 我的 on phones, plus 開放日記 on desktop; 報數 joins in slice 16. Afterwards (2026-10-15): 上一篇 /
    下一篇 and a 連續閱讀 feed on every list, one page-level guard for unsaved comments (`UnsavedGuard`), and
    開放日記 read-only for leaders, with their own comment listed there. Then 開放日記 became a filtered,
    read-only feed (calendar day and author, worked out from the month's list; no page per entry), and the
    leaders got 未讀 (`?unread=true`, from the read audit). Finally (agreed 2026-10-15, "fewest clicks"):
    every list is a continuous feed; 開放申請 became a filter of the one 批閱 tab; no page per entry and no
    one-at-a-time view, so the stepper and reading pane are gone. Then (D29, 2026-10-19) the approval flow
    went: no 申請開放 filter, badge or `GET /api/leader/open-requests`; leaders keep 取消開放.)*
15. **SYS_ADMIN screens**, including Attention and activity. *(Done, except 報數管理, which comes with 報數 in
    slice 16. Password resets became a filter of 用戶 (the 等待重設 count is its tab's badge) rather than a tab.
    Tabs: 注意 · 用戶 · 日記管理 · 我的. The e2e setup signs in one SYS_ADMIN (`admin.backup`, with its
    authenticator code) shared by every project; `admin.main` stays for the sign-in form test, since a code can't
    be used twice.)*
16. **報數 and account.** *(Done. `GET /api/count/summary` gained `mine` (my number and manual reports for
    each allowed date). 報數 is a tab for every role, SYS_ADMINs included; 報數管理 is a link from it. The
    account page has profile (photo resized in the browser), appearance, storage, password (a sheet), the
    SYS_ADMIN authenticator status and, since Q1 was decided, changing it; devices; and sign-out.)*
17. **Installable web app:** manifest, service worker, update toast, install help. Then the phone check for D10.
    *(Done, except the D10 phone check, which needs real phones. `vite-plugin-pwa` (generateSW) precaches only
    the built app files; there is no runtime caching, and `/api/` is never answered by the service worker.
    The update offer is a banner rather than a toast, hidden while any editor (entry or comment) reports
    unsaved writing via `web/src/lib/unsaved.ts`. Install help is a sheet on the account page plus the
    third-visit banner on phones; icons come from `web/scripts/make-icons.mjs`.)*

### Phase D: the mantra site (D30, D31, agreed 2026-11-02; moved to its own app by Phase H)

19. **Spec and docs:** the COUNT_USER role, mantra registration and the two sites in the spec, this document
    and FRONTEND.md.
20. **The COUNT_USER role:** enum migration (`ALTER TYPE … ADD VALUE`), the policy row (報數 only), every
    hand-written role list reviewed, the admin role filter, promotion allowed and demotion from the diary
    roles refused, seed accounts; the web shell's 報數 · 我的 tabs and landing. Tests: the policy row, every
    diary, leader and translate route refused to a COUNT_USER, the role-change rules. *(Done. The rule lives in
    `canChangeRole` (`shared/src/roles.ts`), used by the server and the admin form. `documentView` also
    requires `ReadOpenDiaries` before treating anyone as a reader. Remembered devices now last 30 days only
    for leaders and admins; before, every role but NORMAL_USER got the shorter limit.)*
21. **Registration creates a COUNT_USER:** display name, email and/or phone (at least one), the phone in the
    encrypted profile, shown to admins and editable on the account page. *(Done. `isPhone` and `hasContact`
    in `shared/src/auth.ts` are the one rule for the form and the server; brackets are allowed, as in
    "(07) 5555 1234". `PUT /api/me` refuses to leave a COUNT_USER with neither (400 `contact_required`).
    Profiles saved before this read with an empty phone. The pending-reset rows show email and phone.)*
22. **Two front doors:** `VITE_SITE` builds, the mantra palette and icons, nginx on :8082, Caddy's second
    block, `MANTRA_URL`, `npm run dev:mantra`, e2e for the mantra site (register → report → sign out, axe in
    both themes, 360 px and 22 px text) and for the diary site having no register link. *(Done. `vite --mode
    mantra` builds into `web/dist-mantra` with `web/public-mantra`; `data-site` is written into each build's
    `index.html`, so the palette applies before any script runs. The routes test `import.meta.env.VITE_SITE`
    directly, which keeps every diary screen out of the mantra bundle (5 files, about half the diary's). The
    mantra site has no 報數管理 link (that screen is the diary's). The diary build has no `/register`.
    `make-env.sh` now takes both hostnames. The e2e stack serves the mantra site on :8083; `mantra.spec.ts`
    covers it, and the registration test moved there.)*
23. **Deploy docs:** the second DNS name and settings in DEPLOY-EC2.md; registration opened. *(Done.)*

### Phase E: announcements, recordings and Vietnamese (D32–D34, agreed 2026-11-13)

Vietnamese comes first: it is independent, and announcements are where translation into Vietnamese matters
most.

24. **Vietnamese UI:** `vi.ts` (drafted), `Lang` and the three-way switch, `:lang(vi)` fonts, `OFFERED_LANGS`
    (Vietnamese hidden until the review at first, offered from 2026-11-14); the e2e `t` fixture and the 360 px / 22 px checks in
    Vietnamese. Both sites. *(Done 2026-11-13, waiting for the review. A fifth e2e project, `phone-vi`
    (student `student.new`, sharing `leader.voice`), runs every test in Vietnamese at 360 px; it found the admin
    filters overflowing, since a select is as wide as its longest option. The seed now opens a few 注意 flags,
    because each project's 注意 test handles one and five projects outran the flags other tests raise.)*
25. **Translation targets:** `target` replaces `direction` (old field accepted for one release), the prompt
    per target, one translate button. Tests: each target's prompt, the old field still answered. *(Done
    2026-11-13. Remove `direction` from `shared/src/translate.ts` in the release after this one.)*
26. **Spec and docs:** announcements in project_prompt.md and FRONTEND.md (the 課堂 screen replacing 開放日記,
    and the new tab bars). *(Done 2026-11-14: spec §6.7, FRONTEND §4.9; the list is by month, with pinned and
    drafts returned separately; SYS_ADMIN's list and delete moved under `/api/admin/announcements`.)*
27. **Announcements API:** schema and migration, service under `services/diary/announcements/`, routes,
    replies, reads and unread counts, limits and warning levels, activity events, SYS_ADMIN metadata list and
    delete, seed announcements with replies. Integration tests for every role, allowed and denied, including
    COUNT_USER refused on every route. *(Done 2026-11-14 on the `class-page` branch, brought onto the TA
    branch 2026-12-01 with migration 0016 (it was 0011 there), TAs posting as leaders do; `services/diary/announcements/`,
    `routes/announcements.ts`, `/api/admin/announcements` in `services/admin-announcements.ts`; capabilities
    `ReadAnnouncements`, `PostAnnouncements`, `ManageAnnouncements`; the activity-recording helper moved to
    `routes/tracked.ts`. The recording table (`announcement_audio`) comes with slice 29.)*
28. **Announcements screens:** 開放日記 becomes 課堂 with the type filter and announcement cards, the unread
    badge, the read view with the thread and reply box, the leader's
    editor (no recording yet), translate on announcements and replies; e2e and axe in both themes. *(Done
    2026-11-14: `web/src/screens/class/`; 課堂 (now 班級) is at `/class` (`?type=announcements|diaries`), and `/open`
    redirects to its shared entries; the editor is `/class/announcements/:id/edit`. Same-day announcements sit
    above that day's entries. A published announcement doesn't autosave (every save is seen by the class).
    日記管理 gained the 公告 table.)*
29. **Recordings:** audio upload, storage and playback (API and screens), caps and magic-byte checks;
    playback across iPhone and Android checked on real phones (transcoding decided here).
30. **Transcription:** `ctx.transcriber`, config and `.env.example`, the Traditional-character conversion,
    rate limit, the transcribe button; PRIVACY.md wording. Then Vietnamese goes into the switch once the
    review is done.

### Phase F: leaders' voice notes (D35, agreed 2026-11-15)

Built before Phase E's recordings (slices 29–30), which are set aside for now.

31. **Voice notes API:** `document_audio` and its migration; upload, delete and play routes; the pending
    changes applied by 提交/更新, entry states and the unchanged-更新 check; caps, magic bytes, daily limit and
    warning level, `storageBytes`. Integration tests for every role, allowed and denied (students and
    COUNT_USERs refused; readers hear only submitted notes of entries they may read). *(Done 2026-11-15:
    migration 0011, `services/diary/audio.ts` and `audio-pending.ts`, `server/test/integration/voice-notes.test.ts`.)*
32. **Voice notes screens:** the recorder in the editor (leaders only), the player in the read view and
    feeds, unsaved-recording guard, spec/FRONTEND text; e2e with Chromium's fake microphone and axe in both
    themes. Then real-phone playback checks (iPhone ↔ Android). *(Built 2026-11-15: `VoiceNotes.tsx`,
    `VoiceRecorder.tsx`, `AudioPlayer.tsx`, `web/e2e/voice.spec.ts`; the real-phone checks are still to do.)*

### Phase G: pinning and leaders' colours (D36, agreed 2026-11-16)

33. **Pinning, colours, notices:** `documents.pinned_at` (migration 0012), the pin route and the pinned list
    in 開放日記, leader colour numbers on authors and comments; the pin box on a leader's own entry, the
    置頂 section, leader colours and the 我的 mark; submit and comment notices that fit leaders' entries and
    shared entries. *(Built 2026-11-16. Pinning removed 2026-12-01 (migration 0017): pinned announcements
    replace it.)*
34. **Who can read it (D37):** the 誰可以閱讀 control replacing the share box and 提交; 儲存 / 先儲存 /
    發佈修改; taking an entry back to 只有我 until someone else comments; strings reworded away from
    暫存/提交/更新 for entries (leaders' comments keep 暫存/提交批注). *(Built 2026-11-16:
    `withdrawDocument`, `AudienceControl.tsx`, `server/test/integration/withdraw.test.ts`.)*

### Phase H: the mantra app splits off (D39, agreed 2026-11-16)

35. **Split:** the mantra site becomes the standalone `mantra-count` app (its own repository); this one drops
    the mantra build, registration and the COUNT_USER role (migration 0013 deletes any COUNT_USER accounts,
    then drops the role). 報數 offers today and 4 earlier days, and its date chips show day and weekday only,
    so all five fit one row at full width. *(Built 2026-11-16.)*

### Phase I: what is recited (D40, agreed 2026-11-16)

36. **Recitation, goal, restart:** `count_recitations` and `count_settings.auto_stopped_at` (migration 0014,
    which also raises the daily cap to 5000); the current round in every 報數 figure; `PUT
    /api/count/recitation` for leaders and SYS_ADMINs; the list of recitations in the code, named in every
    language; the page heading shows the name, the progress bar only with a goal; a 更改 form with a dropdown for
    leaders and admins; the auto-submit notice; the 報數 tab becomes 持誦 /
    "Recitation" with a prayer-bead icon. *(Built 2026-11-16: `services/count.ts` `setRecitation`,
    `RecitationForm.tsx`, `server/test/integration/recitation.test.ts`.)*

### Phase J: TAs and homework (D41, agreed 2026-12-01)

37. **TA role:** the `TA` role (migration 0015); capabilities and `documentView`; one review-query filter
    used by every leader list and count; colours for class admins; the role in the admin user screens and
    every string table. Integration tests per role, allowed and denied, including a TA never seeing an
    ordinary sent entry in any list, count or read. *(Built 2026-12-01: `taReaches` in
    `domain/authz/policy.ts`, `reviewableBy` in `services/leader.ts`, `isClassAdmin` in `shared/src/roles.ts`,
    `server/test/integration/ta.test.ts`, seeded `ta.helper`. Until homework arrives, a TA reaches shared
    entries only.)*
38. **Prompts and responses:** `announcements.kind/due_on`, `documents.homework_id` (migration); writing a
    prompt, Respond, the homework choice of who can read, the Homework list in My notes with unpinning,
    `myResponse` on prompt cards, shared responses labelled and listed from the prompt. *(Built 2026-12-02:
    migration 0018; `documentFacts` in the policy (every service builds an entry's facts there);
    `services/homework.ts` and `routes/homework.ts` (`GET /api/homework/open`, `PUT /api/homework/:id/unpin`);
    `GET /api/documents/open?homework=`; 409 `homework_answered` names the existing response; the prompt's
    page `/class/homework/:id` (the prompt, its questions and the shared responses); responses start at
    `/diary/new/edit?homework=`; `EntryAuthor.ta`, `SubmittedComment.authorTa` and
    `AnnouncementSummary.authorTa`, so TAs read as "TA …", not "Leader …"; seeded: a TA's prompt with sent,
    shared and draft responses; `server/test/integration/homework.test.ts`, `web/e2e/homework.spec.ts`.)*
39. **Review:** `homework_reviews`, the student's Reviewed mark, `GET /api/homework/:id/responses` and the
    class admins' who-has-responded screen. *(Built 2026-12-02: migration 0019; a class admin's
    `GET /api/documents/:id` on a sent response records the review beside the read audit; `myResponse.state`
    and the owner view's `reviewed`; the prompt's page shows class admins everyone's state (not sent / sent /
    reviewed, with who read it) and the sent responses as a review feed, where reaching one reviews it;
    seeded: one reviewed response. Tests in `homework.test.ts` and `homework.spec.ts`.)*

### Phase K: one Class tab (D42, agreed 2026-12-09)

40. **Review into Class:** the To leaders and Unread filters and review cards in Class; the Review tab, its
    screen and the leader calendar, day, student-month and 學員 lists removed; class admins land on Class;
    `/review` redirects. *(Built 2026-12-09: `leadersOnlyInMonth` in `services/leader.ts`; `ClassScreen.tsx`
    (Unread and month views, review context for class admins); `classTypesFor` / `announcementsOfType` in
    `screens/class/rules.ts`; photos in the read-only view are labelled for screen readers; tests in
    `leader.test.ts`, `ta.test.ts`, `class-rules.test.ts`, `web/e2e/review.spec.ts`.)*
41. **To do and the Diary:** To do in Class; the Diary's homework list removed; the Diary filter.
    *(Built 2026-12-09: `screens/class/ToDo.tsx` and `withoutToDo` in `screens/class/rules.ts`; the Show
    filter in `MyDiaryScreen.tsx` using `homework` on `GET /api/documents/mine` rows; a class admin's own
    prompts are never in their To do (`openHomework`); tests in `homework.test.ts` and
    `web/e2e/homework.spec.ts`.)*
42. **+ Write in Class:** the editor opened from Class; the class admins' Announcement / Homework / Entry choice.
    *(Built 2026-12-09: `screens/class/WriteInClass.tsx`; `?kind=homework` on the announcement editor and
    `?from=class` on the entry editor, whose Back then returns to Class; tests in `web/e2e/class.spec.ts`.
    Naming the class waits for a second class.)*

### Phase L: one entry a day, everyone comments, a global day, kept accounts (D43–D45, D47, agreed 2026-12-10)

43. **The writer's day:** `X-Time-Zone`, `users.time_zone`, `dayOf` in `shared/` (04:00 local), used for
    `diary_date`, `daily_usage` and `resetsAt`; reader-local times in lists and calendars; reset wording
    without a city.
    *(Built 2026-12-10: `shared/src/day.ts`, the auth hook's `keepTimeZone`, `services/day.ts`, migration
    0020; the web client sends the zone and `lib/dates.ts` has `userDay`/`userMonth`. Integration tests send
    `Asia/Shanghai` from `as()`. 報數 stays on Beijing time until its page returns.)*
44. **One entry a day:** `documents.origin`, the CHECK and the three indexes, 409 `day_has_entry` /
    `day_has_shared_entry`, Today's entry on the Diary's + New and Class's + Write; the Class editor without
    the who-can-read choice (Post to class), Class drafts carried into Today's entry, a leader's unshare
    sending a Class entry back to draft and Publish changes sharing it again; the create cap removed and
    `submit` at 10 (warning 5); English as the default language.
    ("Photos 1/2" was built ahead, 2026-12-10.)
    *(Built 2026-12-10: migration 0021 (`origin`, with `homework` for responses, the CHECK and the three
    indexes); the checks in `services/diary/documents.ts` (`lockWriter` first, then `writtenOn` /
    `classPlaceHolder`) and `services/sharing.ts`; `GET /api/documents/today`, `POST
    /api/documents/today/class`, `classDayTakenBy` on the owner's view; `ClassPostControl` (Post to class,
    Take back) in the editor and in My Diary; tests in `diary.test.ts` (every role) and the sharing unit table.
    A dev database holding two entries for one person on one day can't take the migration: wipe it
    (`docker compose down -v`) and reseed.)*
45. **Everyone comments:** the comment action for every reader, one set of limits for every comment (no
    photos, 1,000 characters, 30 a day), the author's own comments (any number), unpublish for class
    admins, the comment editor on shared entries for classmates; withdraw refused after any comment.
    *(Built 2026-12-10: migration 0022 (`by_owner`, `unpublished_by`/`unpublished_at`, the one-per-reader
    index, `comment_unpublished`); `services/diary/comments.ts` (`saveMyComment`, `addOwnComment`,
    `updateOwnComment`, `deleteOwnComment`, `unpublishComment`); the owner's view has `ownComments` and
    readers' have `myComment`; `unpublished_by` clears at the writer's first edit, which is what lets an
    unpublished comment go up again; web `CommentBox` (no photo button) in every view, `OwnerComments`,
    `UnpublishButton`; tests in `comments.test.ts` and the policy table.)*
46. **Kept accounts (D47):** `users.deleted_at`; deleting marks the account instead of removing it (sessions,
    devices, password, authenticator and email cleared); Former and a greyed icon wherever a deleted
    account's name shows; people shown with their current role; the seed's former leader becomes a deleted
    account (docs/DEVELOPING.md).

### Phase M: signing in without passwords (D50–D52, agreed 2026-12-27; started 2026-12-27)

Each slice is a separate deploy, after a backup (§8.19).

47. **Names and usernames:** Name required for new accounts; random usernames; admin screens show and search names;
    an upgrade test from 0023 checks that a signed-in device stays signed in, opens the same entries and has the
    same permissions.
    *(Built 2026-12-27, no migration: `domain/auth/usernames.ts`; `searchMatcher` in `domain/admin/search.ts`, run on
    opened profiles because names are encrypted (accents needn't be typed); `name` beside `username` in the activity,
    Attention, entry and announcement lists. The username can still be typed for a new account, and is shown with its
    password, because people sign in with it until slice 50; the field goes in slice 53. Alert emails still name
    accounts by username only.)*
48. **The shape of existing data**, with no change in what anyone can do except City: `is_sys_admin` written for today's
    SYS_ADMINs, with the policy reading it and keeping today's rules, and `/api/me` still sending the old role to installed apps;
    `email_verified_at`, `pending_email`, `phone_lookup` and a `password_hash` that may be empty; `city` in the profile and on the
    account and user forms. New tables wait for the slice that uses them: adding an empty one later costs nothing.
    *(Built 2026-12-27: migration `0027_account_shape`; `accountRole` in `domain/authz/roles.ts`. A profile sent
    without a city keeps the saved one (`resealProfile`), as apps installed before it don't send one.
    `PHONE_LOOKUP_KEY` waits for slice 52, the first to write a lookup.)*
49. **SYS_ADMINs with class roles:** the switch on the user form, at least two SYS_ADMINs, the 14-character
    password rules, the CLI and the seed.
    *(Built 2026-12-27, migration `0028_sys_admin_switch`: `SYS_ADMIN_CAPABILITIES` beside the class role's in
    `policy.ts`; `sysAdminPasswordProblem` in `shared/`; `/api/me` `reminders` for a weak password and a missing second
    SYS_ADMIN; the `role_changed` activity event; one **Manage** tab.)*
50. **Email codes**, beside passwords: `sign_in_codes`, confirming an email, asking signed-in people for missing details and
    to confirm theirs, the admin list of who hasn't.
    *(Built 2026-12-27, migration `0029_sign_in_codes`: `services/email-codes.ts`; `DetailsGate` and `CodeEntry` in the web app;
    the `email_confirmed` activity event; the `sys_admin_recovered` alert, raised when someone else, or the command line, gives
    a SYS_ADMIN a new password or removes their authenticator; `EMAIL_CODE_FIXED` for development; `test-email` on the
    command line.)*
51. **Invite links** for people with an email, or already signed in (§8.21); the class admins' Members screen returns.
    *(Built 2026-12-28, migration `0030_class_invites`: `services/invites.ts`, `routes/join.ts`; `/join` and `/class/:id/members` in the
    web app. Forgot password no longer locks an account that has no password.)*
52. **People with no email**, in three parts (2026-12-28):
    - **52a. Codes for members who can't sign in**, by username: Give code on Members and in the user list, the notice to
      the person; Forgot password no longer locks. *(Built 2026-12-28, migration `0031_issued_codes`.)*
    - **52b. Phone numbers** with a country code, and "Waiting to join" with its badge and email.
    - **52c. Add a device.**
53. **Passwords retired for members:** a member's password is cleared after their first sign-in with a code, then for
    everyone once the admin list shows nobody without a confirmed contact; the username sign-in for members, Forgot
    password and the reset list are removed.

Order: `multi-class` (Phase N) is released first, on its own; then 47 and 48 together; then each slice by itself.

### Phase N: several classes (D53, agreed 2026-12-27; built 2026-12-27)

N1. **Community and the server:** the new name and icons; `0024_classes`; roles per class in the policy; `classId` on the
    class's lists and writes; the management endpoints; sample data with two classes.
N2. **Tabs:** Community's tabs with their unread counts, the who-can-read choice and both editors naming the class, and
    what each person may do following their role in that class.
N3. **Managing classes:** Classes under Users for SYS_ADMINs, Members in each tab for its leaders and TAs, the class
    choice for a new account.


### Phase O: serverless hosting (D57, agreed 2026-12-28)

O1. **Trial**, after O2 and O3 (2026-12-28), as the first dev deploy; checklist in DEPLOY-AWS.md. Measure cold start, memory, awake time and database latency; check a 10 MB
    upload, SMTP and the visitor's address. Stop here if it disappoints.
O2. **Server changes**, each with tests and still working in Docker: limits in the database, emails and jobs through the jobs
    function, migrations as a deploy step, secrets at start-up, the listening address, the pool and TLS. *(Built 2026-12-28,
    migration `0032_throttle_hits`: `services/throttle.ts`, `server/src/lambda/`.)*
O3. **Dev:** the template, secrets, and a GitHub workflow that builds, migrates, deploys and checks. *(Written 2026-12-28 in `infra/`
    and `.github/workflows/deploy.yml`; not yet deployed.)*
O4. **Prod:** the same with approval before each deploy, a tested backup and restore, the domain, and the first SYS_ADMIN.

### Phase C: production

18. **Ops:** deploy to Hong Kong with TLS, backup/restore, key rotation, RUNBOOK, SECURITY.md, PRIVACY.md,
    release pipeline. Includes two rate-limit tasks that only matter once there is a reverse proxy:
    - Tell the server to trust the proxy's `X-Forwarded-For` (and nothing else), otherwise every visitor
      appears to come from the proxy's address and shares one per-IP limit.
    - Add coarse per-IP limits at the proxy as a first line of defence. (A staging deploy can come earlier, as soon as slice 3 is done, to exercise the pipeline.)

    *(Started 2026-10-15 with a single-server test deploy for other regions (EC2), in `deploy/` and
    docs/DEPLOY-EC2.md: Caddy for HTTPS in front of the existing web and server images, `/internal/` blocked
    at Caddy, keys from `deploy/make-env.sh`, `pg_dump` backups with a tested restore. The first rate-limit
    task is done: `TRUST_PROXY_HOPS` (2 in `deploy/`). Still to do: Hong Kong, off-site backups, key
    rotation, RUNBOOK/SECURITY/PRIVACY, the release pipeline, and limits at the proxy.)*

Each slice ships with tests, both languages where it has UI, permission tests per role, and doc updates (§12.10).

## 12. Decisions

| # | Question | Status |
|---|---|---|
| D1 | Stack | **Agreed**: §2 |
| D2 | Start fresh | **Agreed**: branch `new-site`; deploy written fresh |
| D3 | Profile encryption | **Agreed**: Option A, profile DEK wrapped by `PROFILE_KEYRING` |
| D4 | Mobile auto-login without storing passwords | **Agreed**: "remember this device" session |
| D6 | Image downscale and caps | **Agreed**: §8.3 |
| D8 | App title | **Agreed**: 修行日記 |
| D9 | Hosting region | **The EU for the new deployment** (D57, 2026-12-28): Frankfurt or Ireland, still open. Before: a future question (D45, 2026-12-10; users are worldwide, likely Australia). Was: Hong Kong (no ICP filing needed, low latency to the mainland) |
| D10 | Is the Android wrapper needed? | Open: decide after testing install on users' actual phones |
| D11 | Courses | **Dropped at first**, for one global COURSE_LEADER role; several classes were built as D53 |
| D12 | Second factor | **Agreed**: TOTP required for SYS_ADMIN, optional for others |
| D13 | 报数 scope | **Agreed**: app-wide |
| D14 | Show owners who read their entry | **Agreed: no**. The read audit stays internal |
| D18 | A leader account is deleted | **Replaced by D47** (2026-12-10): no account's writing is removed; a deleted account is marked Former. Was: submitted comments stay, labelled "former leader"; drafts are deleted |
| D19 | Can a COURSE_LEADER keep a diary? | **Agreed: yes**. Other leaders read and comment on it. Changed 2026-10-15: a leader may also comment on and approve sharing for their own entry, so the leader rules have no own-entry exception (approval itself removed by D29). D44 (2026-12-10): every author may comment on their own entry, any number of times |
| D20 | API explorer for checking the backend by hand | **Agreed**: `@fastify/swagger` + `@fastify/swagger-ui` + `fastify-type-provider-zod` (OpenAPI from the zod schemas; assets bundled, no CDN). On by default outside production, off in production; staging sets `API_DOCS=true` |
| D21 | Usage limits against a hijacked account | **Agreed**, revised by D43 (no create cap; one Diary and one Class entry a day) and D45 (the user's own day): per user per day 20 creates, 20 first submissions, 50 updates; per entry 2 photos and 5,000 characters (framed as care for the reading leader); 20 manual count reports per count date (a report replaces that date's number, so this only limits traffic; changed 2026-10-15). §8.3, §8.5 |
| D22 | Entry dates and the submit button | **Agreed**, revised by D43 and D45: date = creation date in the writer's own day, set by the server; ~~several entries per date~~ one Diary and one Class entry per day; no backdating. 提交 for the first submit, then 更新 |
| D23 | Backdating counts | **Agreed**: up to 4 days back (5 date chips, so they fit one row; was 5 back until 2026-11-16); the count limit applies per count date |
| D24 | Deleting entries | **Agreed**: SYS_ADMIN only, immediate. No user delete or trash until asked for |
| D25 | Storage quota | **Agreed: none**. Daily limits and image caps bound storage; usage is shown to the user and to SYS_ADMINs |
| D26 | Spotting odd behaviour | **Agreed**: metadata-only activity log (90 days), Attention list with simple rules, sign-out-all, lock, delete counts by date range. §8.9 |
| D27 | Alerting SYS_ADMINs | **Agreed** (mailbox and web push a future question since D45): in-app Attention list always; email via SMTP (`nodemailer`, approved) from a QQ/163 mailbox when `SMTP_URL` is set. Web Push rejected: Android push is blocked in mainland China |
| D28 | Warning levels separate from caps | **Agreed**: limits exist to spot misuse, keep leaders' reading load manageable and keep entries lean. Caps refuse; warning levels (about half the caps, plus 40 submitted comments a day) only flag the account, once a day. Per-entry refusals no longer flag. Comments have the entry's per-entry limits. §8.3, §8.9 |
| Q1 | SYS_ADMIN resetting their own authenticator (spec §4.4 "set up / reset") | **Agreed** (2026-10-15): yes, with the password and a current code, confirmed by a code from the new app; other devices are signed out and a 注意 alert is raised. A lost authenticator is still removed by another SYS_ADMIN or the CLI (§8, sign-in) |
| D29 | Who decides sharing | **Agreed** (2026-10-19, to reduce leaders' work): the author shares, with no approval. Any leader can unshare; the author can share again only after an 更新 that changes the entry. Levels `private` / `course` / `everyone`; only `course` is offered while there is one class. Migration 0009 turned `open` and `wait_for_open` into `course` |
| D30 | Who can sign up | **Agreed** *(superseded by D39, 2026-11-16)* (2026-11-02): the diary stays curated (accounts created by SYS_ADMINs after an invitation outside the app). Self-registration creates a **COUNT_USER**, who reaches 報數 and the account page only. Email and/or phone required (at least one), not verified; an optional display name. Promotion COUNT_USER → NORMAL_USER is allowed; diary members are never made COUNT_USERs. SMS or email verification, and auth frameworks with phone plugins, rejected for now: a paid SMS provider (and sender registration for mainland China) and a rewrite of working auth, for dozens of signups |
| D31 | One app or two | **Agreed** *(superseded by D39, 2026-11-16)* (2026-11-02): two sites, `diary.gcdr.org.au` and `mantra.gcdr.org.au`, on one server, database and account system; two builds of the one web app (`VITE_SITE`), each its own installable app; sessions per site. The mantra palette follows gcdr.org.au. §8.11 |
| D32 | Course announcements | **Agreed** (2026-11-13): leaders post to the whole class (one class for now); diary members read and reply; announcements share one screen (課堂) with 開放日記, told apart by a filter; COUNT_USERs and the mantra site have none. Replies form **one thread everyone in the class sees** (rejected: replies only to leaders, or a per-announcement choice). Bodies, replies and recordings encrypted with a per-announcement DEK under `DIARY_KEYRING`, in `services/diary/`. §8.12 |
| D33 | Recording announcements | **Agreed** (2026-11-13): a leader may record an announcement in English or Chinese; the recording is **kept and the class can play it**; a speech-to-text provider transcribes it into the draft, which the leader corrects before publishing. Open: the provider, and how Simplified output becomes Traditional. §8.13 |
| D34 | Vietnamese | **Agreed** (2026-11-13): a third interface language on both sites, reviewed by a Vietnamese practitioner before it is offered; translation gains Vietnamese as a target. Alert email unchanged. §8.10, §8.6 |
| D35 | Voice notes on leaders' entries | **Agreed** (2026-11-15): a COURSE_LEADER may add up to 6 voice notes, 2 minutes each, to their own entries; students can't. A note is part of the entry: it goes out with 提交/更新 and is heard by whoever may read the entry, so the class hears it once the entry is shared. Recorded as MP3 in every browser (2026-11-16). No labels or transcription (deaf and translation gap accepted). Comments and announcements get none for now. §8.14 |
| D36 | Pinned entries; telling leaders apart | **Agreed** (2026-11-16): ~~a leader pins their own shared entries (3 at once) to the top of 開放日記~~ (removed 2026-12-01: pinned announcements do this). Each leader has their own colour on name, entry and comments; the reader's own entries are marked 我的 outside 我的日記. §8.15 |
| D37 | Draft, sent, shared | **Agreed** (2026-11-16): one 誰可以閱讀 choice (只有我 / 導師 / 導師和同班學員) instead of 提交 plus a share box; 只有我 is fine for good ("the practice is the most important"). Buttons 儲存, then 先儲存 / 發佈修改 once sent. An entry may go back to 只有我 until someone else has commented ("once there's a comment, it's already a dialogue"). §7.2, §8.3 |
| D38 | Screen names | **Agreed** (2026-11-16; Chinese and Vietnamese for review): 我的日記 → 我的筆記 / "My notes", 開放日記 → 班級 / "Class", one entry → 一篇筆記 / "entry"; leaders' notices made "diary" too narrow. The product stays 修行日記. Only the UI strings changed; code names and these docs keep 日記 / 開放日記. FRONTEND.md §3 |
| D39 | The mantra site becomes its own app | **Agreed** (2026-11-16): the community's 報數 moves to a standalone app with its own repository, server, database and accounts; it supersedes D30 and D31. The diary keeps 報數 for its members (a separate tally), has no self-registration, and drops the COUNT_USER role (any such accounts are deleted). 報數 backdating cut to 4 days (5 date chips). §8.11 |
| D40 | What is recited | **Agreed** (2026-11-16): a COURSE_LEADER or SYS_ADMIN picks what is recited from a list a developer keeps in the code, named in every language (free text and machine translation rejected: the names must follow the reader's language and be reviewed; the leader explains the practice in class), an optional goal, and whether counting starts again from 0. Settings apply by count date and are never deleted, so the data stays and a backdated report counts in its date's round. A change of recitation switches off everyone's auto-submit, with a notice. Daily cap raised to 5000, as a misuse guard only. The tab becomes 持誦 / "Recitation". Spec §7.5, §8.5 |
| D41 | TAs and homework | **Agreed** (2026-12-01): a TA role does everything a leader does to run the class except read entries sent to leaders and not shared; TAs keep diaries and may do homework. Homework prompts are announcements (optional due date, a question thread); responses are entries linked to their prompt for good, one per person, read by leaders and TAs once sent. Reviewed means a class admin read it, and the student sees that (an exception to D14). Class admins see who has and hasn't responded; students see only their own status. Unanswered prompts stay in a student's notes until they respond or unpin them. Read counts unchanged. §8.16 |
| D42 | One Class tab | **Agreed** (2026-12-09): Review merges into Class (To leaders and Unread filters for class admins; leaders-only entries only under To leaders); the first tab is Diary again (日記 / Nhật ký), with Diary entries / All my writing (entries and homework responses, never announcements or prompts); unanswered homework is a To do in Class only; writing for the class starts in Class; each sent entry belongs to one class. The recitation page is off until needed (`RECITATION_ENABLED`). §8.17 |
| D43 | Where you write decides the audience; one entry a day | **Agreed** (2026-12-10): Diary entries are private by default (may be sent to leaders or shared); an entry written in Class is for the class, with no who-can-read choice. Per day: one Diary entry (private or shared) and one entry per class (written there, or a Diary entry shared with it; unavailable classes greyed out); homework responses don't count; leaders and TAs alike. + New / + Write become Today's entry once used. A Class draft not posted on its day is carried into the next Today's entry, to continue or erase; a leader's unshare sends a Class entry back to its author as a draft, and Publish changes shares it again. The create cap goes; `submit` 10. §8.18 |
| D44 | Who comments | **Agreed** (2026-12-10): everyone who can read a sent entry may write one comment, editable, and its author any number; no replies to comments (no chains, so no public back-and-forth); class admins can unpublish a comment back to its writer. One set of rules for every comment, leaders' included: no photos, 1,000 characters, 30 a day (warning 15). Class admins differ only in announcements, unpublishing and unsharing; leaders read entries sent to leaders. Replaces leaders-only comments, chosen earlier for simpler administration. §8.18 |
| D45 | A global audience | **Agreed** (2026-12-10): the device's time zone decides the writer's day, which starts at 04:00 local; it sets entry dates, one-a-day, daily caps and 報數 dates; readers see times in their own zone. English becomes the default language. 報數's auto-submit runs at each user's 02:00, built when the page returns. Future questions: D9 hosting, D27's mailbox and push. §8.18 |
| D46 | Several classes | **Built as D53, which changes the stored data** (agreed in principle 2026-12-10): sending to leaders reaches every leader of the author's classes once and asks nothing; sharing names a class only when there's a choice; `classes`, `class_members` (role per class), `document_shares` replacing `access = course`. §8.18 |
| D47 | Deleted accounts | **Agreed** (2026-12-10): an account is never removed. Deleting marks it (`users.deleted_at`): it can't sign in, and everything it wrote stays, under the same ID, its name greyed and marked Former. Tools to remove a deleted account's writing may come later. People are shown with their current role; Former is only for deleted accounts. §8.18 |
| D48 | Less to count | **Agreed** (2026-12-10): homework responses take **no comments** (anyone wanting a conversation writes a new entry), and the student sees only **Sent**, never Reviewed, to keep counting, grading and attachment low. **To do** holds only upcoming prompts, for everyone: due today or later, or posted in the last two weeks if undated; older ones stay answerable in the class stream, so a new student doesn't inherit the class's history. Class admins keep who-has-responded and seen-by counts (never shown to students); comments on shared entries stay as D44. Licences move from Me to an About page. §8.16, §8.17 |
| D49 | One name, one contact | **Agreed** (2026-12-10): the profile has **one Name** field, written as the person wants their class to see it, in place of family and given names (the app ordered those itself and got Vietnamese names wrong: Nguyễn + Văn An showed as “Văn An Nguyễn”). **One preferred contact**: Email (the default) or Phone (`profile.contact`), only the chosen one shown; on the account page Name and that contact are **required**. The other contact, if given before, is **kept**, so switching back needs no retyping (alerts still go to a SYS_ADMIN's email if there is one; one choosing Phone with no email is told they get none). An admin's user form may leave both empty. **No address.** Without a photo, an avatar shows the name's initials (built in; an avatar library was declined as a runtime dependency). FRONTEND.md §4.6, §4.8 |
| D50 | SYS_ADMIN is a switch | **Agreed** (2026-12-27, revised the same day after D53; Phase M): SYS_ADMIN is a switch on the account, **independent of class roles**, so each maintainer has one account; usually also a TA. The switch gives no access to diaries, only a class role does. **At least two** SYS_ADMINs must remain (was: the last one can't go). Replaces "one role per account". §8.19 |
| D51 | Signing in without passwords | **Agreed** (2026-12-27; Phase M): members, TAs and leaders sign in with an email or phone number and a one-time code: emailed, issued by a class admin (only students with no confirmed email, in a class they run) or a SYS_ADMIN and passed on by hand, or shown on another signed-in device. **SYS_ADMINs keep a password**, now at least 14 characters and checked for strength, plus the authenticator (D12); no code works for them. No SMS or WeChat login. Remembered devices unchanged: 90 days, renewed by use (30 for class admins and SYS_ADMINs). §8.19 |
| D52 | Usernames | **Agreed** (2026-12-27; Phase M): kept internally, random for new accounts, never made from a name or email; Name required. §8.19 |
| D53 | Several classes and Everyone | **Agreed and built** (2026-12-27): Class is renamed Community, with a tab for each of my classes and one for Everyone (announcements and entries, no homework, run by all leaders and TAs). SYS_ADMINs create classes and assign leaders and TAs; a class's admins add its students. Roles belong to a class. An entry is in one place at a time (`documents.class_id` instead of D46's `document_shares`). §8.20 |
| D54 | Colour palettes | **Agreed and built** (2026-12-27): four named palettes (Paper, the default; Lotus; Bamboo; Lake), saved per user beside the theme, each with a light and a dark version. No free colour picker: every pair is checked for contrast. Status and leader colours never change. FRONTEND.md §2.1 |
| D55 | Joining by invite link | **Agreed** (2026-12-27; Phase M, slices 51–52): a class admin makes a link to one class, live for 7 days or until closed, for as many people as they set (2026-12-28), and anyone with it can join as a student. An emailed code creates the account; someone signed in joins with one tap; someone with no email makes a request, which class admins see as a badge and an email, and answer with a code. Without a link, an unknown email gets nothing. §8.21 |
| D56 | City | **Agreed** (2026-12-27; slice 48): the profile has a City, so class admins can tell people apart. Anyone may see it, like the name. No address (D49). §8.21 |
| D57 | Serverless hosting | **Agreed** (2026-12-28; Phase O): a new deployment on AWS Lambda Web Functions in the EU, with dev and prod databases at Neon, starting empty. The EC2 server stays and its data isn't moved. Sign-in limits move to the database, sign-in emails go through a jobs function, alert emails go out every 15 minutes there, and the AWS SDK becomes a runtime dependency. §8.22 |
| D58 | Simplified Chinese | **Built** (2026-12-28; wording for review): a fourth interface language beside 繁體中文, also for sign-in emails and as a translation target. English stays the default; alert email unchanged. §8.10 |
| D59 | Practices | **Built** (2026-12-28; the team is to look at it): a Diary entry's writer may choose which of 11 practices it touches on, any number, from one list for everyone. Optional, but suggested in the editor and when first sending. Not for Class entries or homework. §8.23 |
| D60 | Writing kept on the device | **Built** (2026-12-29): editors autosave to the device only (unencrypted), and buttons send to the server, to spare mobile data. A diary entry saved without a connection uploads by itself later. If another device saved the entry meanwhile, the writer chooses: both, this device's or the saved one. Revises F6. §8.24 |
| D61 | Opening without a connection | **Built** (2026-12-29): a remembered device keeps who is signed in and my own opened entries (unencrypted), so the app opens, reads and writes offline. Never others' entries or comments. Replaced by the server's next answer; deleted on sign-out, when the session has ended, or after 30 days. A switch in Me turns it off. §8.25 |
| D62 | Dates of entries written offline | **Built** (2026-12-29): an entry saved without a connection keeps the day it was saved on the device, up to 30 days back, and one per day can wait. The one exception to no backdating; it trusts the device's clock. §8.24 |
| D63 | Downloading writing | **Built** (2026-12-30): everyone may download their own writing, and class admins what Community's filters match in a class they run, as one Word file made on the device; one month or all. Students can't download classmates' entries. With submitted comments and announcement replies (2026-12-30); no voice notes. Downloads leave the reading records alone and aren't recorded. §8.26 |
| F1–F6 | Frontend decisions | **Agreed**: see FRONTEND.md §11 |
