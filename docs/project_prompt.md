# Diary App (修行日記) — Requirements & Flow Specification

> **Purpose:** a complete functional specification for an AI coding agent to build this application **from scratch** (a web app, installable on phones). It describes *what the app must do and how it flows* — not how the existing code is written.
> Consolidated from the original requirement rounds (old project `F:\ai_workspace\diary_webapp`) and the deployed, many-times-revised behavior (`F:\ai_workspace\diary-app`).
> **Revised 2026-10-14:** multiple course leaders and SYS_ADMINs, server-held encryption keys, installable web app instead of an Android app; usage limits and
> SYS_ADMIN activity alerts. Design decisions are recorded in `docs/ARCHITECTURE.md`.
> **Revised 2026-10-19:** sharing is the author's choice, with no leader approval; leaders may stop sharing an entry (D29).
> **Revised 2026-11-02:** 報數 opens to the public on its own site, with self-registered mantra-only accounts (COUNT_USER);
> the diary stays curated, with no self-registration (D30, D31).
> **Revised 2026-11-16:** the mantra site became its own app in its own repository (D39). The diary has no second site,
> no self-registration and no COUNT_USER role; diary members keep 報數 inside the diary, as a separate tally.
> **Revised 2026-12-01:** course announcements (公告) from class admins, which the class reads and replies to, share
> the Class (班級) page with the shared diaries (D32).
> **Revised 2026-12-27:** members sign in with an email or phone number and a one-time code, without a password; only SYS_ADMINs
> keep one. SYS_ADMIN becomes a permission added to a TA or leader (D50–D52).
> App title: **修行日記** (English: **Cultivation Diary**) · Languages: English (default since 2026-12-10, D45) / 繁體中文 / 简体中文 (added 2026-12-28, D58) / Tiếng Việt (added 2026-11-13, offered once its wording is reviewed), switchable everywhere.

---

## 1. Product Thinking

This is a private diary platform with a supervision workflow:

1. **Users write diaries** privately. Content is encrypted at rest, and being an administrator who manages accounts (SYS_ADMIN) gives no access to it (D50).
2. **Course leaders (COURSE_LEADER)** — one or more — can read every *submitted* diary and attach **comments (批注)** to them. A user's unsubmitted drafts are never visible to leaders. A comment is invisible to the user until its writer submits it.
   **Everyone who can read an entry may comment on it** (revised 2026-12-10, D44): leaders, TAs and, on shared entries, classmates; one comment each, with no replies to comments, so there are no chains of back-and-forth. The author may comment on their own entry any number of times.
3. **Users may choose to share** a diary with their class. No approval is needed, to keep leaders' work light; once shared, everyone in the class can read that diary's content and submitted comments, and write their own comment. Any course leader can stop sharing an entry, and its author can share it again only after updating it.
4. Separately, everyone participates in a collective **报数 (daily count)** of their **Great Compassion Mantra (大悲咒)** recitations: each user reports how many times they recited it that day, contributing to a shared goal of 10,000,000 recitations, with an optional automatic daily submission. The page is titled 大悲咒共修報數, and its tab reads 大悲咒 / Mantra (2026-10-15).
   Diary users are curated: they join through a class's invite link, passed on outside the app (§4.5, D55), or a SYS_ADMIN creates their account. (The wider community counts in a separate app, 大悲咒共修報數, since 2026-11-16.)
5. **Class admins post announcements (公告)** to the whole class (recordings and transcription are planned, D33). Diary members read them and reply in one thread the whole class sees. Announcements and shared diaries live together on the **Community (社群)** page, which has a tab for each class a member is in and one for **Everyone** (D53).
6. A **web app** serves all of this and can be **installed on a phone's home screen** (web app manifest). An Android wrapper app is a fallback, built only if installing the web app proves impractical for the users (§9).

**Golden rules:**
- Every modification resumes from what is already saved in the database — never from a blank state.
- Only the person who owns the data (or a course leader, for submitted diaries) may read it in plaintext. Being a SYS_ADMIN covers accounts and metadata and must **never** by itself give access to diary content or comments; only a class role does (D50).
- When changing the app, touch only the feature in question — never disturb already-tested functionality.

## 2. Users & Roles

| Role | Count | Purpose |
|---|---|---|
| NORMAL_USER | any | Write diaries, read open diaries and comment on them (D44), read and reply to announcements, report counts |
| TA | any | Help run the class like a leader (comments, unpublishing comments, stop sharing, announcements, 持誦 settings) but read only *shared* diaries, never ones sent to leaders only; may keep their own diary (D41) |
| COURSE_LEADER | one or more | Read all submitted diaries, write comments, unpublish comments, stop sharing, post announcements; may keep their own diary |
| + SYS_ADMIN (added to any account, D50) | two or more | Manage users & documents (metadata only), issue sign-in codes, recover other SYS_ADMINs, administer 报数. Reads only what the class role reads |

- **Roles belong to a class** (D53): someone can lead one class and be a student in another. An account's own role is the highest it has in any class. SYS_ADMINs create classes and assign their leaders and TAs; a class's leaders and TAs bring in its students with an invite link (§4.5; until it is built, a SYS_ADMIN adds them). A finished class is archived: its members still read it, but nothing new is posted and its leaders receive no new diary entries. A SYS_ADMIN can delete a class made by mistake, while it is empty. Everyone in every class also belongs to the **Everyone** group, which all leaders and TAs run.
- An account's class role is NORMAL_USER, TA or COURSE_LEADER. **SYS_ADMIN is a switch on the account, separate from its class roles**, so a maintainer needs one account, and joining or leaving a class never changes it. A SYS_ADMIN in no class is an ordinary member of Everyone. The usual maintainer is a TA + SYS_ADMIN, who reads shared entries and homework responses like any TA; a leader + SYS_ADMIN is possible but rare, and reads what a leader reads.
- **At least two SYS_ADMINs.** Deleting one or switching one off is refused if fewer than two would remain. While there is only one (a new server), the management screens show a warning until a second is added. Locking a hijacked SYS_ADMIN is allowed as long as another can still sign in.
- A COURSE_LEADER may also keep their own diary, exactly like a NORMAL_USER. Leaders treat it like anyone's: other leaders may comment on it and stop sharing it. Leaders and TAs have the same one-entry-a-day rule (§5.5).
- A TA's own diary is read by the leaders, like a student's; other TAs never see what a TA sends to leaders only.
- SYS_ADMIN accounts must log in with a strong password and a second factor (authenticator app, TOTP). Turning the switch on signs the person out everywhere and gives them a password; they set up the authenticator at their next sign-in.
- **Production starts empty.** The first SYS_ADMIN is created with a server command-line tool. SYS_ADMINs then create classes and assign roles. Nobody joins without an invite link or a SYS_ADMIN (§4.2).
- **Test environments** are seeded with sample accounts and diaries (§11). The seed must refuse to run against production.
- Courses (separate, isolated groups of users each with their own leaders) are **out of scope** for now; the whole app behaves as a single course. The design should not make adding them later unduly hard.

## 3. Data Concepts & Security Requirements

**user profile** — username (immutable; random for new accounts, D52), a password for SYS_ADMINs only (D51), one preferred contact (email or phone; D49), also used to sign in, photo (auto-resized to 300×300 on selection; initials without one), one name as the person wants it shown (D49), **city** (D56: helps tell people apart; anyone may see it, like the name), preferred font size; whether the account is deleted (D47: a deleted account is kept, can't sign in, and everything it wrote stays, marked Former).

**document (diary)** — title (stored in plaintext), practices (plaintext; Diary entries only, D59), content (**encrypted**), date (the writer's own day on which the entry was **created**: their device's local date, with each day starting at 04:00, set by the server; a user starts **one Diary entry per day, and has one entry per class per day** (D43), and can never choose or change the date), submitted flag (never submitted / submitted), current unsubmitted draft (**encrypted**), sharing (private, or shared with one class or the Everyone group; D53), whether a leader stopped sharing it since its last update, and up to **3 submitted history versions** (**encrypted**).

**comment** — belongs to one document and one reader of it (anyone who may read it, D44); text (**encrypted**); state (draft / submitted); whether a class admin unpublished it. Each reader has at most one comment per document, which they may edit and resubmit; the document's author may write any number. Comments have no replies.

**announcement (公告)** — author (a course leader), title (stored in plaintext), body (**encrypted**; rich text like a diary entry), state (draft / published), publish time, edited time, pinned flag, and optionally one voice recording (**encrypted**) (§6.7). Each announcement has its own random data key, like a document.

**reply** — belongs to one announcement and one diary member; plain text (**encrypted** with the announcement's key); created and edited times.

**count entry** — username, daily count (positive integer, 1–5000), count date (today or up to 4 days earlier, in the user's own day, D45), submit time, auto-submit flag.

**recitation** — what is recited (picked from a list kept in the code, each named in every interface language, e.g. Great Compassion Mantra / 大悲咒 / Chú Đại Bi), the goal (a positive number, or none), whether counting starts again from 0, and the date it applies from. Kept for good, so every count date has a known recitation (§7.5).

**Encryption requirements (non-negotiable):**
- Diary content, drafts, history versions, comments, announcement bodies, recordings and replies are encrypted with **AES-256-GCM**, with a unique random nonce per encryption.
- Every document and every announcement has its own random data key (DEK).
- Each DEK is stored wrapped (encrypted) by a **server-held diary key** that lives in server-side secrets, never in the database or the repository. Key versions are recorded so the diary key can be rotated by re-wrapping DEKs.
- Profile fields (name, phone, photo) are encrypted the same way, with their own per-user DEK wrapped by a separate server-held profile key. Username and email stay plaintext (needed for login and uniqueness); a phone number is found through a keyed hash (HMAC) held beside its encrypted value; titles stay plaintext.
- Passwords (SYS_ADMINs only, D51) and sign-in codes are used **only to authenticate**. Passwords are stored as a slow hash (argon2id), codes as a keyed hash; neither is ever logged. Password changes, resets and codes never affect encrypted data: users always keep access to their old diaries.
- Who can read what is enforced by the server's permission checks on every request. Code paths that serve the SYS_ADMIN screens must never decrypt diary content, comments, announcements or replies.
- A locked account is marked `RESET_PENDING`: nothing signs it in until a SYS_ADMIN unlocks it.
- Consequence to design for: losing the server-held diary key loses every diary. Its backup and rotation are operational requirements (see §12.3 of the engineering standards).

## 4. Authentication & Account Flows

### 4.1 Signing in
> Agreed 2026-12-27 (D50–D52, D55, D56), built in the steps of ARCHITECTURE.md Phase M. Until a step ships, the app keeps username + password + CAPTCHA for everyone, and Forgot password.

- **Members, TAs and leaders have no password.** They enter their **email or phone number**, then a **one-time code**. Nobody needs to know a username.
- **A code comes from one of three places:**

| Code | Who | How it arrives | Valid |
|---|---|---|---|
| Email code | Anyone with a confirmed email (or a new account, §4.2), except a SYS_ADMIN | Emailed when they ask for it at sign-in: 6 digits | 10 minutes, one use, 5 wrong tries |
| Issued code | Someone with a phone number and no confirmed email (common in mainland China) | A class admin or SYS_ADMIN issues it and passes it on outside the app, e.g. over WeChat: 10 characters, no look-alikes | 3 days, one use |
| Device code | Anyone already signed in on another device, except a SYS_ADMIN | "Add a device" on the account page shows it: 8 characters, no look-alikes | 10 minutes, one use |

- Codes, never links: a link tapped in WeChat opens in its built-in browser, and would sign the person in there instead of in their own browser or the installed app.
- **Sign-in is in steps:** the email first, then the code. Another code can be asked for after a minute; the page gives no other hint. Under the code is "Use a password instead", the same for everyone, so the page never shows who is a SYS_ADMIN; a device where someone signed in with their email and password goes straight to the password next time. Until slice 52 the first field also takes a username, for members with no email.
- **A SYS_ADMIN signs in with email or phone number, password and a 6-digit authenticator code** (§4.3). No sign-in code of any kind works for an account that is a SYS_ADMIN.
- Asking for an email code, and signing in with a password, need a **human verification** (CAPTCHA). CAPTCHA failure refreshes the question automatically.
- CAPTCHA = a distorted image of a simple **addition or subtraction** question (never ×/÷). Image styling: gradient background, ~200 random colored noise dots, per-character random rotation/skew/color, 5 Bézier interference curves, 15 faint decoy characters. A "更新" refresh button sits beside it. The answer must never be sent to the client in readable form.
- The sign-in page answers the same way whether or not an account exists. **An email nobody has an account with gets nothing**: no code and no account; only an invite link lets a new person in (§4.5). It tells people with no email to ask their class admin for a code.
- Login lands on the role home (COURSE_LEADER or TA → leader home, else user home); a SYS_ADMIN also has the management screens. 报数 is one tab away.
- A **"remember this device"** option keeps the user logged in on that device (browser or installed app) for up to 90 days of inactivity, renewed by every use (30 days for leaders, TAs and SYS_ADMINs). Devices are listed on the account page and can be signed out individually.
- **One email code a minute** and five an hour for each email address, with a countdown on the button. Per connection the limit is looser (10 a minute, 60 an hour), because a class joining together on one Wi-Fi network shares one address. Sign-in attempts are limited per IP and per account.

### 4.2 Accounts and contacts (no open registration, since 2026-11-16)
- Nobody registers on their own: people join through an invite link (§4.5), or a SYS_ADMIN creates the account (§6.5). Self-registration for 報數 lives in the separate mantra app (D39).
- A new account needs a **Name** and an **email or phone number**. Its username is generated at random (e.g. `m-7k3qx9`), never made from the name or email, and is shown only to SYS_ADMINs. Accounts from before keep their usernames.
- An email signs someone in only once its owner has **confirmed** it by entering a code sent there. The one exception is a new account's first sign-in: the account is still empty, so the email a SYS_ADMIN typed is used, and that code confirms it. When someone changes their email, the old one keeps working until the new one is confirmed.
- **Missing details come first** (2026-12-27): someone whose Name, City or contact is missing fills them in before anything else when they sign in or open the app; then someone whose email isn't confirmed is asked to confirm it. Confirming can be put off ("Later") until the next sign-in or a week, because an email may not arrive.
- A phone number is stored with its country code (picker, default +86) and belongs to one account. The app never sends anything to it: it only identifies the person. Family members who share a number need an email, or a number of their own, for the second account.

### 4.3 Issued codes, and SYS_ADMIN passwords
**Issued codes**
1. A class admin (leader or TA) can issue a code only for a **student with no confirmed email in a class they run** (revised 2026-12-27: someone in China may have an email that ours never reach). A SYS_ADMIN can issue one for anyone who isn't a SYS_ADMIN, including someone who has lost their email.
2. The code is shown once to the issuer, in a message ready to send with the web address and username (until phone sign-in exists, it is entered with the username, in place of the password). They must be sure they are talking to the right person. A new code replaces the last one.
3. The person's signed-in devices show who issued a code and when, and then which device used it. The activity log records both.
4. Why the limits: whoever issues a code could use it to sign in as that person and read their diary. The limits keep that to the few who need it, and the notice makes misuse visible; neither can fully prevent it.

**Forgot password** (revised 2026-12-28, until members have no passwords)
- It tells the person's class admins (on Members, if they may issue a code) and the SYS_ADMINs (Asked for help) that they need a code. **It locks nothing:** the old password and signed-in devices keep working, and signing in ends the request.
- A class admin can't issue a code for a locked account, for someone who is a leader or TA anywhere, or for a student a class admin added by username. A SYS_ADMIN can; for a locked account, the code unlocks it and ends the old password.

**SYS_ADMIN passwords**
- **At least 14 characters**, and refused if it is a commonly used password, contains the person's name, username or email, or is mostly repeated characters or a simple sequence. Generated by default; a typed one must pass the same rules. A SYS_ADMIN whose older password doesn't pass can still sign in, and is reminded to change it until they do (revised 2026-12-27).
- There is no Forgot password. **Another SYS_ADMIN** issues a new generated password (shown once) or resets the authenticator; the server command-line tool is the last resort. Either signs the account out everywhere and alerts the other SYS_ADMINs.
- **At least two SYS_ADMINs**, so one can always recover the other (§2).

### 4.4 Account page (all roles)
- View/edit profile, City included; photo picked from local files and resized to 300×300.
- Text size: 標準 / 大 / 特大 / 超大 (16 / 18 / 20 / 22 px), default 大 (18 px). Many users are older; every page must stay usable at the largest size.
- Add a device: shows a device code (§4.1). Not for a SYS_ADMIN.
- Any notice that a sign-in code was issued for the account, by whom, and which device used it (§4.3).
- Change password (SYS_ADMIN only; the rules in §4.3): current password + new password + confirm; mismatch → "两次密码输入不同", nothing changes. Other sessions are signed out.
- Signed-in devices, each with a sign-out button.
- Storage used: the total size of the user's entries (including drafts and history versions) and profile photo. Shown for information only; there is no storage limit (§5.5).
- Theme: light / dark / follow the device.
- Colours: Paper (default) / Lotus / Bamboo / Lake, each in light and dark. Status and leader colours stay the same in all of them.
- SYS_ADMIN: set up / reset the authenticator app.
- Logout.

### 4.5 Joining a class by invite link (D55)
**The link** (revised 2026-12-28)
- A class admin, or a SYS_ADMIN, makes an invite link for one class and shows it as a QR code to scan, or passes it on outside the app. Its address carries a long random code, so nobody finds it by guessing or by accident. Whoever is given it may join.
- **It works for 7 days**, or until a class admin closes it, which they can do at once when everybody is in. A class has one link at a time; making a new one ends the old one. Archived classes and Everyone have none.
- **Its maker sets how many people can join with it**, a few more than the class expects, and can change the number while it is open. Only people who join count: scanning again, a mistyped email or an unused code doesn't. The screen shows how many have joined.
- People who use it join as **students**, straight in, with nobody approving them. Class admins review afterwards: their Members screen lists the newest first, with name, city, when they joined and whether it was by link, and they can remove a student.

**Someone new, with an email**
1. The page names the class and asks for their email, with the CAPTCHA of §4.1.
2. A 6-digit code is emailed (the limits per address of §4.1; the link as a whole may ask for twice its places an hour, however many share a connection).
3. After the code, they give Name and City. **Only then does the account exist**, in the class and signed in, so there are no nameless accounts and nothing is kept about someone who stops halfway. Then the app shows how to add it to the home screen.

**Someone who has an account**
- **Signed in in this browser:** the page asks "Join {class} as {name}?", and one tap adds them.
- **Not signed in** (often because WeChat opened the link in its own browser): they enter their usual email. The code signs them in to their existing account and adds the class; they aren't asked for Name and City again. Someone who signs in with a password (a SYS_ADMIN, or a member whose email isn't confirmed) follows "I sign in with a password" and comes back to the page.

**Someone with no email**
1. They choose "I don't use email" and give phone number, Name and City. This makes a **request**, not an account. The page tells them to message their class admin for a code.
2. **The class's leaders and TAs hear of it in two ways:** a badge on the class's tab, leading to a "Waiting to join" list; and an email to those with a confirmed email, at most one an hour per class. The email says how many people are waiting and for which class, never who.
3. A class admin checks the name, city and phone number against the person they are talking to, taps **Give code** (§4.3) and sends the code to them, e.g. over WeChat. Or they decline the request.
4. The person enters phone number and code on the sign-in page. That creates the account, adds the class and signs them in.
- If the phone number already has an account, the class admin sees that and **can't issue a code from the request**: otherwise an admin could type someone's number into their own link and sign in as them. The person signs in first (a code from an admin of a class they are in, or a SYS_ADMIN) and opens the link again.
- A request not answered in 14 days is deleted.

## 5. Diary Document Flow

### 5.1 Lifecycle
```
create → edit → 暂存 (draft, any number of times, auto-saved on the device only)   ← visible to the owner only
       → 提交 (first submit)                                                  ← now visible to course leaders
       → 更新 (update; keeps the previous content as a history version, max 3)
→ optional: the author shares it with their class → Class
                                                └ the author or a course leader stops sharing → Private
a reader (leader, TA or, if shared, classmate) → writes comment draft (invisible) → submits comment (visible)
                                                └ a class admin unpublishes it → back to its writer as a draft
```
- After a diary has been submitted, the owner may keep editing and drafting; course leaders continue to see the **last submitted** version until the owner updates it.
- **No backdating.** An entry records a thought of the moment, so its date is the day it was created (the writer's own day, §5.5). An entry started on Monday and submitted on Saturday keeps Monday's date; an entry first written on Saturday is dated Saturday. The help text says so. The one exception (D62): an entry saved without a connection keeps the day it was saved on the device, up to 30 days back, though it is uploaded later.

### 5.2 Editor (used for diary content and for a course leader's comment)
- Title input on top; rich-text body: font family, font size, underline, bold, headings (Title, H1–H3), insert local image.
- Images are processed before insertion so phone photos need no manual preparation: any image over 500 KB or over 1600 px on its long edge is **automatically downscaled** (to fit 1600 px) and lossy-compressed, and the user is told what was done (original and new size). Photo metadata (including location) is removed. Images are embedded inline with the text. The server rejects images and documents over its size limits with a clear message.
- **Practices (added 2026-12-28, D59):** the writer of a Diary entry may choose which practices it touches on, any number, from one list for everyone (Samantabhadra's ten vows and the Bodhi mind). It is optional, but the editor invites it and the first send suggests it when none are chosen. Readers see them on the entry in their own language; a change to them reaches readers when published. Class entries and homework responses have none.
- **Who can read it (revised 2026-11-16, D37):** one choice, 誰可以閱讀: **只有我** (only me), **導師** (my
  leaders; 其他導師 for a leader's own entry) or **導師和同班學員** (leaders and class). A new entry starts
  as 只有我 and may stay so for good: the practice matters most. Choosing 導師 sends the entry (the old 提交)
  after a confirmation; leaders then read and comment. Choosing the class also shares it (§5.3). Going back
  to 只有我 is allowed until someone else has sent a comment; once there is a comment it is a conversation.
  導師 isn't offered to someone who has no leader at the moment.
  Going back unshares; what was sent becomes the author's draft again.
- Bottom buttons:
  - Before the entry is sent: **儲存 | 历史版本**. Saving is all there is, since only the author sees it.
  - Once sent: **先儲存 | 發佈修改 | 历史版本**. 先儲存 keeps changes for later; readers keep seeing the last
    published version. 發佈修改 publishes them and archives the previous published content into history (max
    3 versions).
  - 儲存 starts disabled and becomes active as soon as the text, title or practices change; it deactivates after saving.
    發佈修改 is active while there is anything readers haven't seen. Autosave keeps unsaved writing
    on the device only, about a second after each change; just the buttons send it to the server, to spare mobile data (D60). Saving a Diary
    entry without a connection queues it on the device to upload later; if another device saved the entry meanwhile, the writer chooses which to keep, or both.
    Re-entering an entry does not re-activate the buttons until something changes.
  - 历史版本 lists the stored versions (version number + time + content) and can collapse.
- **No cursor-jump-to-start bug** is acceptable in the comment editor — the initial text must load without moving the caret.
- After submitting, content must survive re-entry exactly as saved.
- All rich text is sanitized on the server against an allowlist of the editor's own tags and attributes, before storing and before display.
- **Voice notes (course leaders' own entries only, added 2026-11-15):** a course leader may record up to 6 voice notes, at most 2 minutes each, on their own entry. A note is part of the entry: it is saved with the draft and goes out with 提交/更新, so it reaches exactly the readers the entry does (other leaders once submitted, the class once shared). Readers see a small player under the body. Students cannot record. No transcript.

### 5.3 Sharing flow (revised 2026-11-16, D37)
```
The author chooses 導師和同班學員 (with a confirm dialog) → 'Class' (sending it first if it wasn't sent)
The author chooses 導師                                   → leaders only; they may share again at any time
The author chooses 只有我 (with a confirm dialog)         → nobody else; refused once someone else has commented
Any COURSE_LEADER stops sharing (with a confirm dialog)   → leaders only; the author may share again only after 發佈修改
```
- Sharing is the author's choice; nobody approves it. A leader can only stop sharing.
- Default 只有我. Only a sent diary can be shared.
- `Class` means content **and** all submitted comments readable by everyone in the author's class. There is
  only one class for now, so that is every diary member (NORMAL_USER and COURSE_LEADER).
- After a leader stops sharing, the author sees why and the class choice stays off until they publish a
  change to the entry. An entry written in Class (always for the class, D43) goes back to its author as a
  draft instead, and returns to the class when they publish a change.
- **Later, with several classes:** authors choose between their own class and everyone. The data already
  holds an `Everyone` level; it is not offered yet.
- The server enforces these rules.

### 5.4 Comments (revised 2026-12-10, D44)
- **Who:** everyone who may read a sent entry: leaders, TAs (where they can read it) and, for an entry shared with the class, classmates. One comment each per entry, which they may edit and resubmit. **The author may comment on their own entry any number of times** (an afterthought, a thank-you, a word to all the readers); each is its own comment, not a reply to anyone's. **No replies to comments**: a comment answers the writer, and without chains there is no public back-and-forth. Previously only leaders commented, which kept administration simple at the expense of dialogue.
- A 暂存 (draft) comment → invisible to everyone but its writer.
- A 提交 (submitted) comment → visible to the owner and to everyone who can read the entry, under the diary content, labelled with its writer's name, with translation buttons.
- **Unpublishing:** a class admin (a leader, or a TA who can read the entry) can unpublish a comment; it returns to its writer as a draft, marked as unpublished, and can be sent again once changed.
- **One set of rules for every comment**, whoever writes it: no photos, up to 1,000 characters, 30 a day (§5.5). Class admins differ from members only outside comments: they write and manage announcements, unpublish comments and stop sharing entries, and leaders read (and so comment on) the entries sent to leaders, which stay in the Diary section.
- Owners are not told which leaders have read their diary.
- If an account is deleted, everything it wrote stays, comments included; its name shows with a greyed icon and the word Former (D47).

### 5.5 Limits
Limits serve three purposes:

1. **Spotting misuse:** they stop a hijacked account (stolen session, malware) flooding the app, and make it visible.
2. **Keeping the leaders' reading load manageable:** every submitted entry is something a leader reads.
3. **Keeping entries lean:** a focused entry is easier to read closely, and photos are chosen with care.

The daily caps are set high enough that an honest user, even one catching up on a week's entries on a Saturday, never reaches them. The per-entry ones are deliberate, and are presented kindly.

| Limit | Value | Notes |
|---|---|---|
| New entries | **One Diary entry and one entry per class, per user per day** (D43) | The Diary entry counts whether private or shared. A class's entry is one written in that class (always for the class) or a Diary entry shared with it; a class that already has the day's entry is greyed out in the who-can-read choice. Homework responses don't count. Once the day's entry exists, + New (Diary) or + Write (Class) reads **Today's entry** and opens it, so the rule explains itself. A Class draft not posted on its day is carried into the next Today's entry in that class, text and all, to continue or erase |
| First submissions (提交) | 10 per user per day | A SYS_ADMIN deleting an entry does not give its submission back |
| Updates (更新) of submitted entries | 50 per user per day | A hidden backstop: stops a hijacked account pushing every real version out of the 3-version history |
| Photos | 2 per entry | Applies to drafts and submissions. Once the first is in, "1/2" shows beside the photo button; at 2/2 the button is disabled, and the count says why. Encourages choosing the best photos |
| Announcements published | 10 per leader per day | Counts the first 發布 only; edits don't count |
| Replies | 30 per user per day | Leaders read every reply |
| Comments | 30 per user per day, 1,000 characters, no photos | The same for everyone, leaders included. Leaders read every comment (D44) |
| Reply length | 140 characters | Plain text: a question or a quick answer. Keeps the leaders' reading load bounded |
| Body length | 5,000 characters per entry | Visible text after sanitising, not HTML. Framed as care for the leader who reads it, e.g. "日記以精簡為佳，方便導師細讀" / "A focused entry is easier for your leader to read closely" (final wording reviewed by a native speaker). A counter appears from 80% |
| Voice notes | 6 per entry, 2 minutes each | Course leaders' own entries only. A boundary against misuse, not a limit on leaders' teaching. Recording stops itself at 2:00. Re-recording counts toward a hidden cap of 40 uploads per day (warning at 20) |

- "Day" is the user's own day: their device's local date, starting at **04:00** local time, so late-night writing belongs to the evening before (D45, users are worldwide; was the Beijing date). This decides which entry is today's and when limits reset; lists and calendars show a post under its local date, from midnight. Daily limits reset at 4 am.
- **Nothing is ever lost at a limit.** A draft over 5,000 characters still saves; only 提交/更新 is blocked until it is shortened. When a daily limit is reached, the message says which limit and when it resets, and the text in the editor stays.
- **No storage limit.** Storage is bounded by the daily limits and photo sizes. Each user sees their own usage (§4.4), and SYS_ADMINs see everyone's (§6.5).
- The server enforces every limit; the client mirrors them so the user is warned before writing.
- Announcements (§6.7) have the entry limits: 2 photos, and 5,000 characters when published (a draft may be longer). Comments are smaller (§5.4); a comment draft may also be longer than its limit.
- Every refusal is recorded as an activity event. Only reaching a **daily** cap flags the account for SYS_ADMINs (§6.5): honest writers meet the per-entry limits all the time.

**Warning levels.** Separately from the caps, and well below them, warning levels flag an unusually busy day for a SYS_ADMIN without refusing anything. Each flags the account once a day, when it is first reached.

| Activity | Warn at | Cap |
|---|---|---|
| First submissions (提交) | 5 per user per day | 10 |
| Updates (更新) | 25 per user per day | 50 |
| Comments submitted or resubmitted (drafts don't count) | 15 per user per day | 30 |
| Announcements published | 5 per leader per day | 10 |
| Replies | 15 per user per day | 30 |
| 報數 reports for one count date (§7.2) | 5 per user | 20 |
| Failed sign-ins for one username | 10 within an hour | sign-in blocked after 5 in 15 minutes |
| New devices for one account | 3 within 24 hours | none |

Both sets of values are constants, each in its own file so they're easy to find and change: the caps in `shared/src/limits.ts`, the warning levels in `shared/src/warning-levels.ts`.

### 5.6 Deleting entries
- Users cannot delete their own entries (kept simple until asked for). Only a SYS_ADMIN deletes entries (§6.5), and deletion is immediate.

### 5.7 Downloading (added 2026-12-30, D63)

- Everyone can download their own writing as one Word file: Diary entries or everything they wrote, for one month or all.
- A class's leaders and TAs can download what the Community filters match in their class, never more than they can already read.
- Students can't download other people's entries. The file has each entry's submitted comments and each announcement's replies. Voice notes aren't in it.

## 6. Pages & Behaviors

### 6.1 Document lists (shared component, two modes)
- **By user:** that user's documents, newest date first, one month per page with prev/next month and prev/next year buttons. Rows: title, date, comment-present mark (✅/❌), expand toggle (+/−), access badge in own mode (🔓 Shared green / 🔒 Private gray).
- **By date** (COURSE_LEADER): all users' submitted documents for a date, `n` per page (default 20, `n` editable 1–100), numeric page navigation.
- **Expanded row format:** a meta line of **values only, separated by tabs — no key names**: title, date, [username], name (when present), [accessibility], comment mark. Below it the content (sanitized), then translation buttons, then — if submitted comments exist — the label `Comment:` above each comment (leader's name, then text) with its own translation buttons.
- **Click semantics:** in **My Diary**, clicking the title opens the editor; in **Open Diary**, clicking the title only expands/collapses — never opens an editor.

### 6.2 NORMAL_USER home
- Top-left 攥写日记 button → editor. Top-right avatar + name → account page.
- My Diary / Open Diary toggle; document list below; 30-second polling that raises a toast (5 s) — `有新文档！` for a new own document, `有新批注！` when a submitted comment appears on an own diary — and refreshes the list. **Polling must never run while the user is in the editor**, and pauses while the app is in the background.

### 6.3 COURSE_LEADER home
- **Calendar** (Chinese weekday headers, month navigation, today & selected highlighted). Immediately after login, **today's submitted documents are shown directly below the calendar** without clicking a date; clicking a date shows that date's list; clicking a user shows that user's list; clicking a document opens the comment editor.
- Document rows expand with all info including the name.

### 6.4 Comment editor
- Shows the document's title, last submitted content, date, and the other submitted comments; the editor edits the reader's own comment; 暂存/提交 per §5.4.
- A shared document has a 取消開放 (stop sharing) button with a confirm dialog.

### 6.5 SYS_ADMIN home (sequential sections)
1. **User management** — list users, filtered by role; fuzzy search by name, email or username with `?` / `*`; add a user (Name, email or phone, and role required, §4.2; City if known); edit everything except username, including role and the SYS_ADMIN switch; see who has no confirmed way to sign in; issue a sign-in code (§4.3); delete a user (confirm) — the account is closed and marked deleted, and **everything it wrote stays**, marked Former (D47); batch delete of normal users does the same. At least two SYS_ADMINs must remain (§2). Lists, logs and alerts on screen show the Name, with the username beside it.
2. **Document management** — search by username and/or date, delete documents; only metadata is shown (title, date, owner, state) — never content or comments. The same for announcements: a list of title, author, state, publish time and reply count, with delete (for a departed leader's or a mistaken post); never bodies, recordings or replies.
3. **报数 admin list** — shows **all** users; per-row toggle of the user's auto-submit flag; per-row button to delete a user's count entries, all of them or those in a count-date range (confirm); status of the last auto-submit run, and a button to run it now.
4. **Locked accounts** — the `RESET_PENDING` list, with unlock. Recovering another SYS_ADMIN: a new password, or an authenticator reset (§4.3).
5. **Attention and activity** — for spotting a hijacked account. Everything here is **metadata only**; no diary content, comments or profile fields.
   - **Activity log:** per user and time — entry created / submitted / updated, count entry, limit reached, login, failed login, new device, password changed, class role or SYS_ADMIN switch changed (which, by whom), sign-in code issued (by whom) and used, email or phone changed. Kept 90 days. Never shown to the user it describes.
   - **Activity summary:** per-user totals for today and the last 7 days (entries, submissions, updates, count entries, storage used), sortable, so spikes stand out.
   - **Attention list** (badge with a count): accounts flagged by simple rules — reached a daily cap, reached a warning level (§5.5), a burst of failed logins, several new devices in a day. A SYS_ADMIN marks an item as handled.
   - **Response actions:** sign the user out of all devices; lock the account (marks it `RESET_PENDING`, so nothing signs it in until a SYS_ADMIN unlocks it, §4.3); delete count entries by date range.
   - **Alerts:** the Attention list in the app is always on and is the full record. When email is configured, each new flag is also emailed to every SYS_ADMIN's account email (at most one email per flagged user per hour, plus a daily summary), so the alert reaches their phone. Emails contain usernames and event types only. The screen shows whether email alerts are on.

### 6.6 SYS_ADMIN user-profile editor
- Role and the SYS_ADMIN switch, one preferred contact (email or phone, each unique; D49), name (required), issue a sign-in code; for another SYS_ADMIN, a new password (shown once after save); photo upload/delete; delete-user button.

### 6.7 社群 (Community): announcements and shared diaries (added 2026-11-13; several classes 2026-12-27, D53)
One page, 社群 / Community, has a tab for each class a member is in and one for Everyone. Everyone has announcements and shared entries but no homework. Each tab holds that class's shared life: the class admins' announcements (公告; leaders and TAs, D41) and the diaries members have shared (開放日記, §5.3).

- **The feed:** one month at a time, newest first, announcements (by publish time) and shared diaries (by when they were first submitted) mixed, each read in full as it comes into view. A filter chooses 全部 (all) / 公告 (announcements) / 開放日記 (shared diaries), beside the existing day and author filters. The calendar marks announcement days and shared-diary days with dots of different colours, under every type; picking a day narrows both. **Pinned** announcements sit above the feed whatever the month or day.
- **Announcement card:** a 公告 label (so it never reads as a diary), title, leader's name (greyed, with Former, for a deleted account), publish time (and 已編輯 with the time once edited), the body, a play button if it was recorded, translate, the reply count, then the replies.
- **Writing (COURSE_LEADER):** the diary editor (same formatting and limits), with 暫存 (a draft only its author sees) and 發布 (publish to the class). Publishing needs a title. The author may edit a published announcement (it shows 已編輯) and pin or unpin it; it can't go back to a draft. Any leader may delete any announcement (confirm).
- **Recording (COURSE_LEADER, D33):** the leader may record the announcement (in English or Chinese, up to 10 minutes) instead of typing it. The recording is kept and the class can play it. When a speech-to-text service is configured, the transcript is inserted into the draft for the leader to correct; nothing is published automatically.
- **Replies:** plain text, up to 140 characters, in time order under the announcement, each with its author's name. Everyone who can read the announcement sees every reply. Authors edit or delete their own; any leader may delete any reply.
- **Unread:** the 班級 tab shows a badge with the number of announcements the user hasn't opened, or that have replies from others since they last opened them; those replies are marked 新. It refreshes about once a minute while the app is open. Shared diaries have no unread state.
- **Seen count (leaders only):** each announcement shows how many of the class have opened it ("已讀 14/20"), never who.
- Translation (§8) works on announcements and replies like on diaries and comments.

## 7. 报数 (Counting) Flow

> **Global audience (D45, 2026-12-10):** count dates and "today" are the user's own day (their device's local date, from 04:00), and the auto-submit runs at each user's own 02:00. The page is switched off for now; this is built when it returns.

### 7.1 Count page layout
```
标题: <what is recited, §7.5>
<progress card>  TOTAL COMPLETED總完成: <total>  (largest figure on the page)
                 <blue progress bar>
                 GOAL COUNT目標數: <goal>   |   xx.xx% completed (both in large type; neither when there is no goal, §7.5)
REPORTED_TODAY今日報告: <today> (entries紀錄: <n>)
今日报数 | <count date, default today> | <number box> | <manual submit> | <auto submit checkbox>
<latest-20 entries table>
```
- The total is the most prominent figure, with the goal and percentage in large type below the bar; there is no separate goal tile.
- 报数 is app-wide: one shared total for all users, for the current round (§7.5).
- **A report is the user's number for its count date, not an addition.** Reporting again for the same date replaces the earlier number (e.g. to correct a typo); every figure uses each user's latest report per count date. All reports are kept, for SYS_ADMINs to see the traffic.
- Total = the sum of every user's number for every count date in the current round. "Reported today" = the sum of today's numbers, and how many people have reported for today.
- Progress = the current round's total ÷ the goal × 100% (§7.5). "Today" is the viewer's own day. Table columns: Username (name if known), Today's Count, Total, First Count Date, Latest Submit Time. Adjacent rows alternate light / sky-blue; auto-submit users shown in blue; table auto-refreshes (≈ every minute / on submit).

### 7.2 Input rules
- Daily count: digits only, invalid characters trimmed with a notice, value clamped to **1–5000** with a notice (a safeguard against misuse, not a practice rule; raised from 1080 on 2026-11-16 so a name recited thousands of times a day fits). The server enforces the same rules.
- Manual submit → the user's number for that date (replacing any earlier one) + refresh all figures and the table; the value also becomes the user's saved default for auto-submit.
- **Count date:** defaults to today; the user may pick any of the previous 4 days (of the user's own day) to report a missed day. Never a future date.
- **Limit:** at most **20 manual reports per user per count date** (the auto-submitted entry does not count toward it). Since a report replaces the day's number, repeats can't inflate the total; the cap only limits traffic. It is per count date, not per submit day, so backdating cannot multiply it. Reaching it flags the account (§6.5); so does the 5th report for one date (a warning level, §5.5), without refusing anything.
- "Today's Count" and "First Count Date" use the count date; "Latest Submit Time" uses the submit time.
- Auto-submit checkbox persists immediately (reverts on failure). The typed value is saved continuously (debounced) so the nightly job always uses the latest number.

### 7.3 Auto-submit job
- **Every day at 02:00, each user's own time,** the server automatically submits one entry for every user whose auto-submit is on, whose saved count is positive, and who hasn't reported for today yet, using the current time as submit time and today as count date. It never replaces a number the user entered; a manual report later that day replaces the automatic one.
- An in-process scheduler fires at that time; a protected internal endpoint (Bearer secret, mounted outside normal authentication, not reachable from the public internet) can trigger the same job for an external cron. A SYS_ADMIN can also trigger it manually. Each run is recorded, and a missed or failed run is visible to SYS_ADMINs.

### 7.4 Diary ↔ count navigation
- Diary pages have a 报数 button → count page; the count page has a "Go Diary" button → role home, and the user chip → profile.
- The count page header shows the **logo** (green variant, 400×80) with `countTitle` beneath it (`\n` renders as line breaks).

### 7.5 What is recited, the goal, and starting again (D40, 2026-11-16)
- A COURSE_LEADER or SYS_ADMIN picks **what is recited** from a dropdown (the leader tells the class the rest), sets the **goal** (a number, or none), and chooses whether counting **starts again from 0**. The page heading shows the name in the reader's language; with no goal the page shows the total without a goal or progress bar.
- The list is kept in the code and changed by a developer, so every name is translated and reviewed like the rest of the interface; leaders can't type their own. It starts with: Great Compassion Mantra (大悲咒), Amitabha Buddha's name (南無阿彌陀佛), Guanyin Bodhisattva's name (南無觀世音菩薩), Medicine Buddha Mantra (藥師咒), Heart Sutra (心經). An option once used stays known, so old rounds keep their name; it can be withdrawn from the dropdown.
- A change applies from today's count date (the day of whoever makes it). A count date has one recitation: reports for today, including any made earlier today, belong to the new setting. Reports for an earlier date keep that date's recitation and round.
- **Starting again** begins a new round: the page's total, today's figure and the latest-20 table count only count dates from the round's first day. Nothing is deleted; earlier rounds stay in the database, and a report for a date before the restart counts in the earlier round.
- Changing only the goal, or changing the name without starting again, keeps the round's total.
- Changes made on the day they were set can be corrected in place (a typo, the wrong goal, starting again by mistake). On a later day, a change is a new setting from that day, so earlier dates keep what was set for them.
- When the recitation changes, everyone's auto-submit is switched off (their saved number was for the old recitation), and each affected user sees a notice on the page until they turn it on again.

## 8. Translation Feature

- Below diary content, comments, announcements and replies: one small button at the right, low-key so it doesn't compete with the text (changed 2026-10-15; it was in the submit-button style). It translates the text, whatever language it is in, into the language the reader is using: **翻譯成中文** (繁體中文), **Translate into English**, **Dịch sang tiếng Việt** (expert level). Changed 2026-11-13 with Vietnamese; before, two buttons translated English → 繁體中文 and back.
- The result is displayed as **plain text below the button — never inside a text box**; a new click replaces it; the button disables while translating.
- Powered by an OpenAI-compatible chat API (base URL, key, model kept in server-side config/env — **never hardcoded or committed**). Optional: without it, the buttons say translation is unavailable. Capped at 60 translations per user per hour, for cost. Server translates, times out gracefully (504 on timeout), requires login, and only translates text the requesting user is allowed to read. The privacy notice states that translated text is sent to an external provider.

## 9. Installing on Phones

### 9.1 Installable web app (primary)
- The web app has a **web app manifest** (name 修行日記, icons, standalone display, theme colour) and a service worker, so users can add it to their home screen and open it like an app.
- The service worker caches **only the app's own files** (pages, scripts, styles, fonts, icons) — never diary content or any API response.
- Without a connection the app still opens on a remembered device, to read one's own entries as last opened and to write (D61). For this the device keeps, unencrypted and apart from the service worker, who is signed in and their own entries: never anyone else's entries or comments. Signing out, an ended session or 30 days without a connection deletes it, and a switch on the account page turns it off.
- When a new version is deployed, the installed app shows a toast offering to reload into it; no manual update step is needed.
- Where the browser offers an install prompt, an "install" button appears; otherwise (e.g. iPhone Safari, many Android phone-maker browsers) a short how-to explains "add to home screen". Inside WeChat's built-in browser, the page explains how to open it in a real browser.
- The installed app stays logged in via "remember this device" (§4.1).
- Image insertion must work from the phone's photo library and camera.

### 9.2 Android wrapper (fallback, only if needed)
Build this only if testing on the users' actual phones shows the installable web app is impractical.
- A thin WebView wrapper that loads the **hosted** site over HTTPS (not bundled files), so it updates with the site.
- Accepts cookies (sessions persist), keeps state on rotation, handles the back key as web-back, and provides a **file chooser** so the editor's image insertion works. Never stores the user's password.
- Settings screen: server URL, Test Connection (health endpoint), app version text, and an **更新 Update** button in the submit-button style:
  - Checks the server's app-version endpoint (JSON `{"version":"yyyyMMddHHmmss"}`).
  - Up to date → toast `已经是最新版。`
  - Newer → toast `正在下载更新`, download the APK over HTTPS, verify its checksum and signer, then **install it** (package-installer intent via FileProvider; on Android 8+ route the user to "install unknown apps" permission if missing).
- An update dialog also auto-appears on launch (with an 忽略/ignore option remembered per version).
- Version numbers are build timestamps — always increasing, compared numerically with full precision.

## 10. UX Conventions (accumulated user requirements)

1. Single right-top **language switch** on every page, showing every offered language with the one in use highlighted (changed 2026-10-15: it used to show only the *other* language's name); default 繁體中文.
2. Button 更新 matches the **submit** button style; the translate button is small and set to the right (changed 2026-10-15).
3. All rows/tables show values plainly; no key-name labels except the `Comment:` label.
4. Editing always resumes saved content; drafts auto-save; nothing is lost on navigation.
5. Invalid numeric input is trimmed and reported to the user, never silently accepted.
6. Notifications are toasts; polling and notifications must not disturb editing.
7. The UI is in every language throughout; new strings go through the translation tables.
8. Secrets (API keys) live in configuration, never in client code or the repository.
9. Every page works on a 360 px-wide phone screen; phones are the primary device for users, while leaders and SYS_ADMINs mostly use a computer.
10. Light and dark themes; neutral, warm default palette. Navigation stays simple: few top-level destinations, large touch targets, clear labels with icons.

## 11. Acceptance Checklist

- [ ] Login: captcha (+/− only) verified; failure refreshes image; RESET_PENDING user blocked; a member signs in with an email code, an issued code or a device code, each used once and refused when expired; none of them works for a SYS_ADMIN, who needs a password of 14+ characters and an authenticator code; a class admin can issue a code only for a student with no email, and the student sees who issued it; mode radio (default 报数) routes correctly per role; "remember this device" keeps the user logged in and can be revoked.
- [ ] Diary: create → draft (manual + 5-min auto) → submit → button reads 更新 → update (max 3 history versions) → cannot update until changed; content never lost; large phone photos are downscaled automatically with a notice.
- [ ] Limits: entry date is set by the server and cannot be changed; one Diary entry and one entry per class per day (+ New / + Write read Today's entry once used; an unposted Class draft carries into the next day's), 10 first submissions and 50 updates per day; 2 photos and 5,000 characters per entry (drafts over the limit still save); every limit enforced by the server, with a clear message and no lost text.
- [ ] Deleting: users have no delete action; only a SYS_ADMIN deletes entries. Storage used is shown on the account page.
- [ ] Leaders: a never-submitted diary is invisible to course leaders; after submitting, leaders see the submitted version, not later drafts.
- [ ] Sharing: the author shares after a confirm dialog; shared diary + submitted comments readable by another user; uncheck returns to Private; a leader can stop sharing, after which the author can share again only after an update; nobody but the author can share.
- [ ] Comments: everyone who can read a sent diary comments once (the author any number), with no replies; one set of limits for all (no photos, 1,000 characters, 30 a day); a draft is invisible to everyone but its writer; submitted comments are visible with the writer's name; a class admin unpublishes one back to its writer; no caret jump; translations render as plain text.
- [ ] SYS_ADMIN: can search/add/edit/delete users and change roles and the SYS_ADMIN switch, issue sign-in codes, query/delete documents — but the management screens' endpoints return no plaintext content or comments, and the switch adds nothing to what the class role reads; fewer than two SYS_ADMINs can never be left by a deletion or a switch-off. Deleting a user closes the account and keeps everything it wrote, marked Former.
- [ ] 班級: a class admin (leader or TA) drafts (invisible to others), publishes, edits (shows 已編輯), pins and deletes announcements; members read them, reply, edit and delete their own replies; leaders delete any reply; the unread badge counts unopened announcements and new replies; leaders see a seen count, not names; a SYS_ADMIN sees announcement metadata only and can delete one.
- [ ] COURSE_LEADER: sees today's submitted documents immediately after login; calendar/user navigation reaches the comment editor; can stop sharing an entry.
- [ ] Password changes, recoveries and sign-in codes all keep the user's old documents readable by the user.
- [ ] 报数: clamped 1–5000 input (client and server); count date today or up to 4 days back; a leader or SYS_ADMIN sets what is recited and the goal (or none), and can start counting again from 0 without losing any data; a later report replaces that date's number; at most 20 manual reports per count date; manual submit updates everything; auto-submit toggle persists; admin list shows all users with toggle + delete-entries (all or by date range) + last-run status; auto job runs at 02:00 Beijing.
- [ ] Attention: reaching a limit, failed-login bursts and new-device bursts flag the account in the SYS_ADMIN Attention list; with email configured, SYS_ADMINs also get a throttled email; activity views and emails contain no content; sign-out-all and lock work.
- [ ] Installable: the app can be added to the home screen on Android and iPhone, opens standalone, stays logged in, picks up new versions, and never caches diary content.
- [ ] Seed data (test environments only): 2 TAs who are SYS_ADMINs, 2 COURSE_LEADERs, several NORMAL_USERs with encrypted sample diaries (including three shared, one a leader stopped sharing, one never-submitted draft, one submitted diary with a later unsubmitted draft, and comments in draft and submitted state from different leaders), plus announcements from both leaders (one pinned, one draft) with replies.
