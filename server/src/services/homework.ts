/**
 * The student's side of homework (D41, docs/ARCHITECTURE.md §8.16): the prompts still waiting for them in My
 * notes, and taking one off that list. Titles are plaintext (like entry titles), so nothing here touches
 * diary content or the diary keyring.
 */
import { and, desc, eq, sql } from 'drizzle-orm';
import { ErrorCode, type OpenHomeworkList } from '@diary/shared';
import type { AppContext } from '../context.js';
import { announcements, homeworkUnpins } from '../db/schema.js';
import { HttpError } from '../http-errors.js';

const isHomework = and(eq(announcements.kind, 'homework'), eq(announcements.state, 'published'));

/**
 * Published prompts the user hasn't sent a response to and hasn't unpinned, newest first, due date or not:
 * a late answer is still welcome. A started response comes back as `draftId`.
 */
export async function openHomework(ctx: AppContext, userId: string): Promise<OpenHomeworkList> {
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

/** Takes a prompt off the user's own list (it stays in Class); 404 if it isn't published homework. */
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
