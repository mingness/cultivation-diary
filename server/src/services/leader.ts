/**
 * Class admins' lists in Class (D42, docs/ARCHITECTURE.md §8.17): what they haven't read yet, and a month of
 * entries sent to leaders only. A leader reviews every submitted entry; a TA only those `taReaches` allows (D41).
 * Titles are plaintext by design (spec §3) and names come from profiles, so nothing here touches diary
 * content or the diary keyring.
 */
import { and, asc, desc, gte, inArray, isNull, lt, sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import { EVERYONE_CLASS_ID, type LeaderDocumentRow } from '@diary/shared';
import type { AppContext } from '../context.js';
import { documents } from '../db/schema.js';
import { isAdminIn, roleIn, type Actor } from '../domain/authz/policy.js';
import { forbidden } from '../http-errors.js';
import { ACTIVITY_RETENTION_MS } from '../jobs.js';
import { classFor, placesOf } from './classes.js';
import { monthSpan } from './day.js';
import { peopleByIds } from './people.js';

type Row = z.infer<typeof LeaderDocumentRow>;

/** The entry is for one of these classes; false, never null, when it is for none (so it can be negated). */
const inOneOf = (ids: readonly string[]): SQL =>
  ids.length === 0 ? sql`false` : sql`coalesce(${inArray(documents.classId, [...ids])}, false)`;

/** Diary entries by someone in one of these classes, unless sent after it was archived (as `loadFacts` has it). */
const byMemberOf = (ids: readonly string[]): SQL =>
  ids.length === 0
    ? sql`false`
    : sql`(${documents.origin} = 'diary' AND EXISTS (
        SELECT 1 FROM class_members m JOIN classes c ON c.id = m.class_id
         WHERE (c.archived_at IS NULL OR c.archived_at > ${documents.firstSubmittedAt})
           AND m.user_id = ${documents.ownerId} AND m.class_id IN ${[...ids]}))`;

/**
 * The entries this class admin reviews: their own; what members of a class they lead sent; and in the classes
 * they run, shared entries and homework responses. The same rule as `documentView` in domain/authz/policy.ts,
 * in SQL; change them together. Every list and count below goes through it.
 */
function reviewableBy(actor: Actor): SQL {
  const leads = placesOf(actor).filter((id) => roleIn(actor, id) === 'leader');
  const runs = placesOf(actor).filter((id) => isAdminIn(actor, id));
  return sql`(${documents.firstSubmittedAt} IS NOT NULL AND (
    ${documents.ownerId} = ${actor.id}
    OR ${byMemberOf(leads.filter((id) => id !== EVERYONE_CLASS_ID))}
    OR (${documents.origin} <> 'diary' AND ${inOneOf(leads)})
    OR (${inOneOf(runs)}
        AND (${documents.homeworkId} IS NOT NULL OR ${documents.access} IN ('course', 'everyone')))))`;
}

/** The Diary entries a class's members sent to their leaders, unless another of the actor's tabs shows them. */
const sentToLeadersOf = (actor: Actor, classId: string): SQL =>
  sql`(${byMemberOf(classId === EVERYONE_CLASS_ID ? [] : [classId])}
    AND (${documents.access} = 'private' OR NOT ${inOneOf(placesOf(actor))}))`;

/** The class a list is for, which the actor must run (D53). */
export async function runClass(ctx: AppContext, actor: Actor, asked?: string): Promise<string> {
  const classId = await classFor(ctx.db, actor.id, asked);
  if (!isAdminIn(actor, classId)) throw forbidden();
  return classId;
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
export async function unreadDocuments(
  ctx: AppContext,
  actor: Actor,
  page: number,
  size: number,
  asked?: string,
) {
  const classId = await runClass(ctx, actor, asked);
  const since = new Date(ctx.clock().getTime() - ACTIVITY_RETENTION_MS);
  const where = [
    reviewableBy(actor),
    sql`(${documents.classId} = ${classId} OR ${sentToLeadersOf(actor, classId)})`,
    gte(documents.lastSubmittedAt, since),
    unreadBy(actor.id),
  ];
  const [documentsFound, total] = await Promise.all([
    rows(ctx, actor.id, where, [desc(documents.lastSubmittedAt), asc(documents.id)], {
      limit: size,
      offset: (page - 1) * size,
    }),
    count(ctx, where),
  ]);
  return { documents: documentsFound, total, page, size };
}

/** What To leaders holds in one class, whatever the month. */
export const toLeadersIn = (actor: Actor, classId: string): SQL[] => [
  reviewableBy(actor),
  sql`((${documents.classId} = ${classId} AND ${documents.access} = 'private')
    OR ${sentToLeadersOf(actor, classId)})`,
  isNull(documents.homeworkId),
];

/**
 * To leaders: the entries posted in a month of the reader's days (D45), sent to leaders and nobody else (not shared, not homework), last posted first; a
 * whole month is one page. A TA reaches none but their own (§7.1), and the app doesn't offer them the filter.
 */
export async function leadersOnlyInMonth(
  ctx: AppContext,
  actor: Actor,
  month: string,
  asked?: string,
) {
  const classId = await runClass(ctx, actor, asked);
  const { from, to } = await monthSpan(ctx.db, actor.id, month);
  const found = await rows(
    ctx,
    actor.id,
    [
      ...toLeadersIn(actor, classId),
      gte(documents.firstSubmittedAt, from),
      lt(documents.firstSubmittedAt, to),
    ],
    [desc(documents.firstSubmittedAt), asc(documents.id)],
  );
  return { documents: found, total: found.length, page: 1, size: found.length };
}
