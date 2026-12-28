/** Starting a session once someone has proved who they are: by password, by emailed code, or by joining a class (D55). */
import type { FastifyReply, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import { Palette, type LoginResponse, type SessionUser } from '@diary/shared';
import type { AppContext } from '../context.js';
import { users } from '../db/schema.js';
import { initialMfaState } from '../domain/auth/sessions.js';
import { accountRole } from '../domain/authz/roles.js';
import { setSessionCookie } from '../plugins/auth.js';
import { recordLogin, safely } from '../services/activity.js';
import { createSession, revokeSession } from '../services/sessions.js';
import type { UserRow } from '../services/users.js';

export function toSessionUser(user: UserRow): SessionUser {
  return {
    id: user.id,
    username: user.username,
    role: accountRole(user),
    highestRole: user.highestRole,
    isSysAdmin: user.isSysAdmin,
    fontSize: user.fontSize as SessionUser['fontSize'],
    theme: user.theme,
    // One that no longer exists falls back to the default rather than failing the sign-in.
    palette: Palette.catch('paper').parse(user.palette),
  };
}

/** Signs in someone whose password or code was right; an account with an authenticator still has its code to enter. */
export async function startSession(
  ctx: AppContext,
  request: FastifyRequest,
  reply: FastifyReply,
  user: UserRow,
  remember: boolean,
  updates: Partial<typeof users.$inferInsert> = {},
): Promise<LoginResponse> {
  // Signing in replaces any session this browser already had (prevents session fixation).
  if (request.auth) await revokeSession(ctx, request.auth.session.idHash);
  await ctx.db
    .update(users)
    // Someone who remembers their password after asking for help no longer needs it.
    .set({ ...updates, lastLoginAt: ctx.clock(), resetRequestedAt: null })
    .where(eq(users.id, user.id));

  const mfa = initialMfaState(accountRole(user), user.totpEnabledAt !== null, ctx.config.skipTotp);
  const kind = remember ? 'device' : 'browser';
  const { token, session } = await createSession(ctx, user, {
    kind,
    mfa,
    userAgent: request.headers['user-agent'],
  });
  setSessionCookie(reply, ctx, token, kind, accountRole(user), mfa);
  request.log.info({ event: 'login', userId: user.id, mfa }, 'login');
  await safely(request.log, () => recordLogin(ctx, user, session.deviceLabel));

  const { csrfToken } = session;
  if (mfa === 'pending') return { status: 'totp_required', csrfToken };
  if (mfa === 'enrolment_required') {
    return { status: 'totp_enrolment_required', user: toSessionUser(user), csrfToken };
  }
  return { status: 'ok', user: toSessionUser(user), csrfToken };
}
