/** Class admins' lists in Class (D42, docs/ARCHITECTURE.md §8.17): lists only, never content. */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { LeaderDocumentList, LeaderDocumentsQuery } from '@diary/shared';
import type { AppContext } from '../context.js';
import { Capability } from '../domain/authz/policy.js';
import { authOf, requireCapability } from '../plugins/auth.js';
import { leadersOnlyInMonth, unreadDocuments } from '../services/leader.js';

const TAG = ['leader'];

export function leaderRoutes(app: FastifyInstance, ctx: AppContext): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const leader = requireCapability(Capability.LeaderReview);

  routes.get(
    '/api/leader/documents',
    {
      onRequest: leader,
      schema: {
        tags: TAG,
        summary:
          'Submitted entries I review (a TA: shared entries, homework responses and their own): ' +
          '?month=&audience=leaders for a month of entries sent to leaders only (not shared, not homework); ' +
          "or ?unread=true for what I haven't read since it was last submitted (last 90 days, not my own), " +
          'paged. Each row says my comment state, whether another class admin has commented, and whether I ' +
          'have read it.',
        querystring: LeaderDocumentsQuery,
        response: { 200: LeaderDocumentList },
      },
    },
    async (request) => {
      const { actor } = authOf(request);
      const q = request.query;
      return q.unread
        ? unreadDocuments(ctx, actor, q.page, q.size, q.classId)
        : leadersOnlyInMonth(ctx, actor, q.month ?? '', q.classId);
    },
  );
}
