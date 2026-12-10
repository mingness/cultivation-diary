/**
 * Usage caps (spec §5.5, D21): requests beyond these are refused. One source of truth: the editor shows
 * counters from these values and the server enforces the same ones. The levels that only warn a SYS_ADMIN are
 * in `warning-levels.ts`.
 *
 * Why there are limits at all: to stop a hijacked account flooding the app, to keep the leaders' reading load
 * manageable, and to keep entries focused. Comments have limits of their own (`COMMENT_LIMITS`, D44).
 */

/** Per user, per day of their own (D45); they reset at 04:00 in the zone their device last sent. */
export const DAILY_LIMITS = {
  /**
   * First submissions (提交). A backstop against send/take-back cycles: new entries are bounded by D43 (one
   * Diary entry and one Class entry a day), not by a cap. A SYS_ADMIN deleting an entry gives none back.
   */
  submit: 10,
  /** Updates (更新) of submitted entries; a backstop that protects the 3-version history. */
  update: 50,
  /**
   * Voice notes uploaded by a leader (D35); re-recording counts. Well above honest use: it bounds storage for
   * a hijacked leader account (about 60 MB a day), not what a leader may say.
   */
  audio: 40,
  /** Announcements a leader publishes (the first 發布 only; edits don't count). D32. */
  announce: 10,
  /** Replies to announcements. Leaders read every one. */
  reply: 30,
  /**
   * Comments submitted or resubmitted (drafts don't count), the same for everyone, leaders included (D44).
   * Leaders read every comment; the entry's author's own comments count too, as a misuse guard.
   */
  comment: 30,
} as const;
export type DailyLimitKind = keyof typeof DAILY_LIMITS;

export const ENTRY_LIMITS = {
  /** Photos per entry, in drafts and submissions alike. */
  images: 2,
  /** Visible characters per entry for 提交/更新 (whitespace not counted). Drafts may exceed it. */
  chars: 5_000,
  /** The editor's counter appears from this many characters (80%). */
  charsCounterFrom: 4_000,
  /** One embedded image, decoded. The client downscales well below this (ARCHITECTURE §8.3). */
  imageBytes: 1_000_000,
  /** The whole sanitised entry body. */
  bodyBytes: 8_000_000,
  titleChars: 100,
  /**
   * Voice notes on a leader's own entry (D35), counted over what the entry will hold after the next 提交/更新.
   * A boundary against misuse, not a limit on leaders' teaching.
   */
  audioNotes: 6,
  /** Longest voice note; the recorder stops itself here. The server can only check the client's claim. */
  audioMs: 120_000,
  /** One voice note's file: about three times what 2 minutes takes at the requested 32 kbit/s. */
  audioBytes: 1_500_000,
} as const;

/**
 * 報數 (spec §7.2, D23). A report is the number for its count date and replaces the user's earlier ones for that
 * date, so repeats can't inflate the total; this cap only limits traffic.
 */
export const COUNT_LIMITS = {
  /** Manual reports per user per count date; the nightly auto entry doesn't count toward it. */
  manualPerCountDate: 20,
  /** A count may be reported for today or up to this many days earlier (Beijing dates); never the future. */
  backdateDays: 4,
} as const;

/**
 * Translation (spec §8) costs money per request, so it is capped. Not a warning sign by itself: a busy leader
 * may translate a lot, so reaching it is refused (429) but doesn't flag the account.
 */
export const TRANSLATE_LIMITS = {
  /** Translations per user per hour. */
  perUserPerHour: 60,
  /** Longest text sent, in characters (a draft may be longer than the 5,000 a submission allows). */
  maxChars: 10_000,
} as const;

/**
 * Announcements (spec §6.7, D32). Bodies have the entry limits (`ENTRY_LIMITS`): 2 photos, and 5,000 characters
 * when published. Replies are plain text and short (140, the old tweet length, 2026-12-10): a question or a
 * quick answer, not a second entry. That keeps the leaders' reading load bounded, since leaders read every
 * reply, and keeps a thread from pushing the homework's responses down the page.
 */
export const ANNOUNCEMENT_LIMITS = {
  /** Visible characters per reply (whitespace not counted, as for entries). */
  replyChars: 140,
  /** The reply box's counter appears from this many characters (80%). */
  replyCounterFrom: 112,
} as const;

/**
 * Comments (spec §5.4, D44): one set of rules whoever writes them. Plain words, no photos, and short enough
 * that leaders, who read every comment, can keep up.
 */
export const COMMENT_LIMITS = {
  /** Visible characters per comment (whitespace not counted, as for entries). A draft may be longer. */
  chars: 1_000,
  /** The comment editor's counter appears from this many characters (80%). */
  counterFrom: 800,
} as const;

/** History versions kept per entry (spec §5.2). */
export const MAX_VERSIONS = 3;

/**
 * The visible-character count the length limit uses: characters excluding whitespace, counted as Unicode code
 * points (so 念 counts as one). Excluding whitespace makes the editor and the server agree exactly, however
 * each represents the breaks between paragraphs.
 */
export function visibleCharCount(text: string): number {
  return [...text.replace(/\s+/gu, '')].length;
}

export type LimitName = DailyLimitKind | 'images' | 'chars' | 'audioNotes' | 'count';

/**
 * The caps that flag the account when reached: volume caps, which honest users don't meet. The per-entry
 * limits (photos, characters, voice notes) are refused kindly but don't flag (D28).
 */
export const FLAGGING_LIMITS: ReadonlySet<LimitName> = new Set([
  ...(Object.keys(DAILY_LIMITS) as DailyLimitKind[]),
  'count',
]);

/** The daily counters kept per user (`daily_usage`): the capped kinds. */
export type UsageKind = DailyLimitKind;
