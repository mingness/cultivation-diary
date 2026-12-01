/**
 * 課堂's rules as pure functions, so they can be tested exactly (spec §6.7, FRONTEND.md §4.9): what the type
 * filter shows, which day an announcement belongs to, how announcements and shared entries interleave, the announcement editor's buttons, and the
 * reply box's counter.
 */
import { ANNOUNCEMENT_LIMITS, ENTRY_LIMITS, type AnnouncementSummary } from '@diary/shared';
import type { OpenDocumentRow } from '../../api/diary.js';
import { beijingDate } from '../../lib/dates.js';

export const CLASS_TYPES = ['all', 'announcements', 'diaries'] as const;
export type ClassType = (typeof CLASS_TYPES)[number];

/** The type filter from the address; anything else shows everything. */
export function parseClassType(value: string | null): ClassType {
  return CLASS_TYPES.find((type) => type === value) ?? 'all';
}

/** The Beijing day an announcement was published on; null for a draft. */
export function announcementDay(announcement: AnnouncementSummary): string | null {
  return announcement.publishedAt ? beijingDate(new Date(announcement.publishedAt)) : null;
}

/** Published announcements per Beijing day, for the calendar's announcement dots. */
export function announcementDayCounts(
  announcements: readonly AnnouncementSummary[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const announcement of announcements) {
    const day = announcementDay(announcement);
    if (day) counts[day] = (counts[day] ?? 0) + 1;
  }
  return counts;
}

/** The announcements published on the chosen day; all of them when no day is chosen. */
export function announcementsOn(
  announcements: readonly AnnouncementSummary[],
  date: string | null,
): readonly AnnouncementSummary[] {
  return date ? announcements.filter((a) => announcementDay(a) === date) : announcements;
}

export type FeedItem =
  { kind: 'announcement'; row: AnnouncementSummary } | { kind: 'entry'; row: OpenDocumentRow };

/**
 * One feed, newest first: announcements by the Beijing day they were published, entries by their diary date.
 * On the same day the announcements come first: they are what the class needs to know. Both lists arrive
 * newest first and keep their own order.
 */
export function classFeed(
  announcements: readonly AnnouncementSummary[],
  entries: readonly OpenDocumentRow[],
): FeedItem[] {
  const feed: FeedItem[] = [];
  let a = 0;
  let e = 0;
  while (a < announcements.length || e < entries.length) {
    const announcement = announcements[a];
    const entry = entries[e];
    if (announcement && (!entry || (announcementDay(announcement) ?? '') >= entry.diaryDate)) {
      feed.push({ kind: 'announcement', row: announcement });
      a += 1;
    } else if (entry) {
      feed.push({ kind: 'entry', row: entry });
      e += 1;
    }
  }
  return feed;
}

export interface AnnouncementButtonInput {
  /** The editor differs from what was last saved (title, text or 置頂). */
  dirty: boolean;
  busy: boolean;
  published: boolean;
  title: string;
  /** Visible characters, whitespace excluded. */
  chars: number;
}

export interface AnnouncementButtons {
  /** 暫存 exists only before publishing: a published announcement can't go back to a draft. */
  showDraft: boolean;
  draft: boolean;
  publish: boolean;
  publishLabel: 'publish' | 'update';
  /** Why 發布/更新 is off when there is something to send. */
  publishBlockedBy: 'noTitle' | 'tooLong' | null;
}

/**
 * 暫存 is on while a draft has unsaved changes. 發布 needs a title and the entry length limit, and works on an
 * unchanged saved draft; once published it reads 更新 and needs a change. A draft over the limit still saves.
 */
export function announcementButtons(input: AnnouncementButtonInput): AnnouncementButtons {
  const hasNews = input.published ? input.dirty : true;
  const noTitle = input.title.trim() === '';
  const tooLong = input.chars > ENTRY_LIMITS.chars;
  return {
    showDraft: !input.published,
    draft: !input.published && input.dirty && !input.busy,
    publish: hasNews && !noTitle && !tooLong && !input.busy,
    publishLabel: input.published ? 'update' : 'publish',
    publishBlockedBy: !hasNews ? null : noTitle ? 'noTitle' : tooLong ? 'tooLong' : null,
  };
}

/** The reply box's counter: from 800 characters, amber over 1,000 (FRONTEND.md §4.9). */
export function replyCounter(chars: number): 'hidden' | 'quiet' | 'over' {
  if (chars > ANNOUNCEMENT_LIMITS.replyChars) return 'over';
  if (chars >= ANNOUNCEMENT_LIMITS.replyCounterFrom) return 'quiet';
  return 'hidden';
}
