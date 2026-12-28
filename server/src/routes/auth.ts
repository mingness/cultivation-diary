/**
 * Login (password or emailed code), logout and forgot-password (spec §4.1, §4.3).
 *
 * Failed logins say the same thing, and take the same time, whether the username is unknown, the password is
 * wrong or the account is locked pending a reset, so the form can't be used to discover accounts.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { eq } from 'drizzle-orm';
import {
  CaptchaResponse,
  EmailCodeLogin,
  EmailCodeRequest,
  EmailCodeResend,
  EmailCodeSent,
  ErrorCode,
  ForgotPasswordRequest,
  LoginRequest,
  LoginResponse,
  OkResponse,
  Palette,
  sysAdminPasswordProblem,
  TotpCode,
  type SessionUser,
} from '@diary/shared';
import type { AppContext } from '../context.js';
import { users } from '../db/schema.js';
import {
  hashPassword,
  needsRehash,
  verifyAgainstDummy,
  verifyPassword,
} from '../domain/auth/passwords.js';
import { accountRole } from '../domain/authz/roles.js';
import { initialMfaState } from '../domain/auth/sessions.js';
import type { FailureThrottle } from '../domain/auth/throttle.js';
import { checkTotp } from '../domain/auth/totp.js';
import { captchaFailed, HttpError, invalidCredentials, rateLimited } from '../http-errors.js';
import { authOf, clearSessionCookie, requireAuth, setSessionCookie } from '../plugins/auth.js';
import { recordActivity, recordLogin, safely } from '../services/activity.js';
import { consumeCaptcha, issueCaptcha } from '../services/captchas.js';
import {
  requestSignInCode,
  resendSignInCode,
  useSignInCode,
  type CodeThrottles,
} from '../services/email-codes.js';
import { openTotpSecret } from '../services/profiles.js';
import { passwordOwner } from '../services/admin-passwords.js';
import {
  createSession,
  revokeSession,
  revokeUserSessions,
  setSessionMfa,
} from '../services/sessions.js';
import { findUserByLogin, type UserRow } from '../services/users.js';

export interface RateLimit {
  readonly max: number;
  readonly timeWindow: string;
}

export interface AuthLimits {
  readonly captcha: RateLimit;
  readonly login: RateLimit;
  readonly totp: RateLimit;
  readonly forgotPassword: RateLimit;
  /** Asking for an emailed code; `CodeThrottles` adds the hourly limit and the ones per address. */
  readonly emailCode: RateLimit;
}

/** Per-IP limits; the per-account throttles below are the main defence against password guessing. */
export const DEFAULT_AUTH_LIMITS: AuthLimits = {
  captcha: { max: 60, timeWindow: '1 minute' },
  login: { max: 20, timeWindow: '1 minute' },
  totp: { max: 20, timeWindow: '1 minute' },
  forgotPassword: { max: 5, timeWindow: '1 hour' },
  emailCode: { max: 10, timeWindow: '1 minute' },
};

export interface AuthThrottles {
  /** Wrong passwords per username. */
  readonly password: FailureThrottle;
  /** Wrong authenticator codes per user; on reaching the limit the half-open session is ended. */
  readonly totp: FailureThrottle;
  /** Emailed codes: how often they are asked for, and wrong ones. */
  readonly codes: CodeThrottles;
}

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

const AUTH_TAG = ['auth'];

export function authRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  limits: AuthLimits,
  throttles: AuthThrottles,
): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();

  /** Signs in someone whose password or code was right; an account with an authenticator still has its code to enter. */
  async function startSession(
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
      .set({ ...updates, lastLoginAt: ctx.clock() })
      .where(eq(users.id, user.id));

    const mfa = initialMfaState(
      accountRole(user),
      user.totpEnabledAt !== null,
      ctx.config.skipTotp,
    );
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

  routes.get(
    '/api/auth/captcha',
    {
      config: { rateLimit: limits.captcha },
      schema: {
        tags: AUTH_TAG,
        summary:
          'A new verification image. The answer is never sent; each one can be checked once.',
        response: { 200: CaptchaResponse },
      },
    },
    async (_request, reply) => {
      reply.header('cache-control', 'no-store');
      return issueCaptcha(ctx);
    },
  );

  routes.post(
    '/api/auth/login',
    {
      config: { rateLimit: limits.login },
      schema: {
        tags: AUTH_TAG,
        summary: 'Sign in with email or username, password and the CAPTCHA answer',
        body: LoginRequest,
        response: { 200: LoginResponse },
      },
    },
    async (request, reply) => {
      const { username, password, captchaId, captchaAnswer, remember } = request.body;
      if (!(await consumeCaptcha(ctx, captchaId, captchaAnswer))) throw captchaFailed();

      const user = await findUserByLogin(ctx, username);
      // One count per account, whichever of its names is typed.
      const throttleKey = (user?.username ?? username.trim()).toLowerCase();
      // Failed attempts are recorded for real accounts only: a mistyped username is often a password typed
      // into the wrong box, and must never be stored.
      const recordFailure = (reason: string) =>
        user
          ? safely(request.log, () => recordActivity(ctx, user, 'login_failed', { reason }))
          : Promise.resolve();

      if (throttles.password.isBlocked(throttleKey)) {
        await recordFailure('throttled');
        throw rateLimited();
      }
      const passwordOk = user
        ? await verifyPassword(user.passwordHash, password)
        : await verifyAgainstDummy(password);
      if (!user || !passwordOk || user.resetPending) {
        throttles.password.recordFailure(throttleKey);
        request.log.info({ event: 'login_failed' }, 'login failed');
        await recordFailure(passwordOk ? 'locked' : 'password');
        throw invalidCredentials();
      }
      throttles.password.reset(throttleKey);

      const updates: Partial<typeof users.$inferInsert> = {};
      if (user.passwordHash && needsRehash(user.passwordHash))
        updates.passwordHash = await hashPassword(password);
      // Only now can an older password be checked (D51); the app then reminds them to change it.
      if (user.isSysAdmin) {
        updates.passwordOutdated =
          sysAdminPasswordProblem(password, passwordOwner(ctx, user)) !== null;
      }
      return startSession(request, reply, user, remember, updates);
    },
  );

  routes.post(
    '/api/auth/email-code',
    {
      config: { rateLimit: limits.emailCode },
      schema: {
        tags: AUTH_TAG,
        summary:
          'Email a sign-in code (spec §4.1). Answers the same whether or not the email can sign in; SYS_ADMINs use their password.',
        body: EmailCodeRequest,
        response: { 200: EmailCodeSent },
      },
    },
    async (request) => {
      const { captchaId, captchaAnswer, email, lang } = request.body;
      if (!(await consumeCaptcha(ctx, captchaId, captchaAnswer))) throw captchaFailed();
      const { ip, log } = request;
      return requestSignInCode(ctx, throttles.codes, { email, lang, ip, log });
    },
  );

  routes.post(
    '/api/auth/email-code/resend',
    {
      config: { rateLimit: limits.emailCode },
      schema: {
        tags: AUTH_TAG,
        summary: 'Email another sign-in code to the same address, without a new CAPTCHA',
        body: EmailCodeResend,
        response: { 200: EmailCodeSent },
      },
    },
    async (request) => {
      const { id, email, lang } = request.body;
      const { ip, log } = request;
      return resendSignInCode(ctx, throttles.codes, id, { email, lang, ip, log });
    },
  );

  routes.post(
    '/api/auth/email-code/login',
    {
      config: { rateLimit: limits.login },
      schema: {
        tags: AUTH_TAG,
        summary: 'Sign in with an emailed code',
        body: EmailCodeLogin,
        response: { 200: LoginResponse },
      },
    },
    async (request, reply) => {
      const user = await useSignInCode(ctx, throttles.codes, request.body, (account) =>
        safely(request.log, () => recordActivity(ctx, account, 'login_failed', { reason: 'code' })),
      );
      return startSession(request, reply, user, request.body.remember);
    },
  );

  routes.post(
    '/api/auth/totp',
    {
      config: { rateLimit: limits.totp },
      onRequest: requireAuth({ allowMfa: ['pending'] }),
      schema: {
        tags: AUTH_TAG,
        summary: 'Second login step: the 6-digit authenticator code',
        body: TotpCode,
        response: { 200: LoginResponse },
      },
    },
    async (request, reply) => {
      const { session, user } = authOf(request);
      if (session.mfa !== 'pending' || !user.totpSecretCt || !user.totpSecretNonce) {
        throw new HttpError(409, ErrorCode.InvalidTransition, 'No authenticator code is expected');
      }
      const key = user.id;
      if (throttles.totp.isBlocked(key)) {
        await revokeSession(ctx, session.idHash);
        clearSessionCookie(reply, ctx);
        throw rateLimited();
      }
      const secret = openTotpSecret(ctx.config.profileKeyring, user.id, user.profileDekWrapped, {
        totpSecretCt: user.totpSecretCt,
        totpSecretNonce: user.totpSecretNonce,
      });
      const check = checkTotp(secret, request.body.code, ctx.clock(), user.totpLastStep);
      if (!check.ok) {
        throttles.totp.recordFailure(key);
        await safely(request.log, () =>
          recordActivity(ctx, user, 'login_failed', { reason: 'totp' }),
        );
        request.log.info({ event: 'totp_failed', userId: user.id }, 'authenticator code rejected');
        throw new HttpError(401, ErrorCode.TotpInvalid, 'Wrong or reused authenticator code');
      }
      throttles.totp.reset(key);
      await ctx.db.update(users).set({ totpLastStep: check.step }).where(eq(users.id, user.id));
      const updated = await setSessionMfa(ctx, session, user, 'verified');
      return { status: 'ok' as const, user: toSessionUser(user), csrfToken: updated.csrfToken };
    },
  );

  routes.post(
    '/api/auth/logout',
    {
      onRequest: requireAuth({ allowMfa: ['pending', 'enrolment_required'] }),
      schema: { tags: AUTH_TAG, summary: 'Sign out this session', response: { 200: OkResponse } },
    },
    async (request, reply) => {
      await revokeSession(ctx, authOf(request).session.idHash);
      clearSessionCookie(reply, ctx);
      return { ok: true as const };
    },
  );

  routes.post(
    '/api/auth/forgot-password',
    {
      config: { rateLimit: limits.forgotPassword },
      schema: {
        tags: AUTH_TAG,
        summary:
          'Lock the account until a SYS_ADMIN sets a new password (spec §4.3). Always answers ok, whether or not the user exists.',
        body: ForgotPasswordRequest,
        response: { 200: OkResponse },
      },
    },
    async (request) => {
      const { captchaId, captchaAnswer, username } = request.body;
      if (!(await consumeCaptcha(ctx, captchaId, captchaAnswer))) throw captchaFailed();
      const user = await findUserByLogin(ctx, username);
      // SYS_ADMIN accounts can't be locked from the public form: anyone could lock every admin out. A locked-out
      // admin is reset by another admin or with the server's command-line tool.
      if (user && !user.isSysAdmin && !user.resetPending) {
        await ctx.db
          .update(users)
          .set({ resetPending: true, updatedAt: ctx.clock() })
          .where(eq(users.id, user.id));
        await revokeUserSessions(ctx, user.id);
        request.log.info({ event: 'reset_requested', userId: user.id }, 'password reset requested');
      }
      return { ok: true as const };
    },
  );
}
