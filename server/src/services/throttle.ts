/**
 * Limits on attempts per account, address or user (engineering standards §12.4), complementing the per-IP rate
 * limits: after `max` within `windowMs`, the key is refused until the oldest attempt leaves the window.
 *
 * Kept in the database: a serverless copy of the server stops when idle and several may run at once (D57), so counts
 * in memory would be forgotten or multiplied.
 */
import { createHmac } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { AppContext } from '../context.js';
import type { Db } from '../db/client.js';
import { throttleHits } from '../db/schema.js';

export interface ThrottleOptions {
  /** Keeps this throttle's keys apart from the others'. Changing it forgets what was counted. */
  readonly scope: string;
  readonly max: number;
  readonly windowMs: number;
}

/** The database, or a transaction on it. */
type Executor = Pick<Db, 'insert' | 'select' | 'delete'>;

export class Throttle {
  constructor(
    private readonly ctx: Pick<AppContext, 'config' | 'db' | 'clock'>,
    private readonly options: ThrottleOptions,
  ) {}

  /** Never the key itself: a mistyped username is often a password, and must not be stored. */
  private hash(key: string): Buffer {
    return createHmac('sha256', this.ctx.config.sessionSecret)
      .update(`throttle:${this.options.scope}:${key}`)
      .digest();
  }

  private cutoff(): string {
    return new Date(this.ctx.clock().getTime() - this.options.windowMs).toISOString();
  }

  /**
   * Counts an attempt and says whether it may go ahead; a refused one isn't counted. One statement, so simultaneous
   * attempts can't slip past the limit together. Call it before checking a secret, then `reset` if it was right.
   * `max` replaces the usual limit for a key that has its own; `on` counts inside a transaction.
   */
  async take(key: string, max = this.options.max, on: Executor = this.ctx.db): Promise<boolean> {
    const now = this.ctx.clock();
    const expiresAt = new Date(now.getTime() + this.options.windowMs);
    const recent = sql`ARRAY(SELECT h FROM unnest(${throttleHits.hits}) AS h WHERE h > ${this.cutoff()}::timestamptz)`;
    const rows = await on
      .insert(throttleHits)
      .values({ keyHash: this.hash(key), hits: [now], expiresAt })
      .onConflictDoUpdate({
        target: throttleHits.keyHash,
        set: { hits: sql`${recent} || ${now.toISOString()}::timestamptz`, expiresAt },
        setWhere: sql`cardinality(${recent}) < ${max}`,
      })
      .returning({ keyHash: throttleHits.keyHash });
    return rows.length > 0;
  }

  /** Whether `take` would refuse, without counting anything. */
  async isBlocked(key: string): Promise<boolean> {
    const [row] = await this.ctx.db
      .select({
        recent: sql<number>`(SELECT count(*)::int FROM unnest(${throttleHits.hits}) AS h WHERE h > ${this.cutoff()}::timestamptz)`,
      })
      .from(throttleHits)
      .where(eq(throttleHits.keyHash, this.hash(key)));
    return (row?.recent ?? 0) >= this.options.max;
  }

  async reset(key: string): Promise<void> {
    await this.ctx.db.delete(throttleHits).where(eq(throttleHits.keyHash, this.hash(key)));
  }
}
