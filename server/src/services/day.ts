/**
 * The user's own day (D45, docs/ARCHITECTURE.md §8.18): computed in the time zone their device last sent, which
 * the auth hook keeps in `users.time_zone`. Services ask here rather than taking the zone from the request, so
 * a service called inside a transaction or by a test sees the same day the routes do.
 */
import { eq } from 'drizzle-orm';
import { dayOf, FALLBACK_TIME_ZONE, localDateStart } from '@diary/shared';
import type { AppContext } from '../context.js';
import type { Db } from '../db/client.js';
import { users } from '../db/schema.js';
import { monthDates } from '../domain/count/schedule.js';

/** Anything that can run a select: the database or an open transaction. */
type Reader = Pick<Db, 'select'>;

/** The user's time zone, or UTC if no device of theirs has sent one yet. */
export async function timeZoneOf(db: Reader, userId: string): Promise<string> {
  const [row] = await db
    .select({ timeZone: users.timeZone })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row?.timeZone ?? FALLBACK_TIME_ZONE;
}

/** The user's day now (`YYYY-MM-DD`) and the zone it was computed in. */
export async function todayOf(
  ctx: AppContext,
  db: Reader,
  userId: string,
): Promise<{ day: string; timeZone: string }> {
  const timeZone = await timeZoneOf(db, userId);
  return { day: dayOf(ctx.clock(), timeZone), timeZone };
}

/**
 * The instants a month (`YYYY-MM`) starts and ends in the user's zone, for lists by posting time: from midnight,
 * not 04:00, so what is listed matches the dates shown.
 */
export async function monthSpan(
  db: Reader,
  userId: string,
  month: string,
): Promise<{ from: Date; to: Date }> {
  const { first, next } = monthDates(month);
  const timeZone = await timeZoneOf(db, userId);
  return { from: localDateStart(first, timeZone), to: localDateStart(next, timeZone) };
}
