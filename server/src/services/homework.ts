/**
 * Homework outside the diary content (D41, docs/ARCHITECTURE.md §8.16): the prompts still waiting for a
 * student in Class's To do (D42), hiding one from that list, and for class admins who has responded. Titles are plaintext (like entry titles), so nothing here touches
 * diary content or the diary keyring.
 */
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { ErrorCode, type HomeworkResponses, type OpenHomeworkList } from '@diary/shared';
import type { AppContext } from '../context.js';
import { announcements, documents, homeworkReviews, homeworkUnpins, users } from '../db/schema.js';
import { HttpError } from '../http-errors.js';
import { todayOf } from './day.js';
import { peopleByIds } from './people.js';

const isHomework = and(eq(announcements.kind, 'homework'), eq(announcements.state, 'published'));

/** How long a prompt without a due date stays in To do (D48). */
export const UNDATED_HOMEWORK_OPEN_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * What's still coming (D48): published prompts the user hasn't sent a response to and hasn't hidden, due today
 * or later in the user's day, or posted in the last two weeks if they have no due date; newest first. Older
 * ones stay in the class stream, where a late answer is still welcome, so a new student doesn't start with
 * the class's whole history. A class admin's own prompts are never theirs to do. A started response comes
 * back as `draftId`.
 */
export async function openHomework(ctx: AppContext, userId: string): Promise<OpenHomeworkList> {
  const { day } = await todayOf(ctx, ctx.db, userId);
  const undatedSince = new Date(ctx.clock().getTime() - UNDATED_HOMEWORK_OPEN_MS);
  const rows = await ctx.db
    .select({
      id: announcements.id,
      title: announcements.title,
      dueOn: announcements.dueOn,
      publishedAt: announcements.publishedAt,
      draftId: sql<string | null>`(
        SELECT d.id FROM documents d
         WHERE d.owner_id = ${userId} AND d.homework_id = "announcements"."id")`,
    })
    .from(announcements)
    .where(
      and(
        isHomework,
        sql`(${announcements.dueOn} >= ${day}
             OR (${announcements.dueOn} IS NULL AND ${announcements.publishedAt} >= ${undatedSince}))`,
        sql`${announcements.authorId} IS DISTINCT FROM ${userId}`,
        sql`NOT EXISTS (
          SELECT 1 FROM documents d
           WHERE d.owner_id = ${userId} AND d.homework_id = "announcements"."id"
             AND d.first_submitted_at IS NOT NULL)`,
        sql`NOT EXISTS (
          SELECT 1 FROM homework_unpins u
           WHERE u.user_id = ${userId} AND u.announcement_id = "announcements"."id")`,
      ),
    )
    .orderBy(desc(announcements.publishedAt), desc(announcements.id));
  return {
    homework: rows.flatMap((r) =>
      r.publishedAt ? [{ ...r, publishedAt: r.publishedAt.toISOString() }] : [],
    ),
  };
}

/** Hides a prompt from the user's To do (it goes back to its place in Class); 404 if it isn't published homework. */
export async function unpinHomework(ctx: AppContext, userId: string, id: string): Promise<void> {
  const [prompt] = await ctx.db
    .select({ id: announcements.id })
    .from(announcements)
    .where(and(eq(announcements.id, id), isHomework));
  if (!prompt) throw new HttpError(404, ErrorCode.NotFound, 'No such homework');
  await ctx.db
    .insert(homeworkUnpins)
    .values({ announcementId: id, userId, createdAt: ctx.clock() })
    .onConflictDoNothing();
}

/**
 * Who has responded to a prompt (class admins only; the route checks): every student, plus anyone else who
 * sent a response, in username order. Drafts count as not sent and their IDs stay hidden. A response is
 * reviewed once a class admin opened the version last sent, and `reviewers` names them.
 */
export async function homeworkResponses(ctx: AppContext, id: string): Promise<HomeworkResponses> {
  const [prompt] = await ctx.db
    .select({ id: announcements.id })
    .from(announcements)
    .where(and(eq(announcements.id, id), isHomework));
  if (!prompt) throw new HttpError(404, ErrorCode.NotFound, 'No such homework');

  const sent = await ctx.db
    .select({
      id: documents.id,
      ownerId: documents.ownerId,
      lastSubmittedAt: documents.lastSubmittedAt,
    })
    .from(documents)
    .where(and(eq(documents.homeworkId, id), sql`${documents.firstSubmittedAt} IS NOT NULL`));
  const reviews = sent.length
    ? await ctx.db
        .select({
          documentId: homeworkReviews.documentId,
          reviewerId: homeworkReviews.reviewerId,
          readAt: homeworkReviews.readAt,
        })
        .from(homeworkReviews)
        .where(
          inArray(
            homeworkReviews.documentId,
            sent.map((d) => d.id),
          ),
        )
    : [];
  const students = await ctx.db
    .select({ id: users.id })
    .from(users)
    // A deleted account (D47) is no longer one of the class; what it sent is still listed below.
    .where(and(eq(users.role, 'NORMAL_USER'), isNull(users.deletedAt)));
  const people = await peopleByIds(ctx, [
    ...students.map((u) => u.id),
    ...sent.map((d) => d.ownerId),
    ...reviews.map((r) => r.reviewerId),
  ]);
  const byOwner = new Map(sent.map((d) => [d.ownerId, d]));
  const who = [...new Set([...students.map((u) => u.id), ...sent.map((d) => d.ownerId)])]
    .flatMap((userId) => {
      const person = people.get(userId);
      return person ? [person] : [];
    })
    .sort((a, b) => a.username.localeCompare(b.username));
  return {
    responses: who.map((person) => {
      const response = byOwner.get(person.id);
      if (!response?.lastSubmittedAt) {
        return { person, state: 'not_sent' as const, documentId: null, reviewers: [] };
      }
      const since = response.lastSubmittedAt;
      const reviewers = reviews
        .filter((r) => r.documentId === response.id && r.readAt >= since)
        .flatMap((r) => {
          const reviewer = people.get(r.reviewerId);
          return reviewer ? [reviewer.name] : [];
        });
      return {
        person,
        state: reviewers.length > 0 ? ('reviewed' as const) : ('sent' as const),
        documentId: response.id,
        reviewers,
      };
    }),
  };
}
