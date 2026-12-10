/**
 * Other people as the app shows them beside their writing: for now, their profile photo for the avatar.
 */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ErrorCode, PersonIdParams } from '@diary/shared';
import type { AppContext } from '../context.js';
import { HttpError } from '../http-errors.js';
import { requireAuth } from '../plugins/auth.js';
import { photoOf } from '../services/people.js';

const TAG = ['people'];

export function peopleRoutes(app: FastifyInstance, ctx: AppContext): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();

  routes.get(
    '/api/people/:id/photo',
    {
      onRequest: requireAuth(),
      schema: {
        tags: TAG,
        summary:
          "A person's profile photo (image/jpeg), shown beside their name wherever the class sees it. 404 " +
          'when they have none, or for a deleted account. Profile fields are encrypted at rest, so it is ' +
          'never cached.',
        params: PersonIdParams,
        response: { 200: z.any().describe('The photo (image/jpeg)') },
      },
    },
    async (request, reply) => {
      const photo = await photoOf(ctx, request.params.id);
      if (!photo) throw new HttpError(404, ErrorCode.NotFound, 'No photo');
      // A Buffer is sent as it is, without the JSON serialiser.
      return reply.type('image/jpeg').header('cache-control', 'no-store').send(photo);
    },
  );
}
