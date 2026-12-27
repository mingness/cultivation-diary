/**
 * Homework (D41): for students, the prompts waiting in Class's To do and hiding one (D42); for class admins,
 * who has responded.
 */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  AnnouncementIdParams,
  HomeworkResponses,
  InClass,
  OkResponse,
  OpenHomeworkList,
} from '@diary/shared';
import type { AppContext } from '../context.js';
import { Capability } from '../domain/authz/policy.js';
import { authOf, requireCapability } from '../plugins/auth.js';
import { homeworkResponses, openHomework, unpinHomework } from '../services/homework.js';

const TAG = ['homework'];

export function homeworkRoutes(app: FastifyInstance, ctx: AppContext): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const writer = requireCapability(Capability.WriteDiary);

  routes.get(
    '/api/homework/open',
    {
      onRequest: writer,
      schema: {
        tags: TAG,
        summary:
          "Class's To do: published homework prompts, not my own, that I haven't sent a response to or " +
          'hidden, newest first (due or not), with my unsent response if I started one',
        querystring: InClass,
        response: { 200: OpenHomeworkList },
      },
    },
    async (request) => openHomework(ctx, authOf(request).user.id, request.query.classId),
  );

  routes.put(
    '/api/homework/:id/unpin',
    {
      onRequest: writer,
      schema: {
        tags: TAG,
        summary: 'Hide a prompt from my To do; it goes back to its place in Class',
        params: AnnouncementIdParams,
        response: { 200: OkResponse },
      },
    },
    async (request) => {
      await unpinHomework(ctx, authOf(request).user.id, request.params.id);
      return { ok: true as const };
    },
  );

  routes.get(
    '/api/homework/:id/responses',
    {
      onRequest: requireCapability(Capability.LeaderReview),
      schema: {
        tags: TAG,
        summary:
          'Class admins: every student (and anyone else who answered) with not_sent / sent / reviewed, ' +
          'and who reviewed it. Drafts count as not sent. Students never see this.',
        params: AnnouncementIdParams,
        response: { 200: HomeworkResponses },
      },
    },
    async (request) => homeworkResponses(ctx, authOf(request).actor, request.params.id),
  );
}
