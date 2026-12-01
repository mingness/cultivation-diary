/**
 * Records the activity a write reports once it has committed, including a daily warning level it reached. A
 * refused write is recorded as `limit_reached` (which flags the account when it was a daily cap, spec §5.5),
 * and the refusal still reaches the client.
 */
import type { FastifyBaseLogger } from 'fastify';
import type { ActivityKind } from '@diary/shared';
import type { AppContext } from '../context.js';
import { recordActivity, safely, type ActivitySubject } from '../services/activity.js';
import { LimitReachedError, type Elevated } from '../services/diary/usage.js';

export async function tracked<
  T extends { readonly activity: ActivityKind | null; readonly elevated: Elevated | null },
>(
  ctx: AppContext,
  log: FastifyBaseLogger,
  user: ActivitySubject,
  write: () => Promise<T>,
): Promise<T> {
  try {
    const result = await write();
    const kind = result.activity;
    if (kind) await safely(log, () => recordActivity(ctx, user, kind));
    const { elevated } = result;
    if (elevated) {
      await safely(log, () =>
        recordActivity(ctx, user, 'elevated_activity', {
          usage: elevated.usage,
          count: elevated.count,
        }),
      );
    }
    return result;
  } catch (err) {
    if (err instanceof LimitReachedError) {
      await safely(log, () => recordActivity(ctx, user, 'limit_reached', { limit: err.limit }));
    }
    throw err;
  }
}
