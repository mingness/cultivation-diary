# 修行日記 — Frontend Design

> Status: **agreed 2026-10-14** (F1–F6 accepted). Mockups: the "修行日記 screens" design canvas (link in the PR / ask the author).
> Source of truth for behaviour is `docs/project_prompt.md`; this doc decides *how it looks and is navigated*,
> and lists what each screen needs from the API so `docs/ARCHITECTURE.md` §5/§7 can be revised to match.
> Items marked **F#** need a decision.

## 1. Principles

1. **Phone first for users, desktop first for leaders and admins.** Every screen still works at 360 px.
2. **Readable for older users.** Default text is 18 px, with sizes up to 22 px. Everything is sized in `rem`, so
   the text-size setting and browser zoom scale the whole UI. Nothing breaks at 22 px or 200 % zoom.
3. **Few places to go.** At most 4–5 top-level destinations per role, always visible, with an icon and a text
   label. No hamburger menus and no gestures that are the only way to do something.
4. **One obvious action per screen.** Primary buttons are full width on phones, at least 52 px tall.
5. **Calm and neutral.** A warm paper-and-brown palette in light and dark themes, no decoration, and a serif face
   for diary text so entries read like a journal.
6. **Never lose writing.** A visible save status, autosave, and a warning before leaving with unsaved changes.

## 2. Visual system

### 2.1 Colour tokens

Defined once as CSS custom properties on `:root` and switched by `[data-theme]`, which follows the device unless
the user picks a theme. All text/background pairs meet WCAG AA (4.5:1). Status colours differ in lightness, not
just hue.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#F6F2EC` | `#1A1714` | page |
| `--surface` | `#FFFFFF` | `#24201C` | cards, bars |
| `--surface-2` | `#EFE8DF` | `#2F2A25` | toolbars, table heads |
| `--text` | `#2B2622` | `#EEE7DE` | body |
| `--muted` | `#665C53` | `#B5A99C` | secondary text |
| `--border` | `#D9CEC1` | `#40382F` | dividers, inputs |
| `--primary` | `#7A4E24` | `#D9A36B` | primary buttons, active nav |
| `--on-primary` | `#FFFFFF` | `#1A1714` | text on primary |
| `--primary-soft` | `#F1E6D8` | `#3A2F24` | selected states |
| `--green` / `--green-soft` | `#2F6B3A` / `#E3EFE3` | `#8CC79A` / `#22342A` | Open, success |
| `--amber` / `--amber-soft` | `#8A5300` / `#F7EBD6` | `#E8B465` / `#3A2E1C` | Warnings |
| `--blue` / `--blue-soft` | `#2F5D8C` / `#E2EBF4` | `#8DB4DE` / `#1F2C3A` | comments, info, 報數 progress, auto-submit names |
| `--danger` | `#A63A2A` | `#F09A8A` | delete, logout |
| `--focus` | `#2F5D8C` | `#8DB4DE` | 3 px focus ring |
| `--leader-0`…`5` | `#0F6B6B` `#6B3FA0` `#A3324F` `#2F5D8C` `#4A6A1A` `#9A4A12` | `#6FCFCF` `#C3A3EF` `#F19AB0` `#8DB4DE` `#A8CF73` `#F0A868` | each leader's own colour (D36): name, entry edge, comment cards; 5:1 or more as text on every surface |

**Palettes (D54).** The table above is **Paper**, the default. A user can pick another under Me → Appearance; each has a
light and a dark version, so it works with every theme choice. A palette changes only the tokens below
(`styles/palettes.css`, switched by `[data-palette]`); status and leader colours never change, because they carry
meaning. Light / dark:

| Palette | `--bg` | `--surface` | `--surface-2` | `--muted` | `--border` | `--primary` | `--primary-soft` |
|---|---|---|---|---|---|---|---|
| Lotus | `#f8f1f2` / `#1b1517` | `#ffffff` / `#261e21` | `#f2e6e8` / `#32282b` | `#695a5e` / `#baa7ac` | `#dfcacf` / `#453539` | `#8a4560` / `#e0a0b4` | `#f5e3e8` / `#3d2a31` |
| Bamboo | `#f2f4ec` / `#151812` | `#ffffff` / `#1e221a` | `#e7ebde` / `#292e23` | `#59604f` / `#a9b29c` | `#cad2bd` / `#383f30` | `#4d6232` / `#b3c98a` | `#e5ecd8` / `#2c3522` |
| Lake | `#eff3f6` / `#13171a` | `#ffffff` / `#1c2126` | `#e3eaef` / `#272d33` | `#545f69` / `#a2afba` | `#c5d0d9` / `#353e46` | `#36607a` / `#93bcd6` | `#dfeaf1` / `#233340` |

`web/test/palettes.test.ts` checks the contrast of every palette in both themes.

### 2.2 Type

- **Fonts are system fonts only.** CJK web fonts run to megabytes and can't come from a CDN (§12.4).
  - UI: `"PingFang TC", "Noto Sans TC", "Noto Sans CJK TC", "Microsoft JhengHei", system-ui, sans-serif`.
  - Diary and comment text: `"Songti TC", "Noto Serif TC", "Noto Serif CJK TC", "PMingLiU", serif`.
  - The app's name in the header is in the UI face, bold (a serif until 2026-12-27: it looked too traditional).
  - Linux names its Noto fonts "CJK", hence both names.
  - **In English the Latin system fonts come first** (Segoe UI, Roboto, Noto Sans, Helvetica, Arial… and
    Georgia, Times New Roman, Noto Serif… for diary text), then the Chinese ones for any Chinese characters. A
    Chinese font draws ’ and “ full-width, which is right in Chinese and wrong in English (2026-10-15).
- **Editor font choices** (明體 / 黑體 / 楷體) map to these stacks. 楷體 falls back to the serif stack where a Kai
  font isn't installed, so it may look the same as 明體 on some phones (accepted; noted in the editor help).
- **Scale** (multiples of the user's base size): small ×0.85, base ×1, large ×1.15, title ×1.35, display ×1.75.
- **Text-size setting:** 標準 16 / 大 18 (default) / 特大 20 / 超大 22. It's stored per user on the server and
  cached in `localStorage` so the first paint is right.

### 2.3 Shape and spacing

- Spacing on a 4 px grid. Corner radii: 10 px for inputs, 12–14 px for cards, pill-shaped chips.
- Touch targets are at least 44×44 px; primary actions at least 52 px tall.
- Icons are inline stroke SVGs (24 px grid, 1.8 px stroke) from a small local set. No emoji in the UI, so the
  spec's ✅ ❌ 🔓 ⏳ 🔒 become icons plus text chips.

## 3. Navigation

| Role | Phone (< 768 px): bottom tab bar | Desktop (≥ 1024 px): top bar |
|---|---|---|
| NORMAL_USER | 日記 · 社群 (badge) · 持誦 · 我的 | same four, as top links |
| COURSE_LEADER, TA | 日記 · 社群 (badge) · 持誦 · 我的 | 我的日記 · 社群 (badge) · 持誦 · 我的 (they review in 社群, D42; landing there) |
| + SYS_ADMIN (D50) | their own tabs, with 管理 (badge) before 我的 | the same (報數管理 is a link on 持誦) |


- **The menu names the page (2026-12-27):** the current item is highlighted (tinted, bold, with an edge), and the
  screens that are menu destinations show no title row of their own, which gives the space to their content. The
  app name stays in the top bar on every page. Each screen keeps its `h1` for screen readers (`visually-hidden`). A visible title stays where it says
  more than the menu: what is recited on 持誦, and sub-pages such as Classes or Activity.
- **持誦 only when switched on (2026-12-09):** the tab, `/count` and `/admin/count` exist only while the
  server has `RECITATION_ENABLED=true` (ARCHITECTURE.md §8.5); it is off for now.
- **班級 holds announcements too (D32, merged 2026-12-01):** one tab for the class's announcements and
  shared entries (§4.9), formerly planned as a separate 課堂 tab. Its badge counts unread announcements only.
- **Names (D38, 2026-11-16):** the screens were 我的日記 and 開放日記; they are now **我的筆記** ("My notes")
  and **班級** ("Class"), and one piece of writing is **一篇筆記** ("an entry"), since leaders' notices are
  written there too. The product keeps its name, 修行日記. These docs and the code still say 我的日記 / 開放日記
  (`MyDiaryScreen`, `OpenDiaryScreen`, `/open`) for the same two screens. The user chose the English; the
  Chinese is waiting for review.
  - **Back to 日記 (2026-12-09):** class writing (announcements, homework) moves to 班級, so the first tab is
    again 日記 / "Diary" / "Nhật ký" (我的日記 / "My diary" on the screen). One piece of writing stays
    **一篇筆記** / "an entry".
  - **班級 becomes 社群 / "Community" / "Cộng đồng" (D53, 2026-12-27):** it holds several classes and Everyone, each a tab
    (§4.9). Its icon is a group of people; 日記's is a book with writing. The addresses stay `/class…`, so old links
    work.
- The tab bar replaces the spec's My Diary / Open Diary toggle and its scattered header buttons (§6.2, §7.4).
  "Go Diary" from the count page is simply the 日記 tab.
- The language switch (spec §10.1) sits top right on every screen and shows every offered language, the one in
  use highlighted (changed 2026-10-15: the content is mostly Chinese either way, so users need to see which is
  on). With four languages it reads 繁體 · 简体 · EN · VI, the full name as each button's tooltip, so it still fits at
  360 px; at 22 px text it moves to its own line when the app's name needs the room. Vietnamese (D34) is offered ahead of its wording review (changed 2026-11-14).
- Between 768 and 1024 px, the tab bar stays and the leader and admin screens use two panes instead of three.
- Detail screens (editor, entry, comment) replace the tab bar with a back button. The back button and the
  browser/phone back always return to the list you came from, at the same month and scroll position.

## 4. Screens

Each screen lists what it needs from the API. The API column feeds the ARCHITECTURE.md revision.

### 4.1 Login, forgot password (all)

> **To change in Phase M (D51, agreed 2026-12-27).** The list below is what runs today.
>
> - Slice 50 built the email steps below; the phone parts come with slice 52, and the password goes for members in slice 53.
> - **Step 1:** one field, "Email or phone number" (a country picker, default +86, appears once it looks like a phone number), the CAPTCHA
>   and "記住此裝置" (default on).
> - **Step 2, email:** as built, plus "I have a code from my class admin or another device".
> - **Step 2, phone:** a field for the issued or device code, and "No code? Ask your class admin."
> - Code fields ignore spaces and case, and use `autocomplete="one-time-code"`.
> - Forgot password goes.
> - **Slice 52a** (built 2026-12-28): the password's box also takes a code from an admin ("Password or code").
>
> **Slice 52** adds "I don't use email" to `/join`, which swaps Email for Phone number.

**Joining by invite link (D55), `/join#…`** (`screens/join/JoinScreen.tsx`), in or out of a session:

- **Inside WeChat:** how to open the page in a real browser, first, with "Continue here anyway".
- **Signed in:** "Join {class}?", as whom, with Join and "I'm someone else" (signs out). Already in the class: just a way in.
- **Not signed in:** Email and CAPTCHA, the code step, then Name and City for someone new. "I sign in with a password" goes to
  sign-in and back. The code step survives closing the app, as in sign-in.
- **Done:** "You're in {class}", how to add the app to the home screen, and Open the class.
- A closed or expired link, and a full one, say to ask the class admin.

- **Step 1:** "Email or username", CAPTCHA image + 更新 + answer, Continue. A username leads to the password, an email to
  the code.
- **Step 2, code (D51):** which email it went to, one 6-digit field, "記住此裝置" (default on), 登入, "Send another code" with a
  60-second countdown, "Use a password instead" and "Use another email". It looks the same for every email. The step
  survives closing the app to read the email (`lib/signIn.ts`), for the 10 minutes the code works.
- **Step 2, password:** the email or username just typed, password (show/hide), "記住此裝置", 登入, Forgot password. The CAPTCHA
  is asked again only when the first answer was used up. A device where this worked with an email comes straight here
  next time.
- Signing in lands on the role's diary home.
- **Missing details** (`DetailsGate`): before anything else, Name, City and Preferred contact if any is missing, then "Confirm
  your email" (Send me a code, the 6-digit field, Change the email, Later). Decided when the app opens or someone signs in,
  so it never replaces a screen someone is writing on.
- **Errors** show inline above the button, and a failed CAPTCHA reloads the image.
- **TOTP step:** if the account needs a second factor (SYS_ADMIN), a second step asks for the 6-digit code.
- **Forgot password:** email or username, then that the admins know, and that a remembered password still works.
- **API:** `GET captcha → {id, svg}`; `POST login → {user, needsTotp?}`; `POST login/totp`;
  `POST forgot-password`.

### 4.2 My diary (users and leaders)

- **Top:** the 撰寫日記 button ("Write a diary entry"; 編輯今天的日記 once today's exists), full width, then the **Show** filter, then month navigation (« ‹ 2026 年 10 月 › »,
  year jumps at the ends).
- **Show (D42, 2026-12-09):** **Diary entries** (default) or **All my writing**, which adds my Class entries
  and homework responses (`?show=all`). Announcements and prompts are class upkeep and never appear here; homework still to
  do is in Class's To do (§4.9).
- **The month as a continuous feed (2026-10-15, "fewest clicks"):** every entry in full, newest first, each
  with its state chip (草稿・未提交 / 已提交 / 已提交・有未提交的修改), access chip (私人 / 已開放),
  comment count, a small 編輯, its share box and its comments (新 on ones the owner hasn't seen). No
  separate entry page: entries load as they come near the screen, and showing a comment marks it seen.
- **Polling** every 30 s while the screen is visible. New comments raise the toast 有新批注！ and refresh the
  list. Polling stops in editors and background tabs.
- **Empty month:** "這個月還沒有日記" plus the write button.
- **API:** `GET documents/mine?month=` → per entry: `id, title, date, state, access, homework, commentCount,
  hasUnseenComment`. **New:** "unseen" needs a per-owner seen marker (§6).

### 4.3 Editor (users and leaders, own entries)

- **Header:** back, title, and a save status ("已儲存 10:42" / "已發佈 10:42" / "儲存中…" / "未儲存的修改" /
  "離線，稍後再試").
- **Fields:** title, the date and time shown read-only (when the entry was started, then when it was first sent; a
  short help line says so), then a toolbar that wraps on phones (font, paragraph style, size, B, U, 圖片).
- **Body** in the serif face.
- **Image insert:** the picker accepts the photo library and camera. After downscaling (ARCHITECTURE §8.3) an
  info notice reports original → new size and that location data was removed. Once the first photo is in, "1/2" sits beside
  the button (read out as "1 of 2 photos"); at 2/2 the 圖片 button is disabled and the count is the only
  explanation.
- **Length:** from 4,000 characters a quiet counter appears ("4,200 / 5,000"), turning amber, never red, near the
  limit, with the kindly framed line from spec §5.5. Over 5,000, saving still works; sending and 發佈修改 are
  disabled with the reason.
- **Limits reached:** a notice names the limit and when it resets ("at 4 am", the user's own day, D45); the text
  stays in the editor. New entries have no notice: once the day's entry exists, + New (or a class's + Write) reads Today's entry, and a class that has the
  day's entry is greyed out in the who-can-read choice (D43).
- **Practices (D59, Diary entries only):** a section above the who-can-read choice asks "Which practices does this entry
  touch on?" and lists all 11 in the page, one per row (two columns where they fit). It is open at first, so it can't be
  missed, and folds to the choices; an entry that already has some opens folded. When none are chosen, the first send's confirmation
  has the list too, in a box that scrolls so Send stays in view; it is never required. Publishing changes doesn't ask.
- **誰可以閱讀 (D37, replaces the share checkbox and the 提交 button):** three radio choices, side by side
  while they fit: 只有我 / 導師 (其他導師 on a leader's own entry) / 導師和同班學員, with a muted line saying
  what the choice means. A choice takes effect at once: 導師 from 只有我 asks "交給導師閱讀？" and sends the
  writing as it stands; the class asks the share confirmation (and sends first if needed); back to 只有我
  asks "改回只有我？" and is disabled, with the reason, once someone else has commented; class → 導師 needs
  no confirmation. Someone with no leader now isn't offered 導師, unless the entry is already there or it is the
  only way to stop sharing (ARCHITECTURE §8.20). After a leader stops sharing, the class choice is disabled with the reason until a
  發佈修改 that changes the entry. It is only in the editor (2026-12-10): the owner's entry view shows the
  chips by the date instead (§4.4), so the choice and the chips never repeat each other.
- **Voice notes (leaders only, D35):** under the body, a 錄音 button (hidden for students) and the entry's
  notes. Recording opens a sheet with a countdown from 2:00 and a stop button; it stops itself at the limit.
  Then 試聽 / 保留 / 重錄 / 捨棄. 保留 uploads the note at once (creating the entry first if it is new); it
  is heard by others only once the entry is sent or its changes published, and a note added or removed since
  shows a muted 待發佈 / 發佈時移除. After the
  sixth note the button is disabled with "每篇最多 6 段錄音". A refused microphone shows how to allow it.
  A recording not yet kept or discarded counts as unsaved writing (`useReportUnsaved`).
  Notes are recorded as MP3 in every browser (ARCHITECTURE §8.14); 我的 names the encoder (LAME, LGPL) and
  links its source.
- **Buttons at the end of the page**, not floating (2026-12-29), so the writer passes the practices and the who-can-read
  choice before saving; only the announcement editor's bar floats. Before the entry is sent, 儲存 (primary) and 歷史版本; once sent, 先儲存 (secondary),
  發佈修改 (primary) and 歷史版本. Enable and disable follow spec §5.2 (`editorButtons` in `rules.ts`).
- **History** opens as a bottom sheet (phone) or side panel (desktop) listing the versions, each expandable.
- **Leaving with unsaved changes** shows a confirm dialog. The diary editor sends nothing to the
  server by itself (2026-12-29: it would use up mobile data); its autosave is to the device, below.
  Announcements and comments work the same way.
- **Kept on the device (D60):** a second after a change (5 with photos), and when the app goes to the background, the
  writing is also in the device's IndexedDB, until it is saved; the status says "Not saved yet, kept on this device". Signing out on
  Me deletes it, so that asks first. Opening the entry (or the same kind of new entry) again brings it back with a notice; if the saved entry has
  changed since, a dialog asks: keep both, this device's or the saved one. Save without a connection says it is saved on this
  device and will upload; leaving then doesn't ask. A banner on any screen leads to an entry that couldn't be uploaded. ARCHITECTURE §8.24.
- **API:** `GET documents/:id` (with draft), `PUT draft`, `POST submit` (send, or publish changes),
  `POST withdraw` (back to 只有我), `GET versions`, `POST access`.
  Limit values come from `shared/src/limits.ts`.

### 4.4 Entry view (owner, leaders, readers of open entries)

- **Read-only (header revised 2026-12-10):** one line, wrapping on a narrow screen: the title, the
  author for non-owners, the chips, and the date at the right. The chips saying who can read it read as a phrase ("Visible to: only me",
  "Visible to: leaders", "Visible to: leaders and class"; 只有我看得到 / 導師看得到 / 導師和同班看得到). Then
  the body. No comment count in the header: the comments' own line gives it.
- **Practices (D59):** quiet chips under the header, in the reader's language: the first three, then "+ 8 more". No counts
  across entries.
- **Translation:** one small button at the right (low-key, 2026-10-15) that translates into the interface language (翻譯成中文 / Translate into English / Dịch sang tiếng Việt; D34, 2026-11-13), with the result shown as plain text below it. When the server
  has no translation provider (`GET /api/me` → `features.translation: false`), the buttons are greyed out.
- **Voice notes (D35):** under the body, one compact player per note (play/pause, elapsed / length). The audio
  downloads only when play is first tapped. Readers hear the submitted notes only.
- **Comments (revised 2026-12-10):** a "2 comments" line that folds the cards away, open while one is new
  (with a New comment chip), then one card per submitted comment: name, date and its translate button on one
  line, then the text, its edge and name in that leader's colour (D36; plain blue for members). A deleted account's name is followed by Former and its icon greyed
  (D47); people otherwise show as they are now.
- **Everyone comments (D44, built 2026-12-10):** a reader sees a small Write a comment under the others' cards,
  wherever they read the entry (Class, review, a homework's responses; one each; it becomes Edit once
  written). The author sees Add a comment under their entry in My Diary, and each of their comments has its
  own Edit (and Delete, in its editor); their cards carry an Author chip for everyone. Comment cards have no reply button. A class admin
  sees Unpublish on each comment (confirm dialog); the writer then finds it back in their editor, marked
  "Unpublished by a class admin". Members' cards are plain blue; leaders keep their colours. The comment
  editor is the same for everyone: no photo button, and a counter from 800 of 1,000 characters.
- **Who wrote it (D36):** a leader's entry shows 「name導師」 with a dot, and its body's left edge, in the
  leader's colour. The reader's own entry met outside 我的日記 is tinted (`--primary-soft`) with a 我的 chip.
- **Owner actions:** 編輯 (opens 4.3), the only way to change who can read it (2026-12-10: the 誰可以閱讀
  choice, or Post to class / Take back for a Class entry, is in the editor only). Chips by the date say who
  can read it, plus 有未發佈的修改 while saved changes wait; a draft has no separate note, the chip says it.
  編輯 sits at the end of the writing, on the translate button's row (編輯 at the left, translate at the right, where it is everywhere).
- **開放日記 (revised 2026-10-15; part of 班級 with announcements, §4.9):** just for reading. One month as a continuous feed of whole entries
  (title, date, author, text, translate, comments, a leader's own included), with no chips, counts, editing
  or sharing controls, the reader's own shared entries included. Filters: a day on the calendar and/or an
  author (those with shared entries that month), kept in the address; beside the feed on wide screens, folded
  under a one-line summary on phones. No page per entry. Stopping sharing happens elsewhere: the owner's
  share toggle, or 取消開放 beside the 已開放 chip in the leaders' review.
- **Visual weight (2026-10-15):** the entry is the most visible thing. Notes (pending changes) are
  muted lines, not boxes; a shared entry has no notice at all (in review, a small 取消開放 beside its chip). Without a translation provider the
  translate buttons are greyed, the reason in their tooltip. Formatting toolbars, translate and stepping use the compact
  size (`--touch-compact`, 40 px at 18 px text); main actions keep 45 / 52 px.
- **Posted comments (2026-10-15):** once submitted, a leader's comment reads like the others, with 編輯 to
  reopen it in the editor (and 取消 to close it again). Drafts and new comments open in the editor.
- **Everything is a continuous feed (2026-10-15):** 我的日記, 開放日記 and 批閱 show whole entries one after
  another, with no page per entry and no one-at-a-time view; filters (month, day, author or student) choose
  what the feed holds. Entries load as they come near the screen, so a leader's read audit only records what
  they reached.
- **API:** `GET documents/open?month=` → `documents`, rows `id, title, diaryDate, author
  {…, leaderColour}, commentCount`;
  `GET documents/:id` → `view` (`owner` / `leader` / `reader`) + content + submitted comments
  `{id, authorColour, authorName, submittedAt, body}` (with `authorDeleted` for a deleted account, D47; the owner also gets `isNew`);
  `POST translate {documentId|commentId, direction}`.

### 4.5 報數 (all)

- **Header:** the logo (400×80 placeholder), then what is recited as the heading, in the reader's language (D40) and a line "reciting together toward {goal}", or "reciting together" without a goal.
- **Stats:** one progress card leads. The all-time total is the largest number on the page; under it, a thick
  progress bar; under that, the goal and the percentage completed side by side, in large type (bar, goal and
  percentage only when there is a goal; the total counts the current round, D40). Below it, a slim "reported today"
  row (sum + number of entries). There is no separate goal tile (agreed).
- **Input card:** 今日報數 with a numeric keypad, a date choice (今天 by default, or one of the previous 4 days,
  shown as chips with day and weekday, "13日 週二", so all five fit one row at full width; 2026-11-16), 提交, and the 自動報數 checkbox with "每天凌晨 2:00" (the user's own time, D45). After 20 reports for
  the chosen date, 提交 is disabled with the reason. Reporting again for a date replaces that day's number
  (say so next to 提交 when the chosen date already has one).
  Trimming and clamping happen as the user types, with the notice in a live region.
- **Latest 20:** on phones this is a list, not a 5-column table. Each row shows name and today's count, then a
  muted line "總計 · 首次 · 最近". Rows alternate colours and auto-submit names are blue (spec §7.1). On desktop
  it's a real table with the spec's columns.
- **Built (2026-10-15):** the logo is a placeholder (`web/src/assets/count-logo.svg`, 400 × 80) to replace with
  the real green artwork. The form starts from the user's saved number; the typed number is saved quietly
  (debounced) for the 02:00 job. Auto-submit users are blue with the word 自動 too.
- **Changing the recitation (D40):** leaders and SYS_ADMINs get a 更改 / "Change" button by the heading. It opens
  a form on the page: what to recite (a dropdown of the list in the code), the goal (a number, or empty for none) and a
  "start counting again from 0" checkbox with a note that nothing is deleted. Saving says what changed. When a
  name change has switched a user's auto-submit off, their input card shows a notice above the checkbox until
  they tick or untick it.
- **Adding a recitation:** see DEVELOPING.md; the names go in all three string tables.
- **API:** `GET count/summary` (with `recitation`, `goal`, and `mine`: my number and manual reports per allowed date, for the "replaces"
  note and the per-date limit), `GET count/latest`, `GET/PUT count/settings`, `POST count`.

### 4.6 Account (all)

- **Profile (D49):** photo (picked and resized to 300×300 in the browser; without one, the name's initials on a
  tinted circle, here and in the page header), Name ("as the class will see it"), City, then Preferred contact:
  Email (default) / Phone, showing only that field; Name, City and that field are required. An email not confirmed yet says so, with a button that opens the code step in a sheet; a changed one says the old one still works. The other contact, if
  given before, is kept as saved, so switching back needs no retyping (a SYS_ADMIN choosing Phone with no
  email is told alerts are emailed). Then 儲存.
- **Appearance:** text size (with a live preview) theme (淺色 / 深色 / 跟隨裝置) and
  colours (素紙 / 蓮花 / 竹林 / 湖水, D54).
- **Storage used:** one information line under the name and username ("已使用 12.4 MB"), no limit or warning.
- **Signed-in devices:** device name from the user agent, "this device" marker, last used, and 登出 for each; below them "如何加到手機主畫面" (opens the install how-to, with which
  browsers can install).
- **Rows:** change password (a sheet), 登出.
- **SYS_ADMIN:** an authenticator section.
- **Codes made for me** (slice 52a): who made each and which device used it, here and as a banner on every device until OK.
- **Phase M (D51):** Add a device (shows a code, with its time left); a changed email asks for the code sent to it. Change password only for a SYS_ADMIN;
  the username is no longer shown. City (D56) is under Name, from slice 48.
- **Class admins (D55):** Members, a button in the class's tab (`/class/:id/members`): the invite link (`InvitePanel`, also on a
  SYS_ADMIN's page for the class): how many people can join, a large QR code, "23 of 35 joined" kept fresh, Save as image, Copy link,
  Close link; then the members, newest first, with City and when they joined, and Remove for students. A student who can't be
  emailed a code has Give code (`IssueCodeButton`, also in the user list and form): a confirmation, then a message to copy, shown
  once; Forgot password marks who asked. With slice 52b: Waiting
  to join (Name, City, phone, Give code, Decline) with a badge on the tab.
- **API:** `GET/PUT me` (including `fontSize`, `theme`, `palette`), `POST me/password`, `GET/DELETE me/sessions`,
  `POST me/totp/*`.

### 4.7 Leader review: 批閱 (revised 2026-10-15; merged into 班級 2026-12-09, D42)

**Since D42 there is no 批閱 tab:** class admins review in 班級 (§4.9), where entries show as described here
(my comment, the others', 取消開放), Unread is a button above the type filter, and the day and 學員 lists gave
way to Class's calendar and authors on the To leaders filter. What follows is the original design.

One tab and one feed of submitted entries, each in full: the text, translate, the other leaders' comments,
and **my comment**. A shared entry shows its 已開放 chip with a small 取消開放 beside it (with a confirm dialog;
**F3**, revised by D29: there is nothing to approve).

- **Filters** (beside the feed from 768 px, folded under a summary line on phones):
  - **未讀 (n):** what this leader hasn't read since it was last submitted (read audit, last 90 days, never their
    own); holds still while reading, pressing it again refreshes.
  - **Calendar:** a day's entries (the default is today, so a leader sees them at once); 20 per page,
    adjustable (spec §6.1).
  - **學員:** search, monthly counts; a student's entries for the calendar's month.
- **My comment:** a small 寫批注 until written; a saved draft opens in the editor (small toolbar, 暫存 /
  提交批注); once submitted it reads like the others, with 編輯 (and 取消) to change it. Changing the filter
  with an unsaved comment asks first.
- **Leaders' own diaries:** under 我的日記, identical to 4.2. They also appear in 批閱 like anyone's, and the
  leader may comment on them there; sharing them uses the owner's share box.
- **API:** `GET leader/calendar?month=` → `{date: count}`; `GET leader/documents?date=&page=&size=`,
  `?user=&month=` and `?unread=true&page=&size=` → per entry `id, title, author, myCommentState,
  otherLeaderCommented, unread, access`; `GET leader/users?month=` → names + counts;
  `GET documents/:id` per entry as it loads; `PUT comments/mine`; `POST access {action: unshare}`.

### 4.8 SYS_ADMIN (desktop first; revised 2026-10-15)

- **管理 / Manage (D50, slice 49):** a SYS_ADMIN also has a member's tabs, so management is one tab; its badge adds up open
  flags and waiting resets. Its screens have a small menu of their own on top: 注意 · 用戶 · 班級 · 筆記. Sign-in lands where the
  class role does. While there is only one SYS_ADMIN, a notice there asks for a second.
- **A weak password** (§4.3): a strip at the top of every page asks the SYS_ADMIN to change it; "Later" hides it until the
  app is next opened.

- **注意 (Attention):** its own tab with the open-flag count as its badge. Flags newest first (待處理 /
  已處理 / 全部): username, rule ("已達每日上限", "活動異常頻繁", "多次登入失敗", "一天內多個新裝置"), time, email
  state, and 查看活動 / 登出所有裝置 (confirm) / 鎖定帳戶 (confirm) / 已處理. A status line says whether email
  alerts are on ("電郵通知：未設定" or the recipient count, last send and failures). Below, the **activity
  summary**: per user, today or the last 7 days (entries, submissions, updates, counts) and storage, sortable.
- **Activity:** one user's events (from a flag or the summary) or everyone's, filterable by event, paged;
  times and events only (e.g. "上限：首次提交", "密碼錯誤", the device name).
- **用戶:** search with `?` / `*`, a role filter, and 全部用戶 / **等待重設 (n)** / **電郵未確認** (D51: who can't use an emailed code yet) / deleted: password resets are a filter
  here, answered on the row with 設定密碼, not a tab of their own (the tab's badge counts them). Table:
  checkbox (students only, never yourself), username, name, role, status chips (等待重設密碼, 已啟用驗證器),
  storage, created, 編輯 / 刪除 (confirm). Batch delete applies to selected students. Deleting marks the
  account (D47); deleted accounts are hidden unless a filter shows them.
- **新增 / 編輯用戶:** role, Name, the same Preferred contact choice as the account page (D49; here
  Name and contact may be left empty), photo (cropped and
  resized to 300 × 300 in the browser; initials without one).
  A new account's password is generated (8 characters, shown once in a dialog with a copy button, before
  anything else happens) or typed. An existing account has **帳戶安全** (設定密碼, 移除驗證器, 登出所有裝置,
  鎖定帳戶) and **刪除帳戶**; the actions on your own account that the server refuses aren't offered.
- **Since slice 47 (D52):** lists and dialogs show the Name, with the username small beside it; the search finds names,
  usernames and emails; Name is required on the form; a username left empty is made up and shown once with the
  password.
- **The SYS_ADMIN switch (D50, slice 49)** is a checkbox under the role, saying it gives no access to diaries. Turning it on
  shows the new password once. With several classes an existing account's role is shown, not chosen. In the list it is
  a chip beside the role, and the role filter finds someone under both.
- **Phase M (D51–D52), still to come:** the form has Name and a contact
  required and no username or password to type; lists show the Name first; a filter shows who has no confirmed
  way to sign in; 等待重設 becomes locked accounts. **Issue sign-in code** is on the user's row here, and for class admins in
  the class's Members list, for students who have no email; the code shows once with a copy button.
- **班級 / Classes (D53):** its own section since 2026-12-29 (before that, a button on 用戶). A list with each class's
  leaders, TAs and students counted, and a field to create one. A class opens to its name (rename), Add someone (exact
  username and role), and its members, each with a role choice and Remove (confirm). Below: Archive (confirm) or Bring back, and Delete (confirm; refused
  once anything is written there). With several classes, a new
  account's form asks which one they join, and an existing account's role is changed on the class's page.
- **日記管理:** search by username and/or date; the table shows title, date, author and state; delete with
  confirm. Metadata only. A second table, 公告, lists announcements (title, author, state, published, replies)
  with delete (confirm), for a departed leader's or a mistaken post; never bodies or replies.
- **報數管理** (a link on 報數): a banner when the latest 02:00 run is missing or failed (its time in the
  viewer's zone), the recent runs, 立即執行; all users with an auto-submit switch per row, totals, and deleting a user's
  entries (all, or a count-date range; confirm).
- **API:** as in ARCHITECTURE §7.3. User rows need `role, status, totpEnabled, storageBytes, createdAt`.

### 4.9 社群 (Community): announcements and shared diaries (D32, D33; added 2026-11-13, merged with D38's 班級 2026-12-01; tabs D53)

> "Class" below means the tab that is open.

- **Tabs (D53, 2026-12-27):** under the title, one for each of my classes by name, then **Everyone**, each with its unread
  announcements. They are links (`/class?class=:id`) in a row that scrolls sideways when the names don't fit. The menu
  opens the tab last used on this device, or else the first. Everything below belongs to one tab: its feed, filters,
  calendar, To do, Unread, drafts and + Write. What I may do follows my role **in that class**. Everyone has no Homework
  or To leaders filter, no To do, and no Homework under + Write.
- **Naming the class (D53):** someone in one class reads "your class" everywhere; with several, each is called by its
  name. The who-can-read choice has one option per class and one for Everyone; a place that already has my entry for
  that day is greyed out, with the reason. Post to …, and the announcement editor's "For …" line, name it too.
- **Archive (D53):** the last tab, for those with an archived class: a list of them. One opens as a tab does, under a
  note that it is archived, without + Write, To do or Respond.

- **Review in Class (D42, 2026-12-09):** class admins see the feed's entries as in §4.7 (the other class admins'
  comments, my comment, 取消開放). Above the type filter, **Unread (n)** swaps the month for the paged list of
  what they haven't read since it was last submitted; Back to the month returns. The type filter reads All ·
  Announcements · Homework · Open diaries, plus **To leaders** for a COURSE_LEADER: the month's entries sent
  to leaders only, which show nowhere else (a TA can't read them, so isn't offered it). Changing a filter with
  an unsaved comment asks first. `/review` redirects to `/class`.
- **Homework (D41, 2026-12-02):** a class admin ticks "This is homework" in the announcement editor (fixed
  once published; pinned by default) and may set a due date. Its card shows "Homework", the due date, my
  own response with who can read it ("My response · Only me / Leaders and TAs / Leaders, TAs and class" with
  Edit, or Respond; revised 2026-12-10: a private answer is an answer, not a draft, and nothing says "sent")
  and "Shared responses: N", which opens the prompt's page (`/class/homework/:id`). That page shows the prompt
  and its questions, then **My response** in full whoever can read it (framed, with Edit and who can read it;
  Respond if there is none), then the others' responses, compact: the author's name and date, no title or
  homework link (the page is the homework), others' writing cut to about six lines with Show all, a hairline
  between them rather than a card each.
  **To do** (D42), at the top of Class under All and Homework, a highlight (tinted, with the primary edge, so it shows in the dark theme too), lists the prompts I haven't answered, due or
  not, with Respond / Continue and Hide; a prompt there shows nowhere else in Class until answered or hidden,
  then returns to its place (pinned until due, then the feed). A class admin's own prompts are never in their
  To do. The Diary has no homework list. A response is written in Class (`/class/write/new?homework=:id`,
  then `/class/write/:id`; D48): above the editor, the prompt itself (Homework label, title, due date,
  description, translate and its questions), open at first and folded to one line once writing starts, so
  the student never goes back and forth; an arrow on its summary line says it opens and folds. Back goes to the
  prompt's page, and so do Save and Publish (2026-12-10), with a note saying who can read it now ("Saved. Only
  you can see your response."); when the editor was opened from that page it is Back, so the page isn't
  stacked twice. Changing who can read it stays in the editor. A response has no title field
  (2026-12-10): it carries the prompt's title, renewed on every save, and is headed elsewhere by a
  "Homework: …" link to the prompt. The who-can-read choice reads Only me / Leaders and TAs / Leaders, TAs and
  class. On the prompt's page my response is headed by one line: My response, the date, who can read it. TAs' names read "TA …" where leaders' read "Leader …".
- **Review (D41):** class admins see, on the prompt's page, "Who has responded" (each student: No response /
  Responded / Reviewed, "Read by …", and "N of M responded"; a response kept to Only me is no response) and then every sent response,
  compact as above, where reaching one reviews it. Being read is never shown to the student (D48).

The 開放日記 feed (§4.4) grows into the class page: the leaders' announcements (公告) and the entries members
have shared, in one month feed.

- **Filters:** a type filter 全部 · 公告 · 開放日記 (a `SegmentedControl`) beside the existing day and author
  filters, all kept in the address. The calendar shows under every type (revised 2026-11-14): a dot in the 公告
  chip's colour on days with announcements (by publish day in the reader's own time zone, D45), the blue dot on days with shared entries,
  side by side, and under 全部 a legend naming them. The day narrows announcements and shared entries alike;
  the author narrows shared entries only. Pinned announcements stay above the feed whatever the day, so they
  get no dot.
- **Pinned** announcements sit above the feed in every month, newest first, marked 置頂.
- **The feed** mixes announcements (by publish time) and shared entries (by when they were first
  submitted, showing that date and time in the reader's current time zone, D45; an update doesn't move one), newest first, each in
  full as it comes near the screen (so opening counts as reading, as in 批閱). Each entry opens with its
  author's line (2026-12-10): their avatar (profile photo, or initials without one) and name, so a mixed feed
  says at a glance whose each entry is. Photos come from `GET /api/people/:id/photo` (signed in; never cached,
  as profile fields are encrypted at rest; none for a deleted account), only for authors flagged `hasPhoto`.
- **Announcement card:** a 公告 chip, title, the leader's name (greyed, followed by Former, for a deleted account, D47), the publish
  time and, once edited, "已編輯 10:42"; the body in the serif face; a play button when recorded (🔊 on the
  card's chip row, as an icon with text); translate; the reply count; then the replies. Leaders also see
  "已讀 14/20" (how many of the class have opened it, never who).
- **Folding an announcement (2026-12-28):** in the feed, an arrow at the far left, the kind and the title are one button
  that folds the card down to them and a line with the due date, pinned, the author and the time (2026-12-29; no
  preview of the description, since opening a card is what marks it read). Open at first; the device remembers what its reader folded
  (`web/src/lib/foldedAnnouncements.ts`), and an edit by the author opens it again. A folded card isn't fetched, so
  new replies in it stay unread, with 新 beside the title, until it is opened. A homework's own page doesn't fold.
- **Replies:** each shows the author's name, time (and 已編輯), the text and a small translate button. Replies
  from others since the reader last opened the announcement are marked 新. Below them, a plain text box
  (140 characters, the old tweet length, 2026-12-10; a counter from 112) and 回覆. Authors get 編輯 and 刪除 on
  their own replies; leaders get 刪除 on any (confirm). The thread folds to one line with an arrow ("No replies
  yet" / "3 replies"; under homework "Ask a question" / "Questions (3)") unless it holds something new. Lean:
  questions and answers alike are set in from the announcement behind one thin rule, in small text with no
  boxes; a leader's or TA's answer is marked only by its name, "Leader …" / "TA …" in the primary colour
  (D48). Under homework the thread sits between the prompt and the responses, since questions often clarify it. An announcement's card is
  tinted with that edge, its kind (Announcement or Homework) beside the title and its description in the
  interface face, so it never looks like a diary entry.
- **+ Write (D42, 2026-12-09)** sits at the top of Class for everyone. A student goes straight to the entry
  editor inside Class (`/class/write/new`, then `/class/write/:id`; D48); a class admin first picks, in a sheet, **Announcement**, **Homework**
  (the announcement editor with "This is homework" and 置頂 ticked) or **Entry**. An entry written from Class
  is for the class (D43): in place of the who-can-read choice, a "Who can read this" section says it is
  written for the class and offers **Post to class** (confirm each time it is posted), and once posted
  **Take back** (confirm; disabled with the reason once someone else has commented). It can be saved as a
  draft first. A draft never posted comes back as the next Today's entry, to continue or erase. If a class
  admin stops sharing it, the section says so, and Publish changes posts it again. Once the class has the
  day's entry from me, the student's + Write and the admins' **Entry** read **Today's entry**; tapping either
  asks the server which entry to open. Like the who-can-read choice, the section is in the editor only. Writing
  opened from Class stays there: the Class tab stays selected and Back returns to Class even when the editor
  was opened directly (Edit on my own entry in Class opens the same Class editor). The button names the class (D53).
- **Class admins write announcements** in the announcement editor: the diary editor
  (same toolbar, limits and counters), a title (needed to publish), 置頂 checkbox, and a bottom bar with 暫存
  (secondary) and 發布 (primary; reads **更新** once published). Drafts appear only to their author, in a
  "草稿" group above the feed. On a published one the author gets 編輯; any leader gets 刪除 (confirm).
  Recording (D33, ARCHITECTURE §8.13) adds 錄音 to this editor in a later slice.
- **Unread badge** on the 班級 tab: announcements never opened, or with replies from others since. It is
  refetched every minute while the app is visible.
- **Empty month:** "這個月沒有公告或開放日記".
- **API:** `GET announcements?month=` → `{pinned, announcements, drafts}`, each `id, title, state,
  authorName, mine, publishedAt, editedAt, pinned, replyCount, unread` (+ `seenBy {read, of}` for leaders);
  `GET announcements/unread` → `{count}`; `GET announcements/:id` (marks read) → the same plus `body` and
  `replies {id, authorName, mine, body, createdAt, editedAt, isNew}`; `POST announcements`, `PUT :id`
  `{title, body, state, pinned}`, `DELETE :id`; `POST :id/replies`, `PUT/DELETE announcement-replies/:id`;
  `POST translate {announcementId|replyId, target}`; and the shared entries as in §4.4.

### 4.10 Download (D63; ARCHITECTURE.md §8.26)

A small **Download** button under the month in My diary (all) and beside Members in a class's tab (its class admins). It opens a
sheet that says what the filters show, offers the month or day on screen or **All months**, and says what the file leaves out and, for a class,
that it holds other people's writing. While it works it counts the entries; closing the sheet stops it. Then the
browser saves the Word file and a toast says how many items it holds.

## 5. Components

`AppShell` (role-aware tabs/top bar), `LanguageToggle`, `Button` (primary / secondary / quiet / danger),
`Chip`, `EntryCard`, `MonthNav`, `Calendar`, `RichEditor`, `SaveStatus`, `Notice`, `Toast` (live region; shows
"錯誤代碼：abc123" on failures), `TranslateBlock`, `CommentCard`, `CommentEditor`, `SegmentedControl`,
`CheckboxRow`, `CountInput`, `StatTile`, `ProgressBar`, `DataTable` (scrolls sideways in its own box),
`ConfirmDialog`, `Sheet` (bottom sheet on phone, side panel on desktop), `InstallHelp`, `EmptyState`,
`ErrorState`, `AnnouncementCard`, `ReplyThread`.

Every component is built and checked in both themes and at 16 and 22 px. Each one gets a Playwright visual
snapshot at 360 px and 1280 px.

## 6. Implications for the backend (folded into ARCHITECTURE.md §5, §7.3)

1. **Unseen comments:** add `comments.seen_by_owner_at`, set when the owner opens the entry. It drives the
   comment chip and replaces client-side diffing for the 有新批注 toast.
2. **Leader list fields:** `myCommentState` and `otherLeaderCommented` per entry, computed in the list query.
3. **Calendar counts:** a month → per-day count endpoint for submitted entries.
4. **User preferences:** `users.theme` (`light | dark | system`) and `users.palette` (D54) next to `font_size`.
5. **Device labels:** derived from the user agent at login. No IP geolocation (it would need another
   dependency); the mockup's location text will be dropped.
6. **Monthly counts per user** for the leader's 學員 list.

## 7. Strings and language

- The spec mixes simplified and traditional characters (暂存, 报数, 两次密码输入不同, 翻译, 历史版本,
  有新文档). The zh-Hant table uses traditional throughout: 暫存, 報數, 兩次密碼輸入不同, 翻譯, 歷史版本,
  有新文件 / 有新批注. "攥写日记" in spec §6.2 is a typo for **撰寫日記** (F5, agreed).
- English UI name: **Cultivation Diary** for 修行日記 (agreed). 報數 counts **Great Compassion Mantra** recitations:
  its tab was 大悲咒 / "Mantra" (2026-10-15); since D40 (2026-11-16) a leader sets what is recited, so the tab is
  持誦 / "Recitation" (prayer-bead icon) and the page heading is the chosen recitation's name; 批注 is
  "comment", 導師 is "course leader" ("Leader …" before a name), and 學員 is "student".
- Every string lives in `web/src/i18n/{zh-Hant,zh-Hans,en,vi}.ts` (alert emails, written by the server, use
  `server/src/i18n/`; ARCHITECTURE §8.10). Dates use `Intl.DateTimeFormat` with the active locale
  (10月14日 週三 / Wed 14 Oct / Thứ 4, 14 thg 10).
- 社群 is "Community" / *Cộng đồng* (D53) and 班級 is "Class" / *Lớp* (D38), one of its tabs; 所有人 is "Everyone" / *Mọi người*; 公告 is "Announcement" / *Thông báo*; 回覆 is "Reply" / *Trả lời*.
- Simplified Chinese (D58; draft, for review) uses mainland wording: 退出登录 (never 注销), 邮箱 / 邮件, 照片, 主屏幕,
  归档, 提交 for 送出, 社区 for 社群, and “ ” quotes.
- Vietnamese (draft, for review): 修行日記 Nhật ký tu tập; 大悲咒 Chú Đại Bi, a recitation one *biến*; 批注
  *lời phê*; course leader *người hướng dẫn*; student *học viên*; 我的筆記 *Ghi chép của tôi*; 班級 *Lớp*; an entry *bài*; 批閱 *Duyệt bài*.

## 8. Accessibility checklist

- Real `<button>`, `<a>` and `<label>`/`<input>` elements; icon-only buttons have `aria-label`.
- Focus is always visible (3 px ring), and dialogs trap focus and return it on close.
- Save status, count notices and toasts are announced in `aria-live` regions.
- No information is carried by colour alone; chips always include text.
- Motion is reduced when `prefers-reduced-motion` is set.
- The e2e suite runs axe checks on every screen in both themes.

## 9. Installable app UX

- The diary installs as 修行日記. (The community's 報數 is its own app, 大悲咒共修報數, since 2026-11-16: D39.)
- After the user's third visit on a phone browser that supports installing, a dismissible banner offers
  "加到主畫面" once. The Account page always has the how-to.
- When a new version is ready, a banner at the top offers "新版本可用 — 重新載入". It's never shown while an editor has
  unsaved changes; it waits until they're saved.
- With no connection, the app shell shows "目前離線" instead of the browser's error page. On a remembered device it opens as whoever
  was signed in, with their own entries as last opened (D61); writing carries on, a new entry can be started, and Save queues it
  (D60, §4.3). My Diary lists what waits to upload, and says that comments may be missing. Everything else says it needs a
  connection. "Keep my diary on this device" under Signed-in devices in Me turns this off.

## 10. Frontend libraries (F4, agreed)

| Library | For |
|---|---|
| **TanStack Query** | Everything the screens fetch from or send to the API |
| **Tiptap** (on ProseMirror) | The rich-text editor for diary entries and comments |
| **vite-plugin-pwa** | Manifest + service worker (already in the approved stack) |

Styling uses plain CSS modules plus the custom properties above, with no CSS framework.

### 10.1 Why TanStack Query

The screens need several data behaviours that are easy to get subtly wrong by hand:

- **Polling that pauses.** The spec wants a 30 s check for new entries and comments that never runs in the
  editor (§6.2) and should stop when the app is in the background. TanStack Query does this with a per-query
  `refetchInterval` that is off unless the screen is mounted, and it already pauses when the tab is hidden.
- **Refreshing after a change.** After 提交, the list, the entry and the comment counts must all update. Mutations
  invalidate the affected queries by key, so there is no hand-written "remember to reload X" code to miss.
- **Retries and errors.** Flaky phone connections get automatic, limited retries; failures surface once, with the
  request ID for the error toast (§12.7).
- **No duplicate requests.** Two components asking for the same data share one request and one cache entry.
- **Testability.** Hooks can be tested against a fake API without a browser.

Alternatives considered: **plain `fetch` + React state** would reimplement all of the above, and the old app's
polling and refresh bugs came from exactly that code. **SWR** is similar but smaller; it has weaker support
for mutations and cache invalidation, which this app relies on. **Redux Toolkit Query** is capable but brings
Redux, which nothing else here needs. TanStack Query is about 13 kB gzipped, framework-agnostic in its core, and
the most widely used option, so maintenance risk is low.

### 10.2 Why Tiptap

The editor is the hardest component in the app and the one most likely to lose a user's writing:

- **The old approach is deprecated.** The spec's editor (contentEditable + `document.execCommand`) relies on a
  browser API that is officially deprecated, behaves differently across browsers, and caused the spec's own
  caret-jump bug (§5.2).
- **A document model, not raw HTML.** Tiptap is built on ProseMirror, which keeps a structured document and
  renders it, so loading saved text never moves the cursor, and undo/redo works reliably on phones.
- **Exactly the allowed formatting.** We enable only the extensions the spec lists: paragraph, headings
  H1–H3, bold, underline, font family, font size and image. Pasted content is reduced to that schema, and the
  server's sanitiser uses the same allowlist, so what the editor produces always survives sanitising unchanged.
  This closes the stored-XSS gap in the old app.
- **Images.** A small custom node lets us run the downscaling step (ARCHITECTURE §8.3) on insert, show the
  "picture made smaller" notice, and enforce the size caps before anything is sent.
- **Mobile and CJK input.** ProseMirror handles input methods (IMEs) such as Chinese input correctly, which
  is a well-known weakness of hand-rolled contentEditable editors.

Alternatives considered: **Lexical** (Meta) is good but younger, with fewer ready-made extensions and more of
its own conventions. **Quill** has a fixed model that is harder to restrict to an exact allowlist, and its v2
ecosystem is still settling. **Slate** is flexible but low-level, so we would be writing much of the editor
ourselves. **Plain ProseMirror** is what Tiptap wraps; Tiptap saves a large amount of setup code without hiding
ProseMirror when we need it. Tiptap's core and the extensions we need are MIT-licensed; we use none of its
paid cloud features.

## 11. Decisions

| # | Question | Decision (all agreed 2026-10-14) |
|---|---|---|
| F1 | Tapping an own entry: open the editor directly (spec §6.1) or a read view with 編輯? | **Read view** first, because that's where comments and translations live, and it avoids accidental edits. Since 2026-10-15 the read view is the 我的日記 feed itself, with a small 編輯 on each entry |
| F2 | List style: the spec's table with ✅/❌ and +/− expand, or cards with chips? | **Cards** on phones; leaders and admins keep tables on desktop. The values-only rule still holds |
| F3 | Approving an open request: the spec's checkbox, or explicit 批准開放 / 婉拒 buttons? | **Buttons**, plus the confirm dialog on approve; the current state is shown as a chip. **Superseded 2026-10-19 (D29):** no approval; leaders have only 取消開放, with a confirm dialog |
| F4 | Libraries in §10 | Approve TanStack Query and Tiptap |
| F5 | zh-Hant strings in traditional characters throughout, fixing 攥写 → 撰寫 | Yes |
| F6 | Offline writing (queue drafts while offline) | Not in v1; show an offline notice. Revisit after real use. **Superseded 2026-12-29 (D60):** writing is kept on the device, and a diary entry saved offline uploads later |
