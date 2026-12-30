/** Downloading writing as a Word file (D63): what matches, and each item's content. The app builds the file. */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  AnnouncementIdParams,
  ClassDownloadQuery,
  DocumentIdParams,
  DownloadAnnouncement,
  DownloadEntry,
  DownloadEntryQuery,
  DownloadList,
  MyDownloadQuery,
} from '@diary/shared';
import type { AppContext } from '../context.js';
import { Capability } from '../domain/authz/policy.js';
import { authOf, requireCapability } from '../plugins/auth.js';
import { downloadAnnouncement } from '../services/diary/announcements/announcements.js';
import { downloadEntry } from '../services/diary/entries.js';
import { classDownload, myDownload } from '../services/downloads.js';

const TAG = ['downloads'];

export function downloadRoutes(app: FastifyInstance, ctx: AppContext): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const writer = requireCapability(Capability.WriteDiary);
  const classAdmin = requireCapability(Capability.LeaderReview);

  routes.get(
    '/api/downloads/mine',
    {
      onRequest: writer,
      schema: {
        tags: TAG,
        summary: 'My own entries to download, oldest first: one month of my days, or all of them',
        querystring: MyDownloadQuery,
        response: { 200: DownloadList },
      },
    },
    async (request) => myDownload(ctx, authOf(request).user.id, request.query),
  );

  routes.get(
    '/api/downloads/class',
    {
      onRequest: classAdmin,
      schema: {
        tags: TAG,
        summary:
          'Class admins: what Community’s filters match in a class I run, oldest first. ' +
          'type=leaders is for its leaders only.',
        querystring: ClassDownloadQuery,
        response: { 200: DownloadList },
      },
    },
    async (request) => classDownload(ctx, authOf(request).actor, request.query),
  );

  routes.get(
    '/api/downloads/entries/:id',
    {
      onRequest: writer,
      schema: {
        tags: TAG,
        summary:
          'One entry’s content for a download: my own, or one I review as a class admin; 404 for ' +
          'anyone else’s, shared or not. Marks nothing as read, seen or reviewed.',
        params: DocumentIdParams,
        querystring: DownloadEntryQuery,
        response: { 200: DownloadEntry },
      },
    },
    async (request) => {
      const { actor, user } = authOf(request);
      const reader = { ...actor, username: user.username };
      return downloadEntry(ctx, reader, request.params.id, request.query.own);
    },
  );

  routes.get(
    '/api/downloads/announcements/:id',
    {
      onRequest: classAdmin,
      schema: {
        tags: TAG,
        summary:
          'One published announcement’s content for a download, in a class I run. Doesn’t count as reading it.',
        params: AnnouncementIdParams,
        response: { 200: DownloadAnnouncement },
      },
    },
    async (request) => downloadAnnouncement(ctx, authOf(request).actor, request.params.id),
  );
}
