/** Homework for the student (D41): the prompts waiting in My notes, and unpinning one. */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { AnnouncementIdParams, OkResponse, OpenHomeworkList } from '@diary/shared';
import type { AppContext } from '../context.js';
import { Capability } from '../domain/authz/policy.js';
import { authOf, requireCapability } from '../plugins/auth.js';
import { openHomework, unpinHomework } from '../services/homework.js';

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
          "Published homework prompts I haven't sent a response to or unpinned, newest first (due or not), " +
          'with my unsent response if I started one',
        response: { 200: OpenHomeworkList },
      },
    },
    async (request) => openHomework(ctx, authOf(request).user.id),
  );

  routes.put(
    '/api/homework/:id/unpin',
    {
      onRequest: writer,
      schema: {
        tags: TAG,
        summary: 'Take a prompt off my homework list in My notes; it stays in Class',
        params: AnnouncementIdParams,
        response: { 200: OkResponse },
      },
    },
    async (request) => {
      await unpinHomework(ctx, authOf(request).user.id, request.params.id);
      return { ok: true as const };
    },
  );
}
