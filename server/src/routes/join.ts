/**
 * The join page (D55, spec §4.5). The link's code travels in request bodies, never in an address, so it stays out of
 * every log.
 */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  EmailCodeSent,
  JoinAsNewRequest,
  JoinCodeEntry,
  JoinCodeRequest,
  JoinCodeResend,
  JoinCodeResult,
  JoinPreview,
  JoinRequest,
  LoginResponse,
  OkResponse,
} from '@diary/shared';
import type { AppContext } from '../context.js';
import { captchaFailed } from '../http-errors.js';
import { authOf, requireAuth } from '../plugins/auth.js';
import { recordRoleChanges, safely } from '../services/activity.js';
import { consumeCaptcha } from '../services/captchas.js';
import type { CodeThrottles } from '../services/email-codes.js';
import {
  enterJoinCode,
  joinAs,
  joinAsNew,
  previewInvite,
  requestJoinCode,
  resendJoinCode,
} from '../services/invites.js';
import type { AuthLimits } from './auth.js';
import { startSession } from './start-session.js';

const TAG = ['join'];

export function joinRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  limits: AuthLimits,
  throttles: CodeThrottles,
): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const config = { rateLimit: limits.join };

  routes.post(
    '/api/join/preview',
    {
      config,
      schema: {
        tags: TAG,
        summary:
          'The class an invite link is for. 410 invite_closed for one that was closed, has expired or never existed.',
        body: JoinRequest,
        response: { 200: JoinPreview },
      },
    },
    async (request) => previewInvite(ctx, request.body.invite, request.auth?.actor ?? null),
  );

  routes.post(
    '/api/join',
    {
      config,
      onRequest: requireAuth(),
      schema: {
        tags: TAG,
        summary:
          'Join the class as a student, with my account. 409 invite_full when no place is left.',
        body: JoinRequest,
        response: { 200: OkResponse },
      },
    },
    async (request) => {
      const { user } = authOf(request);
      const changes = await joinAs(ctx, request.body.invite, user);
      await safely(request.log, () => recordRoleChanges(ctx, user, changes));
      return { ok: true as const };
    },
  );

  routes.post(
    '/api/join/code',
    {
      config,
      schema: {
        tags: TAG,
        summary:
          'Email a code to join with. Answers the same whether or not the email has an account.',
        body: JoinCodeRequest,
        response: { 200: EmailCodeSent },
      },
    },
    async (request) => {
      const { captchaId, captchaAnswer, invite, email, lang } = request.body;
      if (!(await consumeCaptcha(ctx, captchaId, captchaAnswer))) throw captchaFailed();
      const { ip, log } = request;
      return requestJoinCode(ctx, throttles, invite, { email, lang, ip, log });
    },
  );

  routes.post(
    '/api/join/code/resend',
    {
      config,
      schema: {
        tags: TAG,
        summary: 'Email another code to the same address, without a new CAPTCHA',
        body: JoinCodeResend,
        response: { 200: EmailCodeSent },
      },
    },
    async (request) => {
      const { invite, id, email, lang } = request.body;
      const { ip, log } = request;
      return resendJoinCode(ctx, throttles, invite, id, { email, lang, ip, log });
    },
  );

  routes.post(
    '/api/join/code/enter',
    {
      config,
      schema: {
        tags: TAG,
        summary:
          'Enter the emailed code. Someone with an account is signed in and joins; someone new gets a proof for POST /api/join/new.',
        body: JoinCodeEntry,
        response: { 200: JoinCodeResult },
      },
    },
    async (request, reply) => {
      const { invite, id, code, email, remember } = request.body;
      const result = await enterJoinCode(ctx, throttles, invite, { id, code, email });
      if ('proof' in result) return { login: null, proof: result.proof };
      const { user, changes } = result;
      await safely(request.log, () => recordRoleChanges(ctx, user, changes));
      return { login: await startSession(ctx, request, reply, user, remember), proof: null };
    },
  );

  routes.post(
    '/api/join/new',
    {
      config,
      schema: {
        tags: TAG,
        summary: 'Make the account of someone new, put it in the class and sign it in',
        body: JoinAsNewRequest,
        response: { 200: LoginResponse },
      },
    },
    async (request, reply) => {
      const { invite, id, proof, email, name, city, remember } = request.body;
      const { user, changes } = await joinAsNew(ctx, invite, { id, proof, email }, { name, city });
      request.log.info({ event: 'joined', userId: user.id }, 'account made by invite link');
      await safely(request.log, () => recordRoleChanges(ctx, user, changes));
      return startSession(ctx, request, reply, user, remember);
    },
  );
}
