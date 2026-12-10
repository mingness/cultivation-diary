/**
 * Dates as the app shows them. "Today" and "this month" are the user's own day (D45): the device's local date,
 * starting at 04:00, as the server computes it from the zone the app sends. 報數's 02:00 job is still in Beijing
 * time until that page returns.
 */
import { dayOf, deviceTimeZone } from '@diary/shared';
import { LOCALES as LOCALE, type Lang } from '../i18n/messages.js';

const BEIJING = 'Asia/Shanghai';

/** The user's day (`YYYY-MM-DD`) at an instant, in the device's zone. */
export function userDay(at: Date, timeZone = deviceTimeZone()): string {
  return dayOf(at, timeZone);
}

/** The month (`YYYY-MM`) of the user's day at an instant. */
export function userMonth(at: Date, timeZone = deviceTimeZone()): string {
  return userDay(at, timeZone).slice(0, 7);
}

/** The month `delta` months from `YYYY-MM` (negative goes back). */
export function shiftMonth(month: string, delta: number): string {
  const [year, mon] = month.split('-').map(Number) as [number, number];
  const index = year * 12 + (mon - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** A `YYYY-MM` from the address bar, or null if it isn't one. */
export function parseMonth(value: string | null): string | null {
  return value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : null;
}

// A calendar date has no time zone: format it at UTC midnight so no zone can move it to another day.
function utcDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

/** Month, day and weekday of a calendar date at UTC midnight, as numbers and a short weekday name. */
function parts(d: Date, timeZone: string, lang: Lang) {
  const get = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(LOCALE[lang], { timeZone, ...options }).format(d);
  return {
    month: get({ month: 'numeric' }).replace(/\D/g, ''),
    day: get({ day: 'numeric' }).replace(/\D/g, ''),
  };
}

/** "10月14日 週三" / "Wed 14 Oct" / "Thứ 4, 14 thg 10" (FRONTEND.md §7). */
export function formatDiaryDate(date: string, lang: Lang): string {
  const d = utcDate(date);
  if (lang !== 'zh-Hant') {
    return new Intl.DateTimeFormat(LOCALE[lang], {
      timeZone: 'UTC',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(d);
  }
  const { month, day } = parts(d, 'UTC', lang);
  const weekday = new Intl.DateTimeFormat(LOCALE[lang], {
    timeZone: 'UTC',
    weekday: 'short',
  }).format(d);
  return `${month}月${day}日 ${weekday}`;
}

/** "2026 年 10 月" / "October 2026" / "Tháng 10 năm 2026" (a heading, so capitalised). */
export function formatMonth(month: string, lang: Lang): string {
  if (lang === 'zh-Hant') {
    const [year, mon] = month.split('-').map(Number);
    return `${year} 年 ${mon} 月`;
  }
  const text = new Intl.DateTimeFormat(LOCALE[lang], {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(utcDate(`${month}-01`));
  return text.charAt(0).toLocaleUpperCase(LOCALE[lang]) + text.slice(1);
}

/**
 * A recent date as a short chip: "16日 週一" / "Mon 16" / "Thứ 2, 16". No month: the 報數 date choices are a
 * few consecutive days, and dropping it keeps all five chips on one row at full width.
 */
export function formatDayChip(date: string, lang: Lang): string {
  const d = utcDate(date);
  const weekday = new Intl.DateTimeFormat(LOCALE[lang], {
    timeZone: 'UTC',
    weekday: 'short',
  }).format(d);
  const { day } = parts(d, 'UTC', lang);
  if (lang === 'zh-Hant') return `${day}日 ${weekday}`;
  if (lang === 'en') return `${weekday} ${day}`;
  return `${weekday}, ${day}`;
}

const CLOCK: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };

/** "10:42" for an instant, in the device's time zone (24-hour, so no 上午/下午). */
export function formatTime(iso: string, lang: Lang): string {
  return new Intl.DateTimeFormat(LOCALE[lang], CLOCK).format(new Date(iso));
}

/** "10月14日 10:42" / "14 Oct, 10:42" / "10:42 14 thg 10" for an instant, in the device's time zone. */
export function formatDateTime(iso: string, lang: Lang): string {
  const d = new Date(iso);
  if (lang !== 'zh-Hant') {
    return new Intl.DateTimeFormat(LOCALE[lang], {
      month: 'short',
      day: 'numeric',
      ...CLOCK,
    }).format(d);
  }
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { month, day } = parts(d, zone, lang);
  return `${month}月${day}日 ${formatTime(iso, lang)}`;
}

/**
 * The days of a month as weeks starting on Sunday, with null for the blanks before the 1st and after the last
 * day: what a calendar grid shows.
 */
export function monthGrid(month: string): (string | null)[][] {
  const [year, mon] = month.split('-').map(Number) as [number, number];
  const first = new Date(Date.UTC(year, mon - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: first }, () => null);
  for (let day = 1; day <= days; day++) cells.push(`${month}-${String(day).padStart(2, '0')}`);
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Weekday headers from Sunday: 日 一 二 … / Sun Mon Tue … / CN T2 T3 … (spec §6.3: Chinese weekday headers). */
export function weekdayNames(lang: Lang): string[] {
  // 2023-01-01 was a Sunday.
  return Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(LOCALE[lang], {
      timeZone: 'UTC',
      weekday: lang === 'en' ? 'short' : 'narrow',
    }).format(new Date(Date.UTC(2023, 0, 1 + i))),
  );
}

/** "10月15日 02:00" in Beijing time, for times the screen says are Beijing's (the 02:00 job). */
export function formatBeijingDateTime(iso: string, lang: Lang): string {
  const d = new Date(iso);
  const time = new Intl.DateTimeFormat(LOCALE[lang], { timeZone: BEIJING, ...CLOCK }).format(d);
  if (lang !== 'zh-Hant') {
    const day = new Intl.DateTimeFormat(LOCALE[lang], {
      timeZone: BEIJING,
      month: 'short',
      day: 'numeric',
    }).format(d);
    return `${day}, ${time}`;
  }
  const { month, day } = parts(d, BEIJING, lang);
  return `${month}月${day}日 ${time}`;
}
