/** SYS_ADMIN announcement management (spec §6.5.2): metadata only, and delete. */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  AdminAnnouncementList,
  AdminAnnouncementQuery,
  AnnouncementIdParams,
  OkResponse,
} from '@diary/shared';
import type { AppContext } from '../context.js';
import { Capability } from '../domain/authz/policy.js';
import { authOf, requireCapability } from '../plugins/auth.js';
import {
  deleteAnnouncementAsAdmin,
  listAnnouncementMetadata,
} from '../services/admin-announcements.js';

const TAG = ['admin: documents'];

export function adminAnnouncementRoutes(app: FastifyInstance, ctx: AppContext): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const guard = requireCapability(Capability.ManageAnnouncements);

  routes.get(
    '/api/admin/announcements',
    {
      onRequest: guard,
      schema: {
        tags: TAG,
        summary:
          'Announcements, newest first: title, author, state, times and reply count only, never bodies or replies',
        querystring: AdminAnnouncementQuery,
        response: { 200: AdminAnnouncementList },
      },
    },
    async (request) => listAnnouncementMetadata(ctx, request.query),
  );

  routes.delete(
    '/api/admin/announcements/:id',
    {
      onRequest: guard,
      schema: {
        tags: TAG,
        summary: 'Delete an announcement immediately, with its replies',
        params: AnnouncementIdParams,
        response: { 200: OkResponse },
      },
    },
    async (request) => {
      await deleteAnnouncementAsAdmin(ctx, request.params.id);
      request.log.info(
        {
          event: 'admin_action',
          actorId: authOf(request).user.id,
          action: 'delete_announcement',
          target: request.params.id,
        },
        'admin action',
      );
      return { ok: true as const };
    },
  );
}
