/**
 * Login (password or emailed code), logout and forgot-password (spec §4.1, §4.3).
 *
 * Failed logins say the same thing, and take the same time, whether the username is unknown, the password is
 * wrong or the account is locked, so the form can't be used to discover accounts.
 */
import type { FastifyInstance } from 'fastify';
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
  sysAdminPasswordProblem,
  TotpCode,
} from '@diary/shared';
import type { AppContext } from '../context.js';
import { users } from '../db/schema.js';
import {
  hashPassword,
  needsRehash,
  verifyAgainstDummy,
  verifyPassword,
} from '../domain/auth/passwords.js';
import type { FailureThrottle } from '../domain/auth/throttle.js';
import { deviceLabel } from '../domain/auth/sessions.js';
import { checkTotp } from '../domain/auth/totp.js';
import { captchaFailed, HttpError, invalidCredentials, rateLimited } from '../http-errors.js';
import { authOf, clearSessionCookie, requireAuth } from '../plugins/auth.js';
import { recordActivity, safely } from '../services/activity.js';
import { consumeCaptcha, issueCaptcha } from '../services/captchas.js';
import {
  requestSignInCode,
  resendSignInCode,
  useSignInCode,
  type CodeThrottles,
} from '../services/email-codes.js';
import { consumeIssuedCode } from '../services/issued-codes.js';
import { openTotpSecret } from '../services/profiles.js';
import { passwordOwner } from '../services/admin-passwords.js';
import { revokeSession, setSessionMfa } from '../services/sessions.js';
import { findUserByLogin } from '../services/users.js';
import { startSession, toSessionUser } from './start-session.js';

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
  /** The join page (D55), where a whole class shares one connection; codes are also limited per link and per address. */
  readonly join: RateLimit;
}

/** Per-IP limits; the per-account throttles below are the main defence against password guessing. */
export const DEFAULT_AUTH_LIMITS: AuthLimits = {
  // A class joining together fetches one or two each.
  captcha: { max: 200, timeWindow: '1 minute' },
  login: { max: 20, timeWindow: '1 minute' },
  totp: { max: 20, timeWindow: '1 minute' },
  forgotPassword: { max: 5, timeWindow: '1 hour' },
  emailCode: { max: 10, timeWindow: '1 minute' },
  join: { max: 300, timeWindow: '1 minute' },
};

export interface AuthThrottles {
  /** Wrong passwords per username. */
  readonly password: FailureThrottle;
  /** Wrong authenticator codes per user; on reaching the limit the half-open session is ended. */
  readonly totp: FailureThrottle;
  /** Emailed codes: how often they are asked for, and wrong ones. */
  readonly codes: CodeThrottles;
}

const AUTH_TAG = ['auth'];

export function authRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  limits: AuthLimits,
  throttles: AuthThrottles,
): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();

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
        summary:
          'Sign in with email or username, password (or a code an admin issued) and the CAPTCHA answer',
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
      const { 'user-agent': userAgent } = request.headers;
      // An issued code (spec §4.3) goes in the same box, so whoever has one needs no other page.
      const codeOk =
        !passwordOk && (await consumeIssuedCode(ctx, user, password, deviceLabel(userAgent)));
      if (!user || !(passwordOk || codeOk) || user.resetPending) {
        throttles.password.recordFailure(throttleKey);
        request.log.info({ event: 'login_failed' }, 'login failed');
        await recordFailure(passwordOk ? 'locked' : 'password');
        throw invalidCredentials();
      }
      throttles.password.reset(throttleKey);

      const updates: Partial<typeof users.$inferInsert> = {};
      if (passwordOk && user.passwordHash && needsRehash(user.passwordHash))
        updates.passwordHash = await hashPassword(password);
      // Only now can an older password be checked (D51); the app then reminds them to change it.
      if (user.isSysAdmin) {
        updates.passwordOutdated =
          sysAdminPasswordProblem(password, passwordOwner(ctx, user)) !== null;
      }
      return startSession(ctx, request, reply, user, remember, updates);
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
      return startSession(ctx, request, reply, user, request.body.remember);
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
          'Tell the admins someone needs help signing in (spec §4.3); their password goes on working. Always answers ok, whether or not the user exists.',
        body: ForgotPasswordRequest,
        response: { 200: OkResponse },
      },
    },
    async (request) => {
      const { captchaId, captchaAnswer, username } = request.body;
      if (!(await consumeCaptcha(ctx, captchaId, captchaAnswer))) throw captchaFailed();
      const user = await findUserByLogin(ctx, username);
      // Anyone can type a username here, so it must lock nothing. A SYS_ADMIN is helped by another one, outside the app.
      if (user && !user.isSysAdmin) {
        await ctx.db
          .update(users)
          .set({ resetRequestedAt: ctx.clock() })
          .where(eq(users.id, user.id));
        request.log.info(
          { event: 'reset_requested', userId: user.id },
          'help with signing in requested',
        );
      }
      return { ok: true as const };
    },
  );
}
