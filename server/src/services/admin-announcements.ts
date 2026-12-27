/**
 * SYS_ADMIN announcement management (spec §6.5.2): metadata only, for removing a departed leader's or a
 * mistaken post. This module reads plaintext columns (title, author, state, times) and never ciphertext; it
 * can't import the diary module (lint-enforced).
 */
import { count, desc, eq, sql } from 'drizzle-orm';
import { ErrorCode } from '@diary/shared';
import type { AppContext } from '../context.js';
import { announcements, classes, users } from '../db/schema.js';
import { HttpError } from '../http-errors.js';
import { peopleByIds } from './people.js';

export async function listAnnouncementMetadata(
  ctx: AppContext,
  query: { page: number; size: number },
) {
  const [{ total } = { total: 0 }] = await ctx.db.select({ total: count() }).from(announcements);
  const rows = await ctx.db
    .select({
      id: announcements.id,
      title: announcements.title,
      className: classes.name,
      authorId: announcements.authorId,
      authorUsername: users.username,
      state: announcements.state,
      kind: announcements.kind,
      pinned: announcements.pinned,
      publishedAt: announcements.publishedAt,
      replyCount: sql<number>`(
        SELECT count(*)::int FROM announcement_replies r WHERE r.announcement_id = "announcements"."id")`,
      createdAt: announcements.createdAt,
      updatedAt: announcements.updatedAt,
    })
    .from(announcements)
    .innerJoin(classes, eq(classes.id, announcements.classId))
    .leftJoin(users, eq(users.id, announcements.authorId))
    .orderBy(desc(announcements.createdAt), desc(announcements.id))
    .limit(query.size)
    .offset((query.page - 1) * query.size);
  const people = await peopleByIds(
    ctx,
    rows.flatMap((r) => r.authorId ?? []),
  );
  return {
    announcements: rows.map(({ authorId, ...r }) => ({
      ...r,
      authorName: (authorId && people.get(authorId)?.name) || r.authorUsername,
      publishedAt: r.publishedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    })),
    total,
    page: query.page,
    size: query.size,
  };
}

/** Deletes an announcement at once, with its replies. Daily usage is not refunded. */
export async function deleteAnnouncementAsAdmin(ctx: AppContext, id: string): Promise<void> {
  const deleted = await ctx.db
    .delete(announcements)
    .where(eq(announcements.id, id))
    .returning({ id: announcements.id });
  if (deleted.length === 0) throw new HttpError(404, ErrorCode.NotFound, 'No such announcement');
}
