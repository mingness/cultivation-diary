/**
 * Managing classes (D53): SYS_ADMINs create, rename, archive and delete them and set anyone's role; a class's own leaders and TAs
 * see its members and add or remove its students. Which of the two a caller is, the service decides.
 */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  AddClassMemberRequest,
  AdminClass,
  AdminClassList,
  ArchiveClassRequest,
  ClassIdParams,
  ClassMemberList,
  ClassMemberParams,
  OkResponse,
  SaveClassRequest,
} from '@diary/shared';
import type { AppContext } from '../context.js';
import { recordRoleChanges, safely } from '../services/activity.js';
import { Capability } from '../domain/authz/policy.js';
import { authOf, requireAuth, requireCapability } from '../plugins/auth.js';
import {
  addMember,
  archiveClass,
  classMembersOf,
  createClass,
  deleteClass,
  listClasses,
  removeMember,
  renameClass,
} from '../services/classes.js';

const TAG = ['classes'];

export function classRoutes(app: FastifyInstance, ctx: AppContext): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const sysAdmin = requireCapability(Capability.ManageUsers);
  const signedIn = requireAuth();

  routes.get(
    '/api/admin/classes',
    {
      onRequest: sysAdmin,
      schema: {
        tags: TAG,
        summary:
          'Every class but Everyone, by name, with how many leaders, TAs and students it has',
        response: { 200: AdminClassList },
      },
    },
    async () => ({ classes: await listClasses(ctx) }),
  );

  routes.post(
    '/api/admin/classes',
    {
      onRequest: sysAdmin,
      schema: {
        tags: TAG,
        summary: 'Create a class. 409 class_name_taken if another has the name.',
        body: SaveClassRequest,
        response: { 201: AdminClass },
      },
    },
    async (request, reply) => reply.code(201).send(await createClass(ctx, request.body.name)),
  );

  routes.put(
    '/api/admin/classes/:id',
    {
      onRequest: sysAdmin,
      schema: {
        tags: TAG,
        summary: 'Rename a class',
        params: ClassIdParams,
        body: SaveClassRequest,
        response: { 200: OkResponse },
      },
    },
    async (request) => {
      await renameClass(ctx, request.params.id, request.body.name);
      return { ok: true as const };
    },
  );

  routes.put(
    '/api/admin/classes/:id/archive',
    {
      onRequest: sysAdmin,
      schema: {
        tags: TAG,
        summary:
          'Archive a class, or bring it back. Its members still read it, but nothing new is posted there.',
        params: ClassIdParams,
        body: ArchiveClassRequest,
        response: { 200: OkResponse },
      },
    },
    async (request) => {
      const { archived } = request.body;
      await archiveClass(ctx, request.params.id, archived);
      request.log.info({ classId: request.params.id, archived }, 'class archived or restored');
      return { ok: true as const };
    },
  );

  routes.delete(
    '/api/admin/classes/:id',
    {
      onRequest: sysAdmin,
      schema: {
        tags: TAG,
        summary:
          'Delete a class made by mistake. 409 class_not_empty if anything was written there; archive it instead.',
        params: ClassIdParams,
        response: { 200: OkResponse },
      },
    },
    async (request) => {
      const changes = await deleteClass(ctx, request.params.id);
      await safely(request.log, () => recordRoleChanges(ctx, authOf(request).user, changes));
      request.log.info({ classId: request.params.id }, 'class deleted');
      return { ok: true as const };
    },
  );

  routes.get(
    '/api/classes/:id/members',
    {
      onRequest: signedIn,
      schema: {
        tags: TAG,
        summary:
          "A class's members, for its leaders and TAs and for SYS_ADMINs; 404 for anyone else",
        params: ClassIdParams,
        response: { 200: ClassMemberList },
      },
    },
    async (request) => classMembersOf(ctx, authOf(request).actor, request.params.id),
  );

  routes.post(
    '/api/classes/:id/members',
    {
      onRequest: signedIn,
      schema: {
        tags: TAG,
        summary:
          'Add an account by its exact username. Class admins add students only; a SYS_ADMIN gives any role, or ' +
          "changes a member's. 409 already_member when only a SYS_ADMIN could change the role they have.",
        params: ClassIdParams,
        body: AddClassMemberRequest,
        response: { 200: OkResponse },
      },
    },
    async (request) => {
      const { actor, user } = authOf(request);
      const { userId, changes } = await addMember(ctx, actor, request.params.id, request.body);
      await safely(request.log, () => recordRoleChanges(ctx, user, changes));
      request.log.info(
        { actorId: actor.id, userId, classId: request.params.id, role: request.body.role },
        'class member set',
      );
      return { ok: true as const };
    },
  );

  routes.delete(
    '/api/classes/:id/members/:userId',
    {
      onRequest: signedIn,
      schema: {
        tags: TAG,
        summary:
          'Take someone out of a class (class admins: students only). What they shared with it stays.',
        params: ClassMemberParams,
        response: { 200: OkResponse },
      },
    },
    async (request) => {
      const { actor, user } = authOf(request);
      const changes = await removeMember(ctx, actor, request.params.id, request.params.userId);
      await safely(request.log, () => recordRoleChanges(ctx, user, changes));
      request.log.info(
        { actorId: actor.id, userId: request.params.userId, classId: request.params.id },
        'class member removed',
      );
      return { ok: true as const };
    },
  );
}
