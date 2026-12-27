/**
 * Display names for lists that show other people (leader screens, comment authors). Names live in the
 * encrypted profile, so each one is decrypted here; the app is small enough that doing so per request is fine.
 * Profile photos are only flagged here (`hasPhoto`) and fetched one by one (`photoOf`), so lists stay small.
 */
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { AppContext } from '../context.js';
import { users } from '../db/schema.js';
import { searchMatcher } from '../domain/admin/search.js';
import { displayName, openProfile } from './profiles.js';

export interface Person {
  readonly id: string;
  readonly username: string;
  /** "family given", or the username when no name is set. */
  readonly name: string;
  /** '' when they haven't given one (D56). No secret: anyone may see it, like the name. */
  readonly city: string;
  /**
   * For a class admin (COURSE_LEADER or TA), their place among the class admins in the order the accounts were
   * made (0, 1, …), which the app turns into their own colour; null for everyone else. Numbering rather than hashing the ID
   * keeps a handful of leaders from sharing a colour.
   */
  readonly leaderColour: number | null;
  /** A TA (D41), so the app says "TA" rather than "Leader" beside their colour. */
  readonly ta: boolean;
  /**
   * A deleted account (D47): shown greyed, with Former. People are shown as they are now, so a deleted account
   * has no leader's colour or badge, whatever it was when it wrote.
   */
  readonly former: boolean;
  /** Has a profile photo to show beside their name (`photoOf`); never for a deleted account. */
  readonly hasPhoto: boolean;
}

const columns = {
  id: users.id,
  username: users.username,
  profileCt: users.profileCt,
  profileNonce: users.profileNonce,
  profileDekWrapped: users.profileDekWrapped,
  deletedAt: users.deletedAt,
};

function toPerson(
  ctx: AppContext,
  leaders: ReadonlyMap<string, ClassAdmin>,
  row: { id: string; username: string; deletedAt: Date | null } & Parameters<typeof openProfile>[2],
): Person {
  const profile = openProfile(ctx.config.profileKeyring, row.id, row);
  return {
    id: row.id,
    username: row.username,
    leaderColour: leaders.get(row.id)?.colour ?? null,
    ta: leaders.get(row.id)?.ta ?? false,
    name: displayName(profile, row.username),
    city: profile.city,
    former: row.deletedAt !== null,
    hasPhoto: profile.photo !== null && row.deletedAt === null,
  };
}

/**
 * A person's profile photo as JPEG bytes, for the avatar beside their name; null without one, and for a deleted
 * account (D47), which shows as greyed initials.
 */
export async function photoOf(ctx: AppContext, userId: string): Promise<Buffer | null> {
  const [row] = await ctx.db.select(columns).from(users).where(eq(users.id, userId));
  if (!row || row.deletedAt !== null) return null;
  const photo = openProfile(ctx.config.profileKeyring, row.id, row).photo;
  // ProfilePhoto guarantees a base64 JPEG data URL.
  return photo ? Buffer.from(photo.slice(photo.indexOf(',') + 1), 'base64') : null;
}

interface ClassAdmin {
  readonly colour: number;
  readonly ta: boolean;
}

/**
 * Every current class admin's colour number and whether they're a TA, by user ID (see `Person`). A deleted
 * account (D47) is no class admin any more.
 */
async function leaderColours(ctx: AppContext): Promise<Map<string, ClassAdmin>> {
  const rows = await ctx.db
    .select({ id: users.id, role: users.highestRole })
    .from(users)
    .where(
      and(
        inArray(users.highestRole, ['TA', 'COURSE_LEADER']),
        eq(users.isSysAdmin, false),
        isNull(users.deletedAt),
      ),
    )
    .orderBy(asc(users.createdAt), asc(users.id));
  return new Map(rows.map((r, i) => [r.id, { colour: i, ta: r.role === 'TA' }]));
}

/** One user's colour number, or null if they aren't a class admin. */
export async function leaderColourOf(ctx: AppContext, userId: string): Promise<number | null> {
  return (await leaderColours(ctx)).get(userId)?.colour ?? null;
}

/** The people with these IDs, keyed by ID, deleted accounts included (marked `former`, D47). */
export async function peopleByIds(
  ctx: AppContext,
  ids: Iterable<string>,
): Promise<Map<string, Person>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const [rows, leaders] = await Promise.all([
    ctx.db.select(columns).from(users).where(inArray(users.id, unique)),
    leaderColours(ctx),
  ]);
  return new Map(rows.map((r) => [r.id, toPerson(ctx, leaders, r)]));
}

/**
 * The IDs of everyone whose name, username or email matches a SYS_ADMIN's search, deleted accounts included.
 * Every profile is opened, because names are encrypted; the app is small enough for that.
 */
export async function idsMatching(ctx: AppContext, typed: string): Promise<string[]> {
  const matches = searchMatcher(typed);
  const rows = await ctx.db.select({ ...columns, email: users.email }).from(users);
  return rows
    .filter((row) => {
      const { name } = openProfile(ctx.config.profileKeyring, row.id, row);
      return [name, row.username, row.email ?? ''].some((value) => value !== '' && matches(value));
    })
    .map((row) => row.id);
}
