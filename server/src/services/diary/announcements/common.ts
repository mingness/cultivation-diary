/** Helpers shared by the announcement and reply services. */
import { eq } from 'drizzle-orm';
import { ErrorCode } from '@diary/shared';
import { announcementReads, announcements } from '../../../db/schema.js';
import type { AnnouncementFacts } from '../../../domain/authz/policy.js';
import { HttpError } from '../../../http-errors.js';
import type { Tx } from '../usage.js';

export type AnnouncementRow = typeof announcements.$inferSelect;

export const announcementNotFound = () =>
  new HttpError(404, ErrorCode.NotFound, 'No such announcement');

export function factsOf(
  row: Pick<AnnouncementRow, 'authorId' | 'state' | 'classId'>,
): AnnouncementFacts {
  return { authorId: row.authorId, published: row.state === 'published', classId: row.classId };
}

/** The announcement row, optionally locked for update; undefined when there is none. */
export async function loadRow(
  db: Pick<Tx, 'select'>,
  id: string,
  lock = false,
): Promise<AnnouncementRow | undefined> {
  const query = db.select().from(announcements).where(eq(announcements.id, id));
  const [row] = lock ? await query.for('update') : await query;
  return row;
}

/** Records that the user has read the announcement at `at` (the badge, "new" replies and the seen count). */
export async function markRead(
  db: Pick<Tx, 'insert'>,
  announcementId: string,
  userId: string,
  at: Date,
): Promise<void> {
  await db
    .insert(announcementReads)
    .values({ announcementId, userId, lastReadAt: at })
    .onConflictDoUpdate({
      target: [announcementReads.announcementId, announcementReads.userId],
      set: { lastReadAt: at },
    });
}
