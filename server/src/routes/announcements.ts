/**
 * Course announcements (公告, spec §6.7, D32): the class page's list and unread badge, reading, the leaders'
 * writing and moderation, and the reply thread.
 */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  AnnouncementIdParams,
  AnnouncementList,
  AnnouncementsQuery,
  AnnouncementView,
  OkResponse,
  Reply,
  ReplyIdParams,
  SaveAnnouncementRequest,
  SaveReplyRequest,
  UnreadAnnouncements,
} from '@diary/shared';
import type { AppContext } from '../context.js';
import { Capability } from '../domain/authz/policy.js';
import { authOf, requireCapability } from '../plugins/auth.js';
import {
  createAnnouncement,
  deleteAnnouncement,
  listAnnouncements,
  readAnnouncement,
  saveAnnouncement,
  unreadCount,
} from '../services/diary/announcements/announcements.js';
import { createReply, deleteReply, editReply } from '../services/diary/announcements/replies.js';
import { tracked } from './tracked.js';

const TAG = ['announcements'];

export function announcementRoutes(app: FastifyInstance, ctx: AppContext): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const member = requireCapability(Capability.ReadAnnouncements);
  const leader = requireCapability(Capability.PostAnnouncements);

  routes.get(
    '/api/announcements',
    {
      onRequest: member,
      schema: {
        tags: TAG,
        summary:
          'Announcements published in a month of the reader’s days (their zone, D45), newest first; pinned ones separately (every month); ' +
          'a leader’s own drafts in `drafts`. Read each with GET /api/announcements/:id.',
        querystring: AnnouncementsQuery,
        response: { 200: AnnouncementList },
      },
    },
    async (request) =>
      listAnnouncements(ctx, authOf(request).actor, request.query.month, request.query.classId),
  );

  routes.get(
    '/api/announcements/unread',
    {
      onRequest: member,
      schema: {
        tags: TAG,
        summary:
          'The 課堂 badge: announcements never opened (published since my account was made), or with ' +
          'replies from others since I last opened them',
        response: { 200: UnreadAnnouncements },
      },
    },
    async (request) => unreadCount(ctx, authOf(request).actor),
  );

  routes.get(
    '/api/announcements/:id',
    {
      onRequest: member,
      schema: {
        tags: TAG,
        summary:
          'One announcement with its body and replies (those from others since my last visit marked new); ' +
          'records that I read it. Leaders also get `seenBy` (how many, never who).',
        params: AnnouncementIdParams,
        response: { 200: AnnouncementView },
      },
    },
    async (request) => readAnnouncement(ctx, authOf(request).actor, request.params.id),
  );

  routes.post(
    '/api/announcements',
    {
      onRequest: leader,
      schema: {
        tags: TAG,
        summary:
          'Leaders: write an announcement as a draft (only I see it) or publish it to the class. ' +
          'Publishing needs a title; 5,000 characters and 2 photos; 10 published a day.',
        body: SaveAnnouncementRequest,
        response: { 201: AnnouncementView },
      },
    },
    async (request, reply) => {
      const { actor, user } = authOf(request);
      const { announcement } = await tracked(ctx, request.log, user, () =>
        createAnnouncement(ctx, actor, request.body),
      );
      return reply.code(201).send(announcement);
    },
  );

  routes.put(
    '/api/announcements/:id',
    {
      onRequest: leader,
      schema: {
        tags: TAG,
        summary:
          'Leaders: save my announcement, publish it, pin or unpin it, or edit it once published (shown as ' +
          '已編輯). 409 invalid_transition for published → draft.',
        params: AnnouncementIdParams,
        body: SaveAnnouncementRequest,
        response: { 200: AnnouncementView },
      },
    },
    async (request) => {
      const { actor, user } = authOf(request);
      const { announcement } = await tracked(ctx, request.log, user, () =>
        saveAnnouncement(ctx, actor, request.params.id, request.body),
      );
      return announcement;
    },
  );

  routes.delete(
    '/api/announcements/:id',
    {
      onRequest: leader,
      schema: {
        tags: TAG,
        summary: 'Leaders: delete any published announcement, or my own draft, with its replies',
        params: AnnouncementIdParams,
        response: { 200: OkResponse },
      },
    },
    async (request) => {
      await deleteAnnouncement(ctx, authOf(request).actor, request.params.id);
      return { ok: true as const };
    },
  );

  routes.post(
    '/api/announcements/:id/replies',
    {
      onRequest: member,
      schema: {
        tags: TAG,
        summary:
          'Reply to a published announcement: plain text, up to 1,000 characters; 30 replies a day. ' +
          'Everyone who can read the announcement sees it.',
        params: AnnouncementIdParams,
        body: SaveReplyRequest,
        response: { 201: Reply },
      },
    },
    async (request, reply) => {
      const { actor, user } = authOf(request);
      const written = await tracked(ctx, request.log, user, () =>
        createReply(ctx, actor, request.params.id, request.body.body),
      );
      return reply.code(201).send(written.reply);
    },
  );

  routes.put(
    '/api/announcement-replies/:id',
    {
      onRequest: member,
      schema: {
        tags: TAG,
        summary: 'Change my reply (shown as 已編輯)',
        params: ReplyIdParams,
        body: SaveReplyRequest,
        response: { 200: Reply },
      },
    },
    async (request) => editReply(ctx, authOf(request).actor, request.params.id, request.body.body),
  );

  routes.delete(
    '/api/announcement-replies/:id',
    {
      onRequest: member,
      schema: {
        tags: TAG,
        summary: 'Delete my reply; leaders may delete any reply',
        params: ReplyIdParams,
        response: { 200: OkResponse },
      },
    },
    async (request) => {
      await deleteReply(ctx, authOf(request).actor, request.params.id);
      return { ok: true as const };
    },
  );
}
