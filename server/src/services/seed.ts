/**
 * Development and test data (spec §11). Never runs in production; passwords and authenticator secrets are
 * throwaway. Everything goes through the real services (entries, sharing, comments, voice notes, admin
 * changes), so it is encrypted and checked exactly like real data. The hand-written states below are dated
 * over the past few weeks; seed-history.ts adds about 21 months of a class before the current month (terms,
 * homework every fortnight with responses and questions, notices, entries), so years and months, To do and
 * long threads look as they will in use.
 *
 * Usernames say what each account is for: `<role>.<situation>`. Together they cover every state a screen can
 * show: each entry state, sharing and a leader's unshare, history, photos, the length counter, comments in
 * draft, new, seen and from a deleted leader or a TA, voice notes submitted and pending, a demoted leader, a
 * locked account, empty diaries, last month's entries, writing in all three languages (for translation), and
 * announcements and homework in every state (edited, a former leader's, overdue, no due date, hidden, answered
 * by a TA, re-sent after review). The e2e projects sign in
 * as some of these (web/playwright.config.ts); docs/DEVELOPING.md lists them all.
 */
import { readFile } from 'node:fs/promises';
import { and, eq, ne, sql } from 'drizzle-orm';
import {
  dayOf,
  EVERYONE_CLASS_ID,
  FALLBACK_TIME_ZONE,
  type Access,
  type Practice,
  type ClassRole,
  type Profile,
  type HighestRole,
  type Role,
} from '@diary/shared';
import type { AppContext } from '../context.js';
import {
  activityEvents,
  alerts,
  announcements,
  classes,
  comments,
  countRecitations,
  documents,
  throttleHits,
  users,
} from '../db/schema.js';
import { generateTotpSecret } from '../domain/auth/totp.js';
import type { AlertRule } from '../domain/limits/attention.js';
import { raiseAlert } from './activity.js';
import { AdminToolError, enableTotp } from './admin-tools.js';
import { adminDeleteUser, adminUpdateUser } from './admin-users.js';
import { addAudio, removeAudio } from './diary/audio.js';
import { createAnnouncement, saveAnnouncement } from './diary/announcements/announcements.js';
import { createReply } from './diary/announcements/replies.js';
import { addOwnComment, saveMyComment, unpublishComment } from './diary/comments.js';
import { createDocument, saveDraft, submitDocument } from './diary/documents.js';
import { readEntry } from './diary/entries.js';
import { changeAccess } from './sharing.js';
import { submitCount, updateCountSettings } from './count.js';
import { unpinHomework } from './homework.js';
import { seedHistory } from './seed-history.js';
import type { Actor } from '../domain/authz/policy.js';
import { actorFor, addMember, archiveClass, createClass } from './classes.js';
import { createUser, type UserRow } from './users.js';

export const SEED_PASSWORD = 'password123';

interface SeedUser {
  readonly username: string;
  readonly role: HighestRole;
  /** The SYS_ADMIN switch, on top of the role (D50). */
  readonly sysAdmin?: boolean;
  readonly profile: Profile;
  /** What this account shows, printed by the seed command. */
  readonly note: string;
  readonly resetPending?: boolean;
  /** Asked to confirm their email on signing in (D51); everyone else already has. */
  readonly emailUnconfirmed?: boolean;
  /** Made a NORMAL_USER after the seed has written their entries as a leader (D35: notes stay). */
  readonly demotedAfterSeed?: boolean;
  /** Deleted after the seed has written their comments (D18: submitted ones stay, as a former leader). */
  readonly deletedAfterSeed?: boolean;
}

const person = (name: string, more: Partial<Profile> = {}): Profile => ({
  name,
  city: '',
  phone: '',
  contact: 'email',
  photo: null,
  ...more,
});

export const seedEmail = (username: string): string => `${username}@example.com`;

export const SEED_USERS: readonly SeedUser[] = [
  {
    username: 'admin.main',
    role: 'TA',
    sysAdmin: true,
    profile: person('Sam Taylor', { city: 'Brisbane' }),
    note: 'a TA with the SYS_ADMIN switch (D50); signs in through the form in e2e (auth.spec)',
  },
  {
    username: 'admin.backup',
    role: 'TA',
    sysAdmin: true,
    profile: person('陳志強', { city: '台北' }),
    note: "the e2e tests' shared admin session; sees the other admin's alerts",
  },
  {
    username: 'leader.voice',
    role: 'COURSE_LEADER',
    profile: person('Grace Lin', { city: 'Melbourne' }),
    note: 'own entries with voice notes (shared, pending add/remove, draft); comments',
  },
  {
    username: 'leader.reviewer',
    role: 'COURSE_LEADER',
    profile: person('黃志遠', { city: '香港' }),
    note: 'no diary of their own; comments and unshares',
  },
  {
    username: 'leader.departed',
    role: 'COURSE_LEADER',
    profile: person('Daniel Chow', { city: 'Perth' }),
    note: 'deleted after commenting: their comment shows as from a former leader',
    deletedAfterSeed: true,
  },
  {
    username: 'ta.helper',
    role: 'TA',
    profile: person('周靜宜', { city: '廣州' }),
    note: 'a TA (D41): reviews shared entries only; own diary (one to leaders, one shared); comments; homework',
  },
  {
    username: 'leader.english',
    role: 'COURSE_LEADER',
    profile: person('Alex Brown', { city: 'Sydney' }),
    note: 'a shared entry, comments, homework with no due date and not pinned',
  },
  {
    username: 'student.full',
    role: 'NORMAL_USER',
    profile: person('Michael Chen', { city: '香港', phone: '+852 5555 0101', contact: 'phone' }),
    note: 'every entry state: draft, shared, unshared, history, photos, long, comments',
  },
  {
    username: 'student.shared',
    role: 'NORMAL_USER',
    profile: person('張淑芬', { city: 'Sydney' }),
    note: 'shares entries with the class',
  },
  {
    username: 'student.commented',
    role: 'NORMAL_USER',
    profile: person('David Wong', { city: 'Sydney' }),
    note: 'a private entry with a submitted and a draft comment',
  },
  {
    username: 'student.daily',
    role: 'NORMAL_USER',
    profile: person('吳美玲', { city: '高雄' }),
    note: 'reports 1080 every day; one shared entry',
  },
  {
    username: 'student.new',
    role: 'NORMAL_USER',
    profile: person('Lily Lin', { city: 'Melbourne' }),
    note: 'no entries yet (empty diary); one count',
  },
  {
    username: 'student.exleader',
    role: 'NORMAL_USER',
    profile: person('李建國'),
    note: 'a former leader: a shared entry keeps its voice note; asked for their city on signing in',
    demotedAfterSeed: true,
  },
  {
    username: 'student.vietnamese',
    role: 'NORMAL_USER',
    profile: person('Nguyễn Thị Lan', { city: 'Hà Nội' }),
    emailUnconfirmed: true,
    note: 'writes in Vietnamese: shared, sent to leaders (English comment), draft; homework sent, not reviewed; asked to confirm their email',
  },
  {
    username: 'student.locked',
    role: 'NORMAL_USER',
    profile: person('陳美華', { city: '香港' }),
    note: "locked: can't sign in",
    resetPending: true,
  },
];

const p = (...lines: string[]) => lines.map((l) => `<p>${l}</p>`).join('');

/** A small real PNG, so photo entries show something and count toward the 2-photo limit. */
const PHOTO =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR42mM4siCPJMQwqmFUw/DVAAAS5tIQr5CYVAAAAABJRU5ErkJggg==';

/** Paragraphs of exactly `chars` visible characters (spec §5.5 counts no whitespace). */
function longText(chars: number): string {
  const sentence =
    'Many thoughts came up while sitting today; each time I noticed, I gently returned to the name of the Buddha. ';
  const kept: string[] = [];
  let visible = 0;
  for (let i = 0; visible < chars; i++) {
    const ch = sentence[i % sentence.length] ?? ' ';
    kept.push(ch);
    if (ch.trim() !== '') visible += 1;
  }
  const all = kept.join('').trim();
  const paragraphs: string[] = [];
  for (let i = 0; i < all.length; i += 600) paragraphs.push(all.slice(i, i + 600));
  return p(...paragraphs);
}

interface SeedEntry {
  readonly owner: string;
  /** Each owner has one Diary entry and one Class entry a day at most (D43). */
  readonly daysAgo: number;
  /** Written in Class (D43): posted to the class by its first submission. Default: the Diary. */
  readonly origin?: 'class';
  readonly title: string;
  /** Bodies submitted in order: the last is what leaders see, earlier ones become history versions. */
  readonly submissions: readonly string[];
  /** A pending draft after the submissions (or the only content, for an entry never submitted). */
  readonly draft?: string;
  /** What it touches on (D59); Diary entries only. */
  readonly practices?: readonly Practice[];
  readonly access?: Access;
  /** Shared by its author, then unshared by a leader, so the author's notice shows. */
  readonly unsharedByLeader?: boolean;
  readonly comments?: readonly SeedComment[];
  /** The owner has already opened the submitted comments (no 有新批注). */
  readonly commentsSeen?: boolean;
  /** The author's own comments (D44), submitted after the others. */
  readonly ownComments?: readonly string[];
  /** Voice notes (D35; the owner must be a leader when the seed writes them). */
  readonly audio?: {
    /** How many are recorded before the submissions, so they are part of the submitted entry. */
    readonly submitted?: number;
    /** How many of those the owner then removes, waiting for 更新 (readers still hear them). */
    readonly removeAfter?: number;
    /** How many are recorded after the submissions, waiting for 提交/更新. */
    readonly pending?: number;
  };
}

interface SeedComment {
  /** Who writes it: a class admin, or a classmate on a shared entry (D44). */
  readonly leader: string;
  readonly state: 'draft' | 'submitted';
  readonly body: string;
  /** Submitted, then unpublished by `leader.reviewer` (D44): back with its writer as a draft. */
  readonly unpublished?: boolean;
}

export const SEED_ENTRIES: readonly SeedEntry[] = [
  // student.full: one of everything an owner can see.
  {
    owner: 'student.full',
    daysAgo: 0,
    title: 'Sitting at dawn',
    submissions: [],
    draft: p(
      'Up at half past five and sat for forty minutes in the shrine room.',
      'Tomorrow I want to try bowing first, then sitting.',
    ),
  },
  {
    owner: 'student.full',
    daysAgo: 1,
    title: 'An hour of recitation',
    // "tally counter" is in this body only (never a title): the seed test checks it is stored encrypted.
    submissions: [p('Recited for an hour at home this evening; my tally counter showed 1,080.')],
    access: 'course',
    comments: [
      {
        leader: 'leader.voice',
        state: 'submitted',
        body: p('A full hour is good. Beyond the number, notice whether the mind stays clear.'),
      },
      {
        leader: 'leader.reviewer',
        state: 'submitted',
        body: p('隨喜。可以試試聽著自己的念佛聲。'),
      },
    ],
  },
  {
    owner: 'student.full',
    daysAgo: 3,
    title: 'Flowers for the shrine',
    submissions: [
      p(
        'Changed the flowers on the shrine today.',
        `<img src="${PHOTO}">`,
        'My mother says the yellow ones look better.',
        `<img src="${PHOTO}">`,
      ),
    ],
  },
  {
    owner: 'student.full',
    daysAgo: 5,
    title: 'Talking with my family',
    submissions: [p('Talked with my father about practice. For the first time, he didn’t object.')],
    unsharedByLeader: true,
  },
  {
    owner: 'student.full',
    daysAgo: 7,
    title: 'A long reflection (length notice)',
    submissions: [longText(4_300)],
  },
  {
    owner: 'student.full',
    daysAgo: 8,
    title: 'A draft that’s too long (can’t be sent)',
    submissions: [],
    draft: longText(5_200),
  },
  {
    owner: 'student.full',
    daysAgo: 9,
    title: 'Morning chanting',
    practices: ['worship_buddhas', 'repent_obstacles'],
    submissions: [
      p('Kept nodding off during morning chanting.'),
      p('Kept nodding off during morning chanting; walking around the hall woke me up.'),
      p(
        'Kept nodding off during morning chanting; walking around the hall woke me up. <b>Bed earlier tonight.</b>',
      ),
      p(
        'Kept nodding off during morning chanting; walking around the hall woke me up. <b>Bed earlier tonight.</b>',
        '(fourth version)',
      ),
      p(
        'Kept nodding off during morning chanting; walking around the hall woke me up. <b>Bed earlier tonight.</b>',
        '(fifth version: the first is no longer in the history)',
      ),
    ],
    comments: [
      {
        leader: 'leader.voice',
        state: 'submitted',
        body: p(
          'Walking is a good remedy. Early to bed, early to rise, and practice steadies itself.',
        ),
      },
    ],
    commentsSeen: true,
  },
  {
    owner: 'student.full',
    daysAgo: 12,
    title: 'My first group practice',
    submissions: [p('First group practice. So many people; I was a little nervous.')],
    draft: p(
      'First group practice. So many people; I was a little nervous. Afterwards a dharma brother took me for tea.',
    ),
    comments: [{ leader: 'leader.reviewer', state: 'draft', body: p('歡迎你來共修，') }],
  },
  {
    owner: 'student.full',
    daysAgo: 13,
    title: 'Releasing life',
    // More than an entry shows at once, so the rest fold away.
    practices: [
      'make_offerings',
      'rejoice_in_merit',
      'conform_with_beings',
      'transfer_merit',
      'bodhi_mind',
    ],
    submissions: [
      p(
        'Went to the shore with the others to release fish. Watching them swim off, my mind was very still.',
      ),
    ],
    comments: [
      {
        leader: 'leader.departed',
        state: 'submitted',
        body: p('Release with compassion, not just as a ritual.'),
      },
    ],
    commentsSeen: true,
  },
  {
    owner: 'student.full',
    daysAgo: 35,
    title: 'Back after a busy month',
    submissions: [
      p('Work swallowed the whole month and I hardly wrote. Starting again with today’s practice.'),
    ],
    comments: [
      {
        leader: 'leader.voice',
        state: 'submitted',
        body: p('Good to see you writing again. A little each day is enough.'),
      },
    ],
    commentsSeen: true,
  },

  // Other students.
  {
    owner: 'student.shared',
    daysAgo: 38,
    title: '上個月的共修',
    submissions: [p('上個月第一次在線上共修，網路斷了兩次，還是念完了。')],
    access: 'course',
  },
  {
    owner: 'student.shared',
    daysAgo: 0,
    title: '照顧母親的一天',
    practices: ['conform_with_beings', 'bodhi_mind'],
    submissions: [p('母親住院第三天。整天在病房，只能在走廊默念佛號。')],
    access: 'course',
    // Everyone comments (D44): a classmate, one a leader unpublished, and the author's own thanks.
    comments: [
      {
        leader: 'student.daily',
        state: 'submitted',
        body: p('I will recite for your mother tonight. Take care of yourself too.'),
      },
      {
        leader: 'student.commented',
        state: 'submitted',
        body: p('Hospitals are where practice matters most, you should stay longer.'),
        unpublished: true,
      },
    ],
    ownComments: [p('Thank you all. She is a little better this evening.')],
  },
  {
    owner: 'student.shared',
    daysAgo: 4,
    title: 'Reciting on the ward',
    submissions: [
      p('The grandmother in the next bed heard me reciting and joined in for a few lines.'),
    ],
    access: 'course',
    comments: [
      {
        leader: 'leader.voice',
        state: 'submitted',
        body: p('Keeping up practice even on the ward is rare. Well done.'),
      },
    ],
  },
  {
    owner: 'student.commented',
    daysAgo: 0,
    title: 'Notes on the Heart Sutra',
    submissions: [
      p('Read the Heart Sutra today, and “no hindrance in the mind” meant something new.'),
    ],
    comments: [
      {
        leader: 'leader.voice',
        state: 'draft',
        body: p('Could you say more about what you understood'),
      },
      { leader: 'leader.reviewer', state: 'submitted', body: p('讀經後能有體會，很難得。') },
    ],
  },
  {
    owner: 'student.daily',
    daysAgo: 1,
    title: '共修後的反省',
    submissions: [p('共修時一直在意旁邊的人念得太大聲。回家後想想，其實是自己的心不夠靜。')],
    access: 'course',
    // A TA in Chinese and a leader in English comment on one shared entry.
    comments: [
      { leader: 'ta.helper', state: 'submitted', body: p('能回頭看自己的心，就是功課。') },
      {
        leader: 'leader.english',
        state: 'submitted',
        body: p('Noticing that is already practice. Thank you for sharing it.'),
      },
    ],
  },
  // Entries written in Class (D43): posted today, a draft from an earlier day that Class's Today's entry
  // carries over, and one a leader stopped sharing, which waits for its author's next change.
  {
    owner: 'student.daily',
    daysAgo: 0,
    origin: 'class',
    title: 'Walking meditation together',
    submissions: [
      p('We walked slowly around the hall after the reading. My feet were cold, my mind was warm.'),
    ],
  },
  {
    owner: 'student.full',
    daysAgo: 2,
    origin: 'class',
    title: 'A question for the class',
    submissions: [],
    draft: p(
      'How do you keep reciting when the house is noisy? I started writing this the other day',
    ),
  },
  {
    owner: 'student.vietnamese',
    daysAgo: 2,
    origin: 'class',
    title: 'Niệm Phật trên xe buýt',
    submissions: [p('Hôm nay tôi niệm Phật suốt chuyến xe buýt về nhà, lòng thấy nhẹ nhàng.')],
    unsharedByLeader: true,
  },
  {
    owner: 'student.vietnamese',
    daysAgo: 1,
    title: 'Niệm Phật buổi sáng',
    submissions: [
      p(
        'Sáng nay con dậy sớm niệm Phật nửa giờ trước khi đi làm.',
        'Tâm an hơn, cả ngày ít nóng giận.',
      ),
    ],
    access: 'course',
  },
  {
    owner: 'student.vietnamese',
    daysAgo: 3,
    title: 'Câu hỏi về ngồi thiền',
    submissions: [
      p('Khi ngồi thiền, chân con bị tê sau mười phút. Con nên đổi tư thế hay cố ngồi tiếp?'),
    ],
    comments: [
      {
        leader: 'leader.english',
        state: 'submitted',
        body: p(
          'Change your posture gently; a calm mind matters more than sitting still through pain.',
        ),
      },
    ],
  },
  {
    owner: 'student.vietnamese',
    daysAgo: 6,
    title: 'Nháp',
    submissions: [],
    draft: p('Hôm nay đi chùa cùng mẹ…'),
  },

  // A TA's own diary (D41): leaders read what's sent to them; a TA's shared entry is the class's.
  {
    owner: 'ta.helper',
    daysAgo: 2,
    title: '助教的功課',
    submissions: [p('這週準備讀書會，自己的功課反而少了。提醒自己先顧好早晚課。')],
    comments: [
      {
        leader: 'leader.voice',
        state: 'submitted',
        body: p('Look after your own practice first; then you can look after everyone.'),
      },
    ],
  },
  {
    owner: 'ta.helper',
    daysAgo: 5,
    title: 'Leading the reading group',
    submissions: [
      p('My first time leading the reading group. The questions went deeper than I expected.'),
    ],
    access: 'course',
  },

  // Leaders' own entries (D19), with voice notes (D35).
  {
    owner: 'leader.voice',
    daysAgo: 0,
    title: 'Before tonight’s group practice',
    submissions: [p('Before tonight’s group practice, please listen to these two recordings.')],
    access: 'course',
    audio: { submitted: 2 },
    comments: [{ leader: 'leader.reviewer', state: 'submitted', body: p('多聆聽，說得好。') }],
  },
  {
    owner: 'leader.voice',
    daysAgo: 2,
    title: 'For new classmates (recording waiting for Update)',
    submissions: [p('Welcome, new classmates. There are a few reminders in the recording.')],
    // Other leaders hear the two submitted notes until 更新 swaps the first for the pending one.
    audio: { submitted: 2, removeAfter: 1, pending: 1 },
  },
  {
    owner: 'leader.voice',
    daysAgo: 4,
    title: 'Recording draft',
    submissions: [],
    draft: p('Not sure yet what to say; recording a first take.'),
    audio: { pending: 1 },
  },
  {
    owner: 'leader.english',
    daysAgo: 3,
    title: 'Notes from Saturday’s session',
    submissions: [
      p(
        'Thank you all for joining on Saturday.',
        'Next week we will read slowly and stop after each verse for a minute of silence.',
      ),
    ],
    access: 'course',
  },
  {
    owner: 'student.exleader',
    daysAgo: 6,
    title: '帶班的最後一週',
    submissions: [p('這是我帶班的最後一週，錄了一段話給大家。')],
    access: 'course',
    audio: { submitted: 1 },
  },
];

interface SeedAnnouncement {
  readonly leader: string;
  readonly daysAgo: number;
  readonly title: string;
  readonly body: string;
  readonly state: 'draft' | 'published';
  readonly pinned?: boolean;
  /** A homework prompt (D41). */
  readonly homework?: boolean;
  /** Its due date, this many days after today (negative: already past); none if left out. */
  readonly homeworkDueInDays?: number;
  readonly responses?: readonly SeedResponse[];
  /** [author, hours after publishing, text]. */
  readonly replies?: readonly (readonly [string, number, string])[];
  /** Published, then changed by its author a few hours later, so it shows 已編輯. */
  readonly editedBody?: string;
  /** Students who hid the prompt from their unanswered homework. */
  readonly hiddenBy?: readonly string[];
}

interface SeedResponse {
  readonly author: string;
  readonly text: string;
  readonly done: 'draft' | 'sent' | 'shared';
  /** The class admin who opened it, which reviews it (D41). */
  readonly reviewer?: string;
  /** Published again with this text after the review, so it's "sent" again until someone reads it. */
  readonly revised?: string;
}

/**
 * Class announcements (D32) and homework (D41): pinned, plain, edited, a draft, a former leader's; homework due
 * soon, overdue, with no due date and in draft. Replies in all three languages from students, leaders and a TA.
 */
export const SEED_ANNOUNCEMENTS: readonly SeedAnnouncement[] = [
  {
    leader: 'leader.voice',
    daysAgo: 9,
    title: 'This term’s schedule',
    body: p(
      'Group practice is on Saturday evenings at 7:30; please be online on time.',
      'Please send at least one diary entry each week.',
    ),
    state: 'published',
    pinned: true,
    replies: [
      ['student.full', 2, 'Got it, thank you.'],
      ['student.shared', 5, '請問錯過了可以補看嗎？'],
      ['leader.reviewer', 6, '可以，錄影會放在公告裡。'],
      ['student.vietnamese', 7, 'Con cảm ơn thầy, con sẽ tham gia đầy đủ.'],
      ['leader.english', 8, 'Welcome, everyone. I will post the recordings here too.'],
    ],
  },
  {
    // A former leader's (deleted after the seed): it stays, under a former leader's name.
    leader: 'leader.departed',
    daysAgo: 11,
    title: 'Thank you, and goodbye',
    body: p('This is the last term I lead. Thank you all; other leaders will carry on from here.'),
    state: 'published',
  },
  {
    leader: 'leader.reviewer',
    daysAgo: 2,
    title: '週六讀書會',
    body: p('這週讀《普門品》，請先讀一遍。'),
    editedBody: p('這週讀《普門品》，請先讀一遍，記下一個問題。'),
    state: 'published',
    replies: [
      ['student.commented', 3, 'Will do. Is there an English translation we should use?'],
      ['ta.helper', 4, '讀書會的連結會在週六前貼出。'],
    ],
  },
  {
    // A TA's prompt (D41), due soon: student.daily and student.new haven't answered it yet.
    leader: 'ta.helper',
    daysAgo: 1,
    title: 'This week: what you noticed while reciting',
    homework: true,
    body: p(
      'Write down one thing you noticed while reciting this week. Three to five sentences is plenty.',
      'Questions are welcome below.',
    ),
    state: 'published',
    pinned: true,
    homeworkDueInDays: 5,
    responses: [
      {
        author: 'student.full',
        text: 'My mind was quieter; when thoughts came, I could come back.',
        done: 'sent',
        reviewer: 'leader.voice',
      },
      { author: 'student.shared', text: '早上念佛十分鐘，一天都比較安定。', done: 'shared' },
      { author: 'student.commented', text: 'Still thinking about how to put it…', done: 'draft' },
      {
        author: 'student.vietnamese',
        text: 'Khi niệm Phật, con thấy hơi thở chậm lại và tâm nhẹ nhàng hơn.',
        done: 'sent',
      },
    ],
    replies: [
      ['student.new', 2, 'How long should it be?'],
      ['ta.helper', 3, 'A few sentences is enough. 三五句就好。'],
    ],
  },
  {
    // Overdue: past its due date it leaves the pinned section; student.daily still hasn't answered, student.new
    // hid it, and student.full changed their response after it was reviewed.
    leader: 'leader.voice',
    daysAgo: 10,
    title: 'Last week: one line to remind yourself',
    homework: true,
    body: p('Write one line you want to remind yourself of this week, and say why.'),
    state: 'published',
    pinned: true,
    homeworkDueInDays: -3,
    hiddenBy: ['student.new'],
    responses: [
      {
        author: 'student.full',
        text: '“Slow down.” Because I always rush.',
        done: 'sent',
        reviewer: 'ta.helper',
        revised: '“Slow down.” Because I always rush, even when reciting.',
      },
      {
        author: 'student.shared',
        text: '「先聽完再說。」',
        done: 'shared',
        reviewer: 'leader.voice',
      },
    ],
  },
  {
    // No due date and not pinned; a TA answered it too (TAs may, D41).
    leader: 'leader.english',
    daysAgo: 4,
    title: 'Reflection: what helps you return to practice?',
    homework: true,
    body: p('When you have missed a few days, what helps you start again? A few lines are enough.'),
    state: 'published',
    responses: [
      {
        author: 'ta.helper',
        text: '我會先只做五分鐘，不給自己壓力。',
        done: 'shared',
        reviewer: 'leader.english',
      },
      { author: 'student.vietnamese', text: 'Con sẽ viết sau…', done: 'draft' },
    ],
    replies: [
      ['student.vietnamese', 1, 'Thầy ơi, con có thể viết bằng tiếng Việt không ạ?'],
      ['leader.english', 2, 'Of course. Write in whichever language is easiest for you.'],
    ],
  },
  {
    leader: 'ta.helper',
    daysAgo: 0,
    title: 'Next week’s homework (draft)',
    homework: true,
    body: p('Still thinking of a topic.'),
    state: 'draft',
    homeworkDueInDays: 12,
  },
  {
    leader: 'leader.voice',
    daysAgo: 0,
    title: 'Next month’s practice dates (draft)',
    body: p('Dates to be confirmed.'),
    state: 'draft',
  },
];

/** 報數 over the past week: [username, counts for 6 days ago … today (0: none), auto-submit]. */
export const SEED_COUNTS: readonly [string, readonly number[], boolean][] = [
  ['student.full', [108, 108, 216, 108, 0, 108, 108], true],
  ['student.shared', [540, 0, 0, 1080, 540, 540, 0], true],
  ['student.commented', [0, 0, 27, 54, 108, 0, 216], false],
  ['student.daily', [1080, 1080, 1080, 1080, 1080, 1080, 1080], false],
  ['student.new', [0, 0, 0, 0, 0, 21, 0], false],
  ['leader.voice', [108, 108, 108, 108, 108, 108, 108], true],
  ['student.vietnamese', [0, 21, 21, 0, 21, 21, 21], false],
];

/** Open Attention flags: at least one per e2e project, since each handles one (web/e2e/admin.spec.ts). */
const SEED_ALERTS: readonly (readonly [string, AlertRule])[] = [
  ['student.full', 'elevated_activity'],
  ['student.shared', 'login_failures'],
  ['student.commented', 'new_devices'],
  ['student.daily', 'limit_reached'],
  ['student.new', 'elevated_activity'],
  ['student.locked', 'login_failures'],
];

/** The seed's recording: a 6-second tone as MP3, the format the app records (§8.14). */
const RECORDING = new URL('../../seed-assets/voice-note.mp3', import.meta.url);

async function loadRecording(): Promise<Buffer | null> {
  try {
    return await readFile(RECORDING);
  } catch {
    // The production image doesn't ship them (and refuses to seed anyway).
    return null;
  }
}
const RECORDING_MS = 6_000;

export interface SeedResult {
  readonly users: {
    username: string;
    role: Role;
    note: string;
    totpSecret?: string;
    resetPending: boolean;
    deleted: boolean;
  }[];
  /** Entries and homework responses, hand-written and history together. */
  readonly entries: number;
  /** False when the recordings weren't found, so entries have no voice notes. */
  readonly voiceNotes: boolean;
}

/** A seeded account, with its classes, so it can act in the services. */
export type SeededUser = UserRow & Actor;

/** Who is also in the second class, and as what (D53): one person can lead one class and study in another. */
const WEEKDAY_CLASS: readonly (readonly [string, ClassRole])[] = [
  ['leader.reviewer', 'leader'],
  ['leader.english', 'ta'],
  ['ta.helper', 'student'],
  ['student.vietnamese', 'student'],
  ['student.new', 'student'],
];

/**
 * Loads development users and entries. Refuses in production, and refuses a database that already has users
 * unless `reset` is set (which deletes everything first).
 */
export async function seed(ctx: AppContext, options: { reset: boolean }): Promise<SeedResult> {
  if (ctx.config.env === 'production') {
    throw new AdminToolError('Refusing to seed a production database.');
  }
  const [{ n } = { n: 0 }] = await ctx.db.select({ n: sql<number>`count(*)::int` }).from(users);
  if (n > 0 && !options.reset) {
    throw new AdminToolError(
      'The database already has users. Run with --reset to wipe and re-seed.',
    );
  }
  if (options.reset) {
    // Announcements outlive their author (as a former leader's), so deleting the users alone would keep them.
    await ctx.db.delete(announcements);
    // Entries first: deleting users alone both cascades to their entries' comments and nulls the authors of
    // others' comments, and Postgres can apply those in an order that breaks the comments' foreign key.
    await ctx.db.delete(documents);
    await ctx.db.delete(users);
    // Deleting users only detaches these, so they would pile up with every reseed.
    await ctx.db.delete(alerts);
    await ctx.db.delete(throttleHits);
    await ctx.db.delete(activityEvents);
    // Back to migration 0014's single recitation, so a run that changed it (e2e, trying it out) starts clean.
    await ctx.db.delete(countRecitations).where(ne(countRecitations.startsOn, '2000-01-01'));
    await ctx.db
      .update(countRecitations)
      .set({ recitation: 'great_compassion_mantra', goal: 10_000_000, restart: true, setBy: null })
      .where(eq(countRecitations.startsOn, '2000-01-01'));
  }
  const recording = await loadRecording();

  // The migration's own class makes way for two named ones (D53); the second is filled at the end.
  await ctx.db.delete(classes).where(ne(classes.id, EVERYONE_CLASS_ID));
  const sunday = await createClass(ctx, 'Sunday class');
  const weekday = await createClass(ctx, 'Weekday class');

  const created = new Map<string, SeededUser>();
  const result: SeedResult['users'] = [];
  for (const spec of SEED_USERS) {
    // Accounts demoted later start as the leaders they were.
    const role = spec.demotedAfterSeed ? 'COURSE_LEADER' : spec.role;
    const user = await createUser(ctx, {
      username: spec.username,
      password: SEED_PASSWORD,
      role,
      isSysAdmin: spec.sysAdmin,
      classId: sunday.id,
      profile: spec.profile,
      // Reserved for examples: nothing sent there arrives anywhere.
      email: spec.profile.contact === 'email' ? seedEmail(spec.username) : null,
    });
    if (user.email && !spec.emailUnconfirmed) {
      await ctx.db.update(users).set({ emailVerifiedAt: ctx.clock() }).where(eq(users.id, user.id));
    }
    created.set(spec.username, { ...user, ...(await actorFor(ctx.db, user)) });
    let totpSecret: string | undefined;
    if (spec.sysAdmin) {
      totpSecret = generateTotpSecret();
      await enableTotp(ctx, user, totpSecret, null);
    }
    if (spec.resetPending) {
      await ctx.db.update(users).set({ resetPending: true }).where(eq(users.id, user.id));
    }
    result.push({
      username: spec.username,
      role: spec.sysAdmin ? 'SYS_ADMIN' : spec.role,
      note: spec.note,
      resetPending: spec.resetPending ?? false,
      deleted: spec.deletedAfterSeed ?? false,
      ...(totpSecret ? { totpSecret } : {}),
    });
  }
  const userNamed = (username: string): SeededUser => {
    const user = created.get(username);
    if (!user) throw new Error(`seed: unknown user ${username}`);
    return user;
  };

  const now = ctx.clock().getTime();
  for (const entry of SEED_ENTRIES) {
    const owner = userNamed(entry.owner);
    // Write as if on that day, so the entry date and timestamps look real.
    const dayCtx: AppContext = { ...ctx, clock: () => new Date(now - entry.daysAgo * 86_400_000) };
    // A second apart, so an entry's notes keep their order (they are listed oldest first).
    let recorded = 0;
    const record = async () => {
      if (!recording) return null;
      const at = new Date(dayCtx.clock().getTime() + ++recorded * 1000);
      const { note } = await addAudio(
        { ...dayCtx, clock: () => at },
        owner,
        document.id,
        recording,
        RECORDING_MS,
      );
      return note.id;
    };
    const [first = '', ...later] = entry.submissions;
    const { document } = await createDocument(dayCtx, owner.id, {
      title: entry.title,
      body: entry.draft && entry.submissions.length === 0 ? entry.draft : first,
      origin: entry.origin ?? 'diary',
      practices: entry.practices,
    });
    const submittedNotes: string[] = [];
    for (let i = 0; i < (entry.audio?.submitted ?? 0); i++) {
      const id = await record();
      if (id) submittedNotes.push(id);
    }
    if (entry.submissions.length > 0) {
      await submitDocument(dayCtx, owner.id, document.id, { title: entry.title, body: first });
      for (const body of later) {
        await submitDocument(dayCtx, owner.id, document.id, { title: entry.title, body });
      }
      if (entry.draft) {
        await saveDraft(dayCtx, owner.id, document.id, { title: entry.title, body: entry.draft });
      }
    }
    for (const id of submittedNotes.slice(0, entry.audio?.removeAfter ?? 0)) {
      await removeAudio(dayCtx, owner, document.id, id);
    }
    for (let i = 0; i < (entry.audio?.pending ?? 0); i++) await record();
    // A Class entry was shared by its first submission; a Diary entry is shared by its author.
    if (!entry.origin && (entry.access === 'course' || entry.unsharedByLeader)) {
      await changeAccess(dayCtx, owner, document.id, { kind: 'share', scope: 'course' });
    }
    if (entry.unsharedByLeader) {
      await changeAccess(dayCtx, userNamed('leader.reviewer'), document.id, { kind: 'unshare' });
    }
    for (const comment of entry.comments ?? []) {
      const writer = userNamed(comment.leader);
      await saveMyComment(dayCtx, writer, document.id, {
        body: comment.body,
        state: comment.state,
      });
      if (comment.unpublished) {
        const [row] = await ctx.db
          .select({ id: comments.id })
          .from(comments)
          .where(and(eq(comments.documentId, document.id), eq(comments.authorId, writer.id)));
        if (row) await unpublishComment(dayCtx, userNamed('leader.reviewer'), document.id, row.id);
      }
    }
    for (const body of entry.ownComments ?? []) {
      await addOwnComment(dayCtx, owner, document.id, { body, state: 'submitted' });
    }
    if (entry.commentsSeen) {
      await ctx.db
        .update(comments)
        .set({ seenByOwnerAt: dayCtx.clock() })
        .where(eq(comments.documentId, document.id));
    }
  }

  for (const spec of SEED_ANNOUNCEMENTS) {
    const at = now - spec.daysAgo * 86_400_000;
    const atHours = (hours: number): AppContext => ({
      ...ctx,
      clock: () => new Date(at + hours * 3_600_000),
    });
    const author = userNamed(spec.leader);
    const content = {
      title: spec.title,
      state: spec.state,
      pinned: spec.pinned ?? false,
      kind: spec.homework ? ('homework' as const) : ('notice' as const),
      dueOn:
        spec.homeworkDueInDays === undefined
          ? null
          : dayOf(new Date(now + spec.homeworkDueInDays * 86_400_000), FALLBACK_TIME_ZONE),
    };
    const { announcement } = await createAnnouncement(atHours(0), author, {
      ...content,
      body: spec.body,
    });
    if (spec.editedBody) {
      await saveAnnouncement(atHours(1), author, announcement.id, {
        ...content,
        body: spec.editedBody,
      });
    }
    for (const response of spec.responses ?? []) {
      const owner = userNamed(response.author);
      const body = p(response.text);
      const { document } = await createDocument(atHours(1), owner.id, {
        title: spec.title,
        body,
        homeworkId: announcement.id,
      });
      if (response.done === 'draft') continue;
      await submitDocument(atHours(1), owner.id, document.id, { title: spec.title, body });
      if (response.done === 'shared') {
        await changeAccess(atHours(1), owner, document.id, { kind: 'share', scope: 'course' });
      }
      // Opening it is what reviews it (D41).
      if (response.reviewer) {
        const admin = userNamed(response.reviewer);
        await readEntry(atHours(2), { ...admin, username: admin.username }, document.id);
      }
      if (response.revised) {
        const revised = p(response.revised);
        await submitDocument(atHours(4), owner.id, document.id, {
          title: spec.title,
          body: revised,
        });
      }
    }
    for (const username of spec.hiddenBy ?? []) {
      await unpinHomework(atHours(5), userNamed(username).id, announcement.id);
    }
    for (const [username, hours, text] of spec.replies ?? []) {
      await createReply(atHours(hours), userNamed(username), announcement.id, text);
    }
  }

  for (const [username, counts, autoSubmit] of SEED_COUNTS) {
    const user = userNamed(username);
    for (const [i, count] of counts.entries()) {
      if (count === 0) continue;
      // Submitted on the day, for that day.
      const at = new Date(now - (counts.length - 1 - i) * 86_400_000);
      await submitCount({ ...ctx, clock: () => at }, user.id, { count });
    }
    await updateCountSettings(ctx, user.id, { autoSubmit });
  }
  // The class's history before this month, on days the entries above leave free (one a day, D43).
  const occupied = new Set(
    SEED_ENTRIES.map(
      (e) => `${e.owner}|${dayOf(new Date(now - e.daysAgo * 86_400_000), FALLBACK_TIME_ZONE)}`,
    ),
  );
  const history = await seedHistory(ctx, userNamed, occupied);

  // Open flags, so 注意 has something to handle in development and every e2e project finds one.
  for (const [username, rule] of SEED_ALERTS) await raiseAlert(ctx, userNamed(username), rule);

  // The second class, with a little in it, and Everyone. After the rest, so that needn't say which class it means.
  for (const [username, role] of WEEKDAY_CLASS) {
    await addMember(ctx, userNamed('admin.main'), weekday.id, { username, role });
    created.set(username, {
      ...userNamed(username),
      ...(await actorFor(ctx.db, userNamed(username))),
    });
  }
  const reviewer = userNamed('leader.reviewer');
  const vietnamese = userNamed('student.vietnamese');
  const notice = { state: 'published' as const, pinned: false };
  await createAnnouncement(ctx, reviewer, {
    ...notice,
    classId: weekday.id,
    title: 'Welcome to the Weekday class',
    body: p('We meet on Tuesdays and Thursdays. Say hello below.'),
  });
  await createAnnouncement(ctx, reviewer, {
    ...notice,
    classId: EVERYONE_CLASS_ID,
    title: 'New Year practice day for all classes',
    body: p('Everyone is welcome, whichever class you are in.'),
  });
  for (const [classId, title, body] of [
    [weekday.id, 'First evening', p('A small group, and very quiet.')],
    [EVERYONE_CLASS_ID, 'Xin chào mọi người', p('Chúc mọi người tu tập tinh tấn.')],
  ] as const) {
    const { document } = await createDocument(ctx, vietnamese.id, {
      title,
      body,
      origin: 'class',
      classId,
    });
    await submitDocument(ctx, vietnamese.id, document.id, { title, body });
  }

  // A finished class, in the Archive of the few who were in it.
  const autumn = await createClass(ctx, 'Autumn class');
  for (const [username, role] of [
    ['leader.reviewer', 'leader'],
    ['student.shared', 'student'],
  ] as const) {
    await addMember(ctx, userNamed('admin.main'), autumn.id, { username, role });
  }
  await createAnnouncement(
    ctx,
    { ...reviewer, ...(await actorFor(ctx.db, reviewer)) },
    {
      ...notice,
      classId: autumn.id,
      title: 'Thank you for a good season',
      body: p('This class has finished. You can still read everything here.'),
    },
  );
  await archiveClass(ctx, autumn.id, true);

  // Last, so their entries and comments were written by the leaders they were.
  const admin = userNamed('admin.main');
  for (const spec of SEED_USERS) {
    const user = userNamed(spec.username);
    if (spec.demotedAfterSeed) await adminUpdateUser(ctx, user.id, { role: spec.role });
    if (spec.deletedAfterSeed) await adminDeleteUser(ctx, admin.id, user.id);
  }
  const responses = SEED_ANNOUNCEMENTS.reduce((n, a) => n + (a.responses?.length ?? 0), 0);
  return {
    users: result,
    entries: SEED_ENTRIES.length + responses + history.entries + history.responses,
    voiceNotes: recording !== null,
  };
}
