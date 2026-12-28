/** What follows making someone a sign-in code, whichever admin made it. */
import type { FastifyRequest } from 'fastify';
import type { AppContext } from '../context.js';
import type { FailureThrottle } from '../domain/auth/throttle.js';
import { authOf } from '../plugins/auth.js';
import { recordActivity, safely } from '../services/activity.js';
import type { UserRow } from '../services/users.js';

/** Records who made it, and lets the person in at once: they have often just used up their tries at the password. */
export async function codeIssued(
  ctx: AppContext,
  request: FastifyRequest,
  passwordThrottle: FailureThrottle,
  user: UserRow,
): Promise<void> {
  const by = authOf(request).user;
  passwordThrottle.reset(user.username.toLowerCase());
  await safely(request.log, () =>
    recordActivity(ctx, user, 'code_issued', { byUser: by.username }),
  );
  request.log.info(
    { event: 'code_issued', actorId: by.id, userId: user.id },
    'sign-in code issued',
  );
}
