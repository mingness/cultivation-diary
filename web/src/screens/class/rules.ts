/**
 * Class's rules as pure functions, so they can be tested exactly (spec §6.7, FRONTEND.md §4.9, D42): what the
 * type filter offers and shows, which day an announcement belongs to, how announcements and shared entries interleave, the announcement editor's buttons, and the
 * reply box's counter.
 */
import {
  ANNOUNCEMENT_LIMITS,
  ENTRY_LIMITS,
  type AnnouncementSummary,
  type EntryAuthor,
  type MyClass,
} from '@diary/shared';
import type { z } from 'zod';
import { userDay } from '../../lib/dates.js';

/**
 * What the type filter can show (D42): everything, notices, homework prompts, shared entries, and, for a
 * COURSE_LEADER only, the entries sent to leaders alone, which never show under 'all'.
 */
export const CLASS_TYPES = ['all', 'announcements', 'homework', 'diaries', 'leaders'] as const;
export type ClassType = (typeof CLASS_TYPES)[number];

/**
 * The types a tab offers: To leaders only for a class's leader, who alone reads those entries. Everyone has no
 * homework, and nothing is sent to its leaders alone (D53).
 */
export function classTypesFor(tab: Pick<MyClass, 'role' | 'everyone'>): readonly ClassType[] {
  if (tab.everyone) return ['all', 'announcements', 'diaries'];
  return tab.role === 'leader' ? CLASS_TYPES : CLASS_TYPES.filter((type) => type !== 'leaders');
}

/** The type filter from the address; anything else, or a type this tab doesn't offer, shows everything. */
export function parseClassType(
  value: string | null,
  tab: Pick<MyClass, 'role' | 'everyone'>,
): ClassType {
  return classTypesFor(tab).find((type) => type === value) ?? 'all';
}

/** Whether a type shows announcements, shared entries or the To leaders list. */
export function typeShows(type: ClassType) {
  return {
    announcements: type === 'all' || type === 'announcements' || type === 'homework',
    shared: type === 'all' || type === 'diaries',
    leaders: type === 'leaders',
  };
}

/** The announcements a type shows: notices under Announcements, prompts under Homework, both under All. */
export function announcementsOfType<T extends Pick<AnnouncementSummary, 'kind'>>(
  announcements: readonly T[],
  type: ClassType,
): readonly T[] {
  if (type === 'announcements') return announcements.filter((a) => a.kind === 'notice');
  if (type === 'homework') return announcements.filter((a) => a.kind === 'homework');
  return announcements;
}

/**
 * The reader's day an announcement was published on (D45; the server's month list uses the same days); null for
 * a draft.
 */
export function announcementDay(
  announcement: AnnouncementSummary,
  timeZone?: string,
): string | null {
  return announcement.publishedAt ? userDay(new Date(announcement.publishedAt), timeZone) : null;
}

/** Published announcements per day of the reader's, for the calendar's announcement dots. */
export function announcementDayCounts(
  announcements: readonly AnnouncementSummary[],
  timeZone?: string,
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const announcement of announcements) {
    const day = announcementDay(announcement, timeZone);
    if (day) counts[day] = (counts[day] ?? 0) + 1;
  }
  return counts;
}

/** The announcements published on the chosen day; all of them when no day is chosen. */
export function announcementsOn(
  announcements: readonly AnnouncementSummary[],
  date: string | null,
  timeZone?: string,
): readonly AnnouncementSummary[] {
  return date ? announcements.filter((a) => announcementDay(a, timeZone) === date) : announcements;
}

/** What the feed needs of an entry row, shared or sent to leaders. */
export interface ClassEntryRow {
  id: string;
  title: string;
  /** When it was first submitted (ISO, UTC): its place in the feed, and its day in the reader's zone. */
  postedAt: string;
  author: z.infer<typeof EntryAuthor>;
}

export type FeedItem<E extends ClassEntryRow = ClassEntryRow> =
  { kind: 'announcement'; row: AnnouncementSummary } | { kind: 'entry'; row: E };

/**
 * One feed, newest first, by the moment each was posted: an entry's diary date is its writer's own day (D45),
 * so it can't order writers in different time zones.
 */
export function classFeed<E extends ClassEntryRow>(
  announcements: readonly AnnouncementSummary[],
  entries: readonly E[],
): FeedItem<E>[] {
  const at = (item: FeedItem<E>) =>
    Date.parse((item.kind === 'entry' ? item.row.postedAt : item.row.publishedAt) ?? '') || 0;
  const feed: FeedItem<E>[] = [
    ...announcements.map((row) => ({ kind: 'announcement' as const, row })),
    ...entries.map((row) => ({ kind: 'entry' as const, row })),
  ];
  return feed.sort((a, b) => at(b) - at(a));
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

/** The reply box's counter: from 112 characters, amber over 140 (FRONTEND.md §4.9). */
export function replyCounter(chars: number): 'hidden' | 'quiet' | 'over' {
  if (chars > ANNOUNCEMENT_LIMITS.replyChars) return 'over';
  if (chars >= ANNOUNCEMENT_LIMITS.replyCounterFrom) return 'quiet';
  return 'hidden';
}

/**
 * Leaves out the prompts in To do (D42): until answered or hidden, a prompt shows there alone. While the To do
 * list is still loading nothing is left out.
 */
export function withoutToDo<T extends { id: string }>(
  list: readonly T[],
  todo: { homework: readonly { id: string }[] } | undefined,
): T[] {
  const open = new Set(todo?.homework.map((h) => h.id));
  return list.filter((a) => !open.has(a.id));
}
