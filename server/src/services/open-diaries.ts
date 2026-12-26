/**
 * The 開放日記 list (spec §5.3, §6.1): entries their authors chose to share. Titles are plaintext by design (spec §3) and names come from profiles, so this never touches diary
 * content; each entry's content is read through `GET /api/documents/:id`, which checks access again.
 */
import { and, asc, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import type { AppContext } from '../context.js';
import { documents } from '../db/schema.js';
import { monthSpan } from './day.js';
import { peopleByIds } from './people.js';

// Everyone is in the one class for now, so both levels reach every reader (sharedWithReader).
const shared = inArray(documents.access, ['course', 'everyone']);

/**
 * Shared entries posted in the month of the reader's days (D45), or every shared response to one homework prompt (D41), last posted
 * first, with their submitted-comment counts. Never ordered by diary date: that is each writer's own day
 * (D45), so across time zones it isn't the order things were posted in.
 */
export async function listOpen(
  ctx: AppContext,
  readerId: string,
  query: { month?: string | undefined; homework?: string | undefined },
) {
  const which = query.homework
    ? eq(documents.homeworkId, query.homework)
    : await (async () => {
        const { from, to } = await monthSpan(ctx.db, readerId, query.month ?? '');
        return and(gte(documents.firstSubmittedAt, from), lt(documents.firstSubmittedAt, to));
      })();
  const rows = await ctx.db
    .select({
      id: documents.id,
      title: documents.title,
      diaryDate: documents.diaryDate,
      firstSubmittedAt: documents.firstSubmittedAt,
      ownerId: documents.ownerId,
      commentCount: sql<number>`(
        SELECT count(*)::int FROM comments c
         WHERE c.document_id = documents.id AND c.state = 'submitted')`,
    })
    .from(documents)
    .where(and(shared, which))
    .orderBy(desc(documents.firstSubmittedAt), asc(documents.id));
  const people = await peopleByIds(
    ctx,
    rows.map((r) => r.ownerId),
  );
  return {
    documents: rows.flatMap(({ ownerId, firstSubmittedAt, ...r }) => {
      const author = people.get(ownerId);
      // Only a submitted entry can be shared (a database check), so the date is always there.
      return author && firstSubmittedAt
        ? [{ ...r, postedAt: firstSubmittedAt.toISOString(), author }]
        : [];
    }),
  };
}
