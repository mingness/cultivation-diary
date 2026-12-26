/**
 * The user's own day (D45, docs/ARCHITECTURE.md §8.18). Users are worldwide, so "today" is their device's local
 * date, and a day starts at 04:00 local time so writing after midnight still belongs to the evening before.
 * Lists and calendars go by the plain local date instead (`localDate`, from midnight).
 * One set of functions for the server (entry dates, daily limits) and the web app ("today", this month), so
 * both always agree. Time zones are IANA names (`Asia/Shanghai`); the instant is always passed in.
 */

/** The local hour at which a new day starts. */
export const DAY_START_HOUR = 4;

/** The header the web app sends on every request with the device's time zone. */
export const TIME_ZONE_HEADER = 'x-time-zone';

/** The zone used when a user's device has never sent one (an API client, say). */
export const FALLBACK_TIME_ZONE = 'UTC';

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Throws RangeError for a zone the runtime doesn't know. Cached: building a formatter is slow. */
function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** The local wall-clock reading of `at` in `timeZone`, to the second. */
function wallClock(at: Date, timeZone: string) {
  const parts: Record<string, number> = {};
  for (const p of formatter(timeZone).formatToParts(at)) {
    if (p.type !== 'literal') parts[p.type] = Number(p.value);
  }
  return {
    year: parts.year ?? 0,
    month: parts.month ?? 0,
    day: parts.day ?? 0,
    hour: parts.hour ?? 0,
    minute: parts.minute ?? 0,
    second: parts.second ?? 0,
  };
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/**
 * The zone's canonical name (`asia/shanghai` → `Asia/Shanghai`), or null if it isn't a zone this runtime knows.
 * What the server stores, so the same zone is never saved under two spellings.
 */
export function canonicalTimeZone(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) return null;
  try {
    return formatter(value).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/** The device's own time zone, as the browser reports it. */
export function deviceTimeZone(): string {
  return canonicalTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone) ?? FALLBACK_TIME_ZONE;
}

/** `YYYY-MM-DD` `n` days after `date` (negative goes back). */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** The user's day (`YYYY-MM-DD`) at the instant `at`: the local date, or the one before until 04:00. */
export function dayOf(at: Date, timeZone: string): string {
  const date = localDate(at, timeZone);
  return wallClock(at, timeZone).hour < DAY_START_HOUR ? addDays(date, -1) : date;
}

/**
 * The plain local date (`YYYY-MM-DD`, from midnight) at `at`: the day something is listed under, so it matches
 * the date and time shown on it. `dayOf` is for what belongs to an evening: which entry is today's, and limits.
 */
export function localDate(at: Date, timeZone: string): string {
  const w = wallClock(at, timeZone);
  return `${pad(w.year, 4)}-${pad(w.month)}-${pad(w.day)}`;
}

/** How far the zone's clock is ahead of UTC at `at`, in milliseconds. */
function offsetAt(at: number, timeZone: string): number {
  const whole = Math.floor(at / 1000) * 1000;
  const w = wallClock(new Date(whole), timeZone);
  return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second) - whole;
}

/**
 * The instant the user's day `date` starts: 04:00 local time on that date. Computed twice so a daylight-saving
 * change between midnight UTC and 04:00 local is accounted for.
 */
export function dayStart(date: string, timeZone: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const target = Date.UTC(y, m - 1, d, DAY_START_HOUR);
  const first = target - offsetAt(target, timeZone);
  return new Date(target - offsetAt(first, timeZone));
}

/**
 * The first instant of the plain local date `date`. Some zones change their clocks at midnight, so 00:00 may not
 * exist or may come twice: of midnight by the offsets a day either side, it's the earliest already on the date.
 */
export function localDateStart(date: string, timeZone: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const target = Date.UTC(y, m - 1, d);
  const DAY = 86_400_000;
  const before = target - offsetAt(target - DAY, timeZone);
  const after = target - offsetAt(target + DAY, timeZone);
  const [early, late] = [new Date(Math.min(before, after)), new Date(Math.max(before, after))];
  return localDate(early, timeZone) >= date ? early : late;
}

/** When the user's day containing `at` ends and the next starts: when daily limits reset. */
export function nextDayStart(at: Date, timeZone: string): Date {
  return dayStart(addDays(dayOf(at, timeZone), 1), timeZone);
}
