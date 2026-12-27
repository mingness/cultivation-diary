/** What SYS_ADMINs see of the activity log (spec §6.5.5). Metadata and names only. */
import { and, count, desc, eq, gte, isNull, lt, sql, type SQL } from 'drizzle-orm';
import { addDays, dayStart, type ActivityKind } from '@diary/shared';
import type { AppContext } from '../context.js';
import { activityEvents, users } from '../db/schema.js';
import { accountRole } from '../domain/authz/roles.js';
import { todayOf } from './day.js';
import { peopleByIds } from './people.js';
import { storageBytesByUser } from './storage.js';

export async function listActivity(
  ctx: AppContext,
  query: {
    userId?: string | undefined;
    kind?: ActivityKind | undefined;
    from?: string | undefined;
    to?: string | undefined;
    page: number;
    size: number;
  },
) {
  const conditions: SQL[] = [];
  if (query.userId) conditions.push(eq(activityEvents.userId, query.userId));
  if (query.kind) conditions.push(eq(activityEvents.kind, query.kind));
  if (query.from) conditions.push(gte(activityEvents.createdAt, new Date(query.from)));
  if (query.to) conditions.push(lt(activityEvents.createdAt, new Date(query.to)));
  const where = conditions.length ? and(...conditions) : undefined;
  const [{ total } = { total: 0 }] = await ctx.db
    .select({ total: count() })
    .from(activityEvents)
    .where(where);
  const rows = await ctx.db
    .select()
    .from(activityEvents)
    .where(where)
    .orderBy(desc(activityEvents.createdAt))
    .limit(query.size)
    .offset((query.page - 1) * query.size);
  const people = await peopleByIds(
    ctx,
    rows.flatMap((e) => e.userId ?? []),
  );
  return {
    events: rows.map((e) => ({
      id: e.id,
      userId: e.userId,
      username: e.username,
      name: (e.userId && people.get(e.userId)?.name) || e.username,
      kind: e.kind,
      detail: e.detail ?? null,
      createdAt: e.createdAt.toISOString(),
    })),
    total,
    page: query.page,
    size: query.size,
  };
}

/**
 * Per-user totals for today and the last 7 days (today plus the six before), with storage used. The days are
 * the viewing SYS_ADMIN's own (D45): users live in many zones, and the admin reads it as their own today.
 * Every user is listed, so a quiet account suddenly busy stands out when sorted.
 */
export async function activitySummary(
  ctx: AppContext,
  viewerId: string,
  sort: 'today' | 'week' | 'storage',
) {
  const { day: today, timeZone } = await todayOf(ctx, ctx.db, viewerId);
  const todayStart = dayStart(today, timeZone);
  const weekStart = dayStart(addDays(today, -6), timeZone);
  const tally = (kind: ActivityKind, since: Date) =>
    sql<number>`(count(*) FILTER (WHERE ${activityEvents.kind} = ${kind} AND ${activityEvents.createdAt} >= ${since}))::int`;

  const rows = await ctx.db
    .select({
      userId: users.id,
      username: users.username,
      highestRole: users.highestRole,
      isSysAdmin: users.isSysAdmin,
      todayEntries: tally('entry_created', todayStart),
      todaySubmissions: tally('entry_submitted', todayStart),
      todayUpdates: tally('entry_updated', todayStart),
      todayCounts: tally('count_entry', todayStart),
      weekEntries: tally('entry_created', weekStart),
      weekSubmissions: tally('entry_submitted', weekStart),
      weekUpdates: tally('entry_updated', weekStart),
      weekCounts: tally('count_entry', weekStart),
    })
    .from(users)
    .leftJoin(
      activityEvents,
      and(eq(activityEvents.userId, users.id), gte(activityEvents.createdAt, weekStart)),
    )
    // Deleted accounts (D47) can't do anything any more.
    .where(isNull(users.deletedAt))
    .groupBy(users.id);

  const storage = await storageBytesByUser(
    ctx,
    rows.map((r) => r.userId),
  );
  const people = await peopleByIds(
    ctx,
    rows.map((r) => r.userId),
  );
  const result = rows.map((r) => ({
    userId: r.userId,
    username: r.username,
    name: people.get(r.userId)?.name ?? r.username,
    role: accountRole(r),
    today: {
      entries: r.todayEntries,
      submissions: r.todaySubmissions,
      updates: r.todayUpdates,
      countEntries: r.todayCounts,
    },
    week: {
      entries: r.weekEntries,
      submissions: r.weekSubmissions,
      updates: r.weekUpdates,
      countEntries: r.weekCounts,
    },
    storageBytes: storage.get(r.userId) ?? 0,
  }));
  const total = (t: (typeof result)[number]['today']) =>
    t.entries + t.submissions + t.updates + t.countEntries;
  const key = {
    today: (r: (typeof result)[number]) => total(r.today),
    week: (r: (typeof result)[number]) => total(r.week),
    storage: (r: (typeof result)[number]) => r.storageBytes,
  }[sort];
  result.sort((a, b) => key(b) - key(a) || a.name.localeCompare(b.name));
  return { rows: result };
}
