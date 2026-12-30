/**
 * What a download holds (D63): the IDs that match, oldest first, as a document is read. The filters mean what they
 * mean on the screens (`listOwnMonth`, `listOpen`, `leadersOnlyInMonth`, `listAnnouncements`), so they share those
 * lists' conditions. Content is fetched one item at a time, and checked again then.
 */
import { and, asc, eq, gte, lt, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import {
  addDays,
  localDateStart,
  type ClassDownloadQuery,
  type DownloadList,
  type MyDownloadQuery,
} from '@diary/shared';
import type { AppContext } from '../context.js';
import { announcements, documents } from '../db/schema.js';
import { roleIn, type Actor } from '../domain/authz/policy.js';
import { forbidden } from '../http-errors.js';
import { monthSpan, timeZoneOf } from './day.js';
import { datedAt } from './diary/documents.js';
import { runClass, toLeadersIn } from './leader.js';
import { sharedIn } from './open-diaries.js';

type Span = { from: Date; to: Date } | null;

/** The month or day asked for, in the reader's zone (D45); null for all time. */
async function spanOf(
  ctx: AppContext,
  userId: string,
  { month, date }: { month?: string | undefined; date?: string | undefined },
): Promise<Span> {
  if (month) return monthSpan(ctx.db, userId, month);
  if (!date) return null;
  const timeZone = await timeZoneOf(ctx.db, userId);
  return { from: localDateStart(date, timeZone), to: localDateStart(addDays(date, 1), timeZone) };
}

export async function myDownload(
  ctx: AppContext,
  ownerId: string,
  query: z.infer<typeof MyDownloadQuery>,
): Promise<DownloadList> {
  const span = await spanOf(ctx, ownerId, query);
  const rows = await ctx.db
    .select({ id: documents.id })
    .from(documents)
    .where(
      and(
        eq(documents.ownerId, ownerId),
        query.show === 'diary' ? eq(documents.origin, 'diary') : undefined,
        span ? and(gte(datedAt, span.from), lt(datedAt, span.to)) : undefined,
      ),
    )
    .orderBy(asc(datedAt), asc(documents.id));
  return { items: rows.map(({ id }) => ({ kind: 'entry', id })) };
}

export async function classDownload(
  ctx: AppContext,
  actor: Actor,
  query: z.infer<typeof ClassDownloadQuery>,
): Promise<DownloadList> {
  const classId = await runClass(ctx, actor, query.classId);
  const { type } = query;
  if (type === 'leaders' && roleIn(actor, classId) !== 'leader') throw forbidden();
  const span = await spanOf(ctx, actor.id, query);

  const entries = async (which: (SQL | undefined)[]) => {
    const posted = documents.firstSubmittedAt;
    const rows = await ctx.db
      .select({ id: documents.id, at: posted })
      .from(documents)
      .where(
        and(
          ...which,
          query.user ? eq(documents.ownerId, query.user) : undefined,
          span ? and(gte(posted, span.from), lt(posted, span.to)) : undefined,
        ),
      );
    return rows.map((row) => ({ kind: 'entry' as const, ...row }));
  };
  const posts = async () => {
    const published = announcements.publishedAt;
    const rows = await ctx.db
      .select({ id: announcements.id, at: published })
      .from(announcements)
      .where(
        and(
          eq(announcements.classId, classId),
          eq(announcements.state, 'published'),
          type === 'announcements' ? eq(announcements.kind, 'notice') : undefined,
          type === 'homework' ? eq(announcements.kind, 'homework') : undefined,
          span ? and(gte(published, span.from), lt(published, span.to)) : undefined,
        ),
      );
    return rows.map((row) => ({ kind: 'announcement' as const, ...row }));
  };

  const found = (
    await Promise.all([
      type === 'leaders' ? entries(toLeadersIn(actor, classId)) : [],
      type === 'all' || type === 'diaries' ? entries([sharedIn(classId)]) : [],
      type === 'diaries' || type === 'leaders' ? [] : posts(),
    ])
  ).flat();
  found.sort((a, b) => (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0) || (a.id < b.id ? -1 : 1));
  return { items: found.map(({ kind, id }) => ({ kind, id })) };
}
