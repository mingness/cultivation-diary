/**
 * The diary (spec §5): the owner's create, 暫存, 提交/更新, history and month list; reading an entry as its
 * owner, as a leader, or as a reader of a shared entry; the shared-entry list; leaders' comments; and sharing
 * changes.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  AccessChangeRequest,
  AudioIdParams,
  AudioUploadQuery,
  ENTRY_LIMITS,
  OkResponse,
  OwnAudioNote,
  OwnComment,
  CommentIdParams,
  AccessChangeResponse,
  CreateDocumentRequest,
  DocumentIdParams,
  EntryView,
  MyComment,
  SaveCommentRequest,
  DocumentVersions,
  MyDocumentList,
  MyDocumentsQuery,
  OpenDocumentList,
  OpenDocumentsQuery,
  OwnDocument,
  SaveDocumentRequest,
  TodayClassEntry,
  TodayEntries,
  TodayQuery,
} from '@diary/shared';
import type { AppContext } from '../context.js';
import { Capability } from '../domain/authz/policy.js';
import { authOf, requireCapability } from '../plugins/auth.js';
import { addAudio, playAudio, removeAudio } from '../services/diary/audio.js';
import {
  addOwnComment,
  deleteOwnComment,
  saveMyComment,
  unpublishComment,
  updateOwnComment,
} from '../services/diary/comments.js';
import { recordActivity, safely } from '../services/activity.js';
import {
  createDocument,
  listOwnMonth,
  openTodayInClass,
  todayEntries,
  saveDraft,
  submitDocument,
  withdrawDocument,
} from '../services/diary/documents.js';
import { listVersions, readEntry, type Reader } from '../services/diary/entries.js';
import { listOpen } from '../services/open-diaries.js';
import { changeAccess } from '../services/sharing.js';
import { tracked } from './tracked.js';

const TAG = ['diary'];

function readerOf(request: FastifyRequest): Reader {
  const { actor, user } = authOf(request);
  return { ...actor, username: user.username };
}

export function documentRoutes(app: FastifyInstance, ctx: AppContext): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const writer = requireCapability(Capability.WriteDiary);

  // Voice notes arrive as the raw recording (D35), so no multipart dependency. Any `audio/*` body is read
  // into a Buffer up to the note's size cap; its real type is decided from its bytes, not this header.
  app.addContentTypeParser(
    /^audio\//,
    { parseAs: 'buffer', bodyLimit: ENTRY_LIMITS.audioBytes },
    (_request, body, done) => done(null, body),
  );

  routes.get(
    '/api/documents/mine',
    {
      onRequest: writer,
      schema: {
        tags: TAG,
        summary:
          'My entries from a month of my days (by when posted, or started until then), newest first',
        querystring: MyDocumentsQuery,
        response: { 200: MyDocumentList },
      },
    },
    async (request) => listOwnMonth(ctx, authOf(request).user.id, request.query.month),
  );

  routes.get(
    '/api/documents/open',
    {
      onRequest: requireCapability(Capability.ReadOpenDiaries),
      schema: {
        tags: TAG,
        summary:
          '開放日記: open entries posted in a month of the reader’s days (?month=), or every shared response to one ' +
          'homework prompt (?homework=, D41), newest first (read each with GET /api/documents/:id)',
        querystring: OpenDocumentsQuery,
        response: { 200: OpenDocumentList },
      },
    },
    async (request) => listOpen(ctx, authOf(request).user.id, request.query),
  );

  routes.post(
    '/api/documents',
    {
      onRequest: writer,
      schema: {
        tags: TAG,
        summary:
          "Create an entry dated the writer's day (their device's zone, from 04:00; it can never be changed). " +
          '`origin` says where it was written (D43): one Diary entry and one Class entry a day, so a second is ' +
          '409 day_has_entry, and a Class entry is 409 day_has_shared_entry when a Diary entry shared that day ' +
          'holds the class’s place; both name the other entry in details.documentId. Homework responses ' +
          '(homeworkId) are always Diary entries and never count. `written` dates an entry that waited for a ' +
          'connection by when it was saved on the device, up to 30 days back (D62).',
        body: CreateDocumentRequest,
        response: { 201: OwnDocument },
      },
    },
    async (request, reply) => {
      const { user } = authOf(request);
      const { document } = await tracked(ctx, request.log, user, () =>
        createDocument(ctx, user.id, request.body),
      );
      return reply.code(201).send(document);
    },
  );

  routes.get(
    '/api/documents/today',
    {
      onRequest: writer,
      schema: {
        tags: TAG,
        summary:
          'My entries for my day so far (D43): today’s Diary entry, and the entry the class has from me today ' +
          '(written in Class, or a Diary entry shared with it). Null where there is none yet.',
        querystring: TodayQuery,
        response: { 200: TodayEntries },
      },
    },
    async (request) => todayEntries(ctx, authOf(request).user.id, request.query.classId),
  );

  routes.post(
    '/api/documents/today/class',
    {
      onRequest: writer,
      schema: {
        tags: TAG,
        summary:
          'The entry to open as today’s in Class (D43): today’s, or else my newest Class draft never posted, ' +
          'which moves to today so I can carry on with it; null when there is neither, so the app starts one.',
        querystring: TodayQuery,
        response: { 200: TodayClassEntry },
      },
    },
    async (request) => ({
      id: await openTodayInClass(ctx, authOf(request).user.id, request.query.classId),
    }),
  );

  routes.get(
    '/api/documents/:id',
    {
      onRequest: writer,
      schema: {
        tags: TAG,
        summary:
          'One entry. Owner (view=owner): what leaders see, my pending draft, and submitted comments, which ' +
          "are then marked seen. Leader (view=leader): the last submitted version only, other leaders' " +
          'submitted comments and my own comment; each read is audited. Anyone else, for an open entry ' +
          '(view=reader): the submitted version and submitted comments.',
        params: DocumentIdParams,
        response: { 200: EntryView },
      },
    },
    async (request) => readEntry(ctx, readerOf(request), request.params.id),
  );

  routes.put(
    '/api/documents/:id/draft',
    {
      onRequest: writer,
      schema: {
        tags: TAG,
        summary: '暫存: save my working copy. Leaders keep seeing the last submission.',
        params: DocumentIdParams,
        body: SaveDocumentRequest,
        response: { 200: OwnDocument },
      },
    },
    async (request) => {
      const { user } = authOf(request);
      const { document } = await tracked(ctx, request.log, user, () =>
        saveDraft(ctx, user.id, request.params.id, request.body),
      );
      return document;
    },
  );

  routes.post(
    '/api/documents/:id/submit',
    {
      onRequest: writer,
      schema: {
        tags: TAG,
        summary:
          '提交 (first time) or 更新 (afterwards; the previous version goes to history, newest 3 kept). ' +
          'Limits: 5,000 characters, 2 photos; 10 first submissions and 50 updates per day. A Class entry (D43) ' +
          'is posted to the class by its first 提交 (409 day_has_shared_entry when the class already has my ' +
          'entry for its day), and shared again by the next change after a leader stopped sharing it.',
        params: DocumentIdParams,
        body: SaveDocumentRequest,
        response: { 200: OwnDocument },
      },
    },
    async (request) => {
      const { user } = authOf(request);
      const { document } = await tracked(ctx, request.log, user, () =>
        submitDocument(ctx, user.id, request.params.id, request.body),
      );
      return document;
    },
  );

  routes.post(
    '/api/documents/:id/withdraw',
    {
      onRequest: writer,
      schema: {
        tags: TAG,
        summary:
          'Back to "only me" (D37): leaders and the class stop seeing the entry; what was sent becomes my ' +
          'draft. Unshares and unpins. 409 has_comments once someone else has sent a comment, ' +
          'invalid_transition if it was never sent.',
        params: DocumentIdParams,
        response: { 200: OwnDocument },
      },
    },
    async (request) => {
      const { user } = authOf(request);
      return (await withdrawDocument(ctx, user.id, request.params.id)).document;
    },
  );

  routes.post(
    '/api/documents/:id/audio',
    {
      onRequest: writer,
      bodyLimit: ENTRY_LIMITS.audioBytes,
      schema: {
        tags: TAG,
        summary:
          'Leaders: add a voice note to my own entry (D35). The body is the recording itself, sent as ' +
          'audio/mpeg, an MP3 (at most 1.5 MB); durationMs is its length (at most 2 minutes). It is ' +
          'heard by others only after the next 提交/更新. Limits: 6 notes per entry, 40 uploads per day.',
        params: DocumentIdParams,
        querystring: AudioUploadQuery,
        response: { 201: OwnAudioNote },
      },
    },
    async (request, reply) => {
      const { actor, user } = authOf(request);
      // Anything but an audio body becomes an empty file, refused after the permission check.
      const file = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
      const { note } = await tracked(ctx, request.log, user, () =>
        addAudio(ctx, actor, request.params.id, file, request.query.durationMs),
      );
      return reply.code(201).send(note);
    },
  );

  routes.get(
    '/api/documents/:id/audio/:audioId',
    {
      onRequest: writer,
      schema: {
        tags: TAG,
        summary:
          'Play a voice note (D35): the recording, as audio/mpeg (MP3). The owner may play any of ' +
          "their notes; anyone else who may read the entry, only the submitted entry's. Never cached.",
        params: AudioIdParams,
        response: { 200: z.any().describe('The recording (audio/mpeg)') },
      },
    },
    async (request, reply) => {
      const { mime, file } = await playAudio(
        ctx,
        authOf(request).actor,
        request.params.id,
        request.params.audioId,
      );
      // A Buffer is sent as it is, without the JSON serialiser.
      return reply.type(mime).header('cache-control', 'no-store').send(file);
    },
  );

  routes.delete(
    '/api/documents/:id/audio/:audioId',
    {
      onRequest: writer,
      schema: {
        tags: TAG,
        summary:
          'Remove a voice note from my entry (D35). One never submitted is deleted at once; a submitted one ' +
          'is still heard by others until the next 提交/更新.',
        params: AudioIdParams,
        response: { 200: OkResponse },
      },
    },
    async (request) => {
      await removeAudio(ctx, authOf(request).actor, request.params.id, request.params.audioId);
      return { ok: true as const };
    },
  );

  routes.get(
    '/api/documents/:id/versions',
    {
      onRequest: writer,
      schema: {
        tags: TAG,
        summary: '历史版本: earlier submitted versions, newest first (at most 3); owner or leader',
        params: DocumentIdParams,
        response: { 200: DocumentVersions },
      },
    },
    async (request) => listVersions(ctx, readerOf(request), request.params.id),
  );

  const commentTag = ['comments'];
  const commentRules =
    'One set of rules for every comment (D44): no photos; 1,000 characters when submitting; 30 submitted a ' +
    'day. Saving exactly what is stored changes nothing.';

  routes.put(
    '/api/documents/:id/comments/mine',
    {
      onRequest: requireCapability(Capability.ReadOpenDiaries),
      schema: {
        tags: commentTag,
        summary:
          'My one comment as a reader of a sent entry (D44: leaders, TAs on what they reach, classmates on a ' +
          'shared entry; never its author): 暫存 (state=draft, only I see it) or 提交 (state=submitted, ' +
          'everyone who reads the entry sees it). An unpublished comment goes up again only changed (409 ' +
          `comment_unpublished). ${commentRules}`,
        params: DocumentIdParams,
        body: SaveCommentRequest,
        response: { 200: MyComment },
      },
    },
    async (request) => {
      const { actor, user } = authOf(request);
      const { comment } = await tracked(ctx, request.log, user, () =>
        saveMyComment(ctx, actor, request.params.id, request.body),
      );
      return comment;
    },
  );

  routes.post(
    '/api/documents/:id/comments',
    {
      onRequest: writer,
      schema: {
        tags: commentTag,
        summary:
          'The author adds one of their own comments to their sent entry (D44: any number, none a reply to ' +
          `anyone's). ${commentRules}`,
        params: DocumentIdParams,
        body: SaveCommentRequest,
        response: { 201: OwnComment },
      },
    },
    async (request, reply) => {
      const { actor, user } = authOf(request);
      const { comment } = await tracked(ctx, request.log, user, () =>
        addOwnComment(ctx, actor, request.params.id, request.body),
      );
      return reply.code(201).send(comment);
    },
  );

  routes.put(
    '/api/documents/:id/comments/:commentId',
    {
      onRequest: writer,
      schema: {
        tags: commentTag,
        summary:
          'The author changes, takes back (state=draft) or sends one of their own comments on their entry ' +
          `(D44). ${commentRules}`,
        params: CommentIdParams,
        body: SaveCommentRequest,
        response: { 200: OwnComment },
      },
    },
    async (request) => {
      const { actor, user } = authOf(request);
      const { comment } = await tracked(ctx, request.log, user, () =>
        updateOwnComment(ctx, actor, request.params.id, request.params.commentId, request.body),
      );
      return comment;
    },
  );

  routes.delete(
    '/api/documents/:id/comments/:commentId',
    {
      onRequest: writer,
      schema: {
        tags: commentTag,
        summary: 'The author deletes one of their own comments on their entry (D44).',
        params: CommentIdParams,
        response: { 200: OkResponse },
      },
    },
    async (request) => {
      await deleteOwnComment(
        ctx,
        authOf(request).actor,
        request.params.id,
        request.params.commentId,
      );
      return { ok: true as const };
    },
  );

  routes.post(
    '/api/documents/:id/comments/:commentId/unpublish',
    {
      onRequest: requireCapability(Capability.LeaderReview),
      schema: {
        tags: commentTag,
        summary:
          'Class admins who reach the entry: send a submitted comment back to its writer as a draft (D44). It ' +
          'goes up again only once changed. 409 invalid_transition if it is not submitted.',
        params: CommentIdParams,
        response: { 200: OkResponse },
      },
    },
    async (request) => {
      const { actor, user } = authOf(request);
      await unpublishComment(ctx, actor, request.params.id, request.params.commentId);
      await safely(request.log, () => recordActivity(ctx, user, 'comment_unpublished'));
      return { ok: true as const };
    },
  );

  routes.post(
    '/api/documents/:id/access',
    {
      onRequest: writer,
      schema: {
        tags: TAG,
        summary:
          'Sharing. The author shares (scope `course`) or unshares; a leader can only unshare. Only ' +
          'submitted entries; 409 invalid_transition when the current state does not allow it (an entry ' +
          'written in Class is for the class: its author changes nothing here), unshared_by_leader when a ' +
          'leader unshared it and the author has not updated it since, day_has_shared_entry when the class ' +
          'already has another of my entries for its day (D43).',
        params: DocumentIdParams,
        body: AccessChangeRequest,
        response: { 200: AccessChangeResponse },
      },
    },
    async (request) => ({
      access: await changeAccess(
        ctx,
        authOf(request).actor,
        request.params.id,
        request.body.action === 'share'
          ? { kind: 'share', scope: request.body.scope, classId: request.body.classId }
          : { kind: 'unshare' },
      ),
    }),
  );
}
