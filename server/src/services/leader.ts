/**
 * Class admins' lists in Class (D42, docs/ARCHITECTURE.md §8.17): what they haven't read yet, and a month of
 * entries sent to leaders only. A leader reviews every submitted entry; a TA only those `taReaches` allows (D41).
 * Titles are plaintext by design (spec §3) and names come from profiles, so nothing here touches diary
 * content or the diary keyring.
 */
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { z } from 'zod';
import type { LeaderDocumentRow } from '@diary/shared';
import type { AppContext } from '../context.js';
import { documents } from '../db/schema.js';
import type { Actor } from '../domain/authz/policy.js';
import { ACTIVITY_RETENTION_MS } from '../jobs.js';
import { monthSpan } from './day.js';
import { peopleByIds } from './people.js';

type Row = z.infer<typeof LeaderDocumentRow>;

/**
 * The entries this class admin reviews: for a leader every submitted one; for a TA their own, homework
 * responses and the shared ones. The same rule as `documentView`/`taReaches` in domain/authz/policy.ts, in SQL; change them together.
 * Every list and count below goes through it.
 */
function reviewableBy(actor: Actor): SQL[] {
  const submitted = isNotNull(documents.firstSubmittedAt);
  if (actor.role === 'COURSE_LEADER') return [submitted];
  const reached = or(
    eq(documents.ownerId, actor.id),
    isNotNull(documents.homeworkId),
    inArray(documents.access, ['course', 'everyone']),
  );
  return reached ? [submitted, reached] : [submitted];
}

/**
 * The leader hasn't opened the entry since its last submission (the read audit, docs/ARCHITECTURE.md §9), and
 * didn't write it.
 */
const unreadBy = (leaderId: string): SQL => sql`(
  ${documents.ownerId} <> ${leaderId} AND NOT EXISTS (
    SELECT 1 FROM read_audit r
     WHERE r.document_id = ${documents.id} AND r.leader_id = ${leaderId}
       AND r.read_at >= ${documents.lastSubmittedAt}))`;

/** Rows with the per-leader comment facts, computed in the query (docs/FRONTEND.md §6.2). */
async function rows(
  ctx: AppContext,
  leaderId: string,
  where: SQL[],
  order: SQL[],
  page?: { limit: number; offset: number },
): Promise<Row[]> {
  const query = ctx.db
    .select({
      id: documents.id,
      title: documents.title,
      diaryDate: documents.diaryDate,
      ownerId: documents.ownerId,
      access: documents.access,
      firstSubmittedAt: documents.firstSubmittedAt,
      lastSubmittedAt: documents.lastSubmittedAt,
      myState: sql<'draft' | 'submitted' | null>`(
        SELECT c.state::text FROM comments c
         WHERE c.document_id = documents.id AND c.author_id = ${leaderId})`,
      othersCommented: sql<boolean>`EXISTS (
        SELECT 1 FROM comments c
         WHERE c.document_id = documents.id AND c.state = 'submitted'
           AND (c.author_id IS NULL OR c.author_id <> ${leaderId}))`,
      unread: sql<boolean>`${unreadBy(leaderId)}`,
    })
    .from(documents)
    .where(and(...where))
    .orderBy(...order);
  const found = await (page ? query.limit(page.limit).offset(page.offset) : query);
  const people = await peopleByIds(
    ctx,
    found.map((r) => r.ownerId),
  );
  return found.flatMap((r) => {
    const author = people.get(r.ownerId);
    if (!author || !r.firstSubmittedAt || !r.lastSubmittedAt) return [];
    return [
      {
        id: r.id,
        title: r.title,
        diaryDate: r.diaryDate,
        author,
        access: r.access,
        myCommentState: r.myState ?? 'none',
        otherLeaderCommented: r.othersCommented,
        unread: r.unread,
        postedAt: r.firstSubmittedAt.toISOString(),
        submittedAt: r.lastSubmittedAt.toISOString(),
      },
    ];
  });
}

async function count(ctx: AppContext, where: SQL[]): Promise<number> {
  const [result] = await ctx.db
    .select({ n: sql<number>`count(*)::int` })
    .from(documents)
    .where(and(...where));
  return result?.n ?? 0;
}

/**
 * 新: submitted entries this leader hasn't read since they were last submitted, newest first, paged. Only the
 * last 90 days count: the read audit is kept that long, so anything older would look unread for ever.
 */
export async function unreadDocuments(ctx: AppContext, actor: Actor, page: number, size: number) {
  const since = new Date(ctx.clock().getTime() - ACTIVITY_RETENTION_MS);
  const where = [...reviewableBy(actor), gte(documents.lastSubmittedAt, since), unreadBy(actor.id)];
  const [documentsFound, total] = await Promise.all([
    rows(ctx, actor.id, where, [desc(documents.lastSubmittedAt), asc(documents.id)], {
      limit: size,
      offset: (page - 1) * size,
    }),
    count(ctx, where),
  ]);
  return { documents: documentsFound, total, page, size };
}

/**
 * To leaders: the entries posted in a month of the reader's days (D45), sent to leaders and nobody else (not shared, not homework), last posted first; a
 * whole month is one page. A TA reaches none but their own (§7.1), and the app doesn't offer them the filter.
 */
export async function leadersOnlyInMonth(ctx: AppContext, actor: Actor, month: string) {
  const { from, to } = await monthSpan(ctx.db, actor.id, month);
  const found = await rows(
    ctx,
    actor.id,
    [
      ...reviewableBy(actor),
      eq(documents.access, 'private'),
      isNull(documents.homeworkId),
      gte(documents.firstSubmittedAt, from),
      lt(documents.firstSubmittedAt, to),
    ],
    [desc(documents.firstSubmittedAt), asc(documents.id)],
  );
  return { documents: found, total: found.length, page: 1, size: found.length };
}
