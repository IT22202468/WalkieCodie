import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import {
  PersonalFileCategorySchema,
  UpdatePersonalFileInputSchema,
  UploadPersonalFileInputSchema,
} from '@walkie-codie/shared-types';
import type { AssistantDataStore } from '../services/codie-store.js';
import type { PersonalFileService } from '../services/personal-file.service.js';

export interface FilesRoutesDeps {
  assistantStore: AssistantDataStore;
  fileService: PersonalFileService;
  authenticate: preHandlerHookHandler;
}

const UuidParamSchema = z.object({
  id: z.string().uuid('Invalid file id'),
});

const ListFilesQuerySchema = z.object({
  category: PersonalFileCategorySchema.optional(),
});

export async function registerFilesRoutes(
  app: FastifyInstance,
  deps: FilesRoutesDeps
): Promise<void> {
  app.get('/files', { preHandler: deps.authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) return reply.unauthorized();

    const query = ListFilesQuerySchema.safeParse(request.query ?? {});
    if (!query.success) {
      return reply.badRequest('Invalid file category filter');
    }

    const files = await deps.assistantStore.listPersonalFilesForUser(
      userId,
      query.data.category
    );
    return { files };
  });

  app.get<{ Params: { id: string } }>(
    '/files/:id',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) return reply.unauthorized();

      const params = UuidParamSchema.safeParse(request.params);
      if (!params.success) return reply.badRequest('Invalid file ID format');

      const file = await deps.assistantStore.findPersonalFileForUser(
        params.data.id,
        userId
      );
      if (!file) return reply.notFound('File not found');
      return file;
    }
  );

  app.get<{ Params: { id: string } }>(
    '/files/:id/download',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) return reply.unauthorized();

      const params = UuidParamSchema.safeParse(request.params);
      if (!params.success) return reply.badRequest('Invalid file ID format');

      const file = await deps.assistantStore.findPersonalFileForUser(
        params.data.id,
        userId
      );
      if (!file) return reply.notFound('File not found');

      const safeFilename = file.name.replace(/[^a-z0-9._-]/gi, '_');
      reply.header('Content-Type', 'text/markdown; charset=utf-8');
      reply.header(
        'Content-Disposition',
        `attachment; filename="${safeFilename.endsWith('.md') || safeFilename.endsWith('.txt') ? safeFilename : `${safeFilename}.md`}"`
      );
      return file.textContent;
    }
  );

  app.post('/files', { preHandler: deps.authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) return reply.unauthorized();

    const parsed = UploadPersonalFileInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.badRequest(parsed.error.issues[0]?.message ?? 'Invalid file upload');
    }

    try {
      const saved = await deps.fileService.uploadFile(userId, parsed.data);
      return reply.code(201).send(saved);
    } catch (err) {
      const statusCode = (err as { statusCode?: number })?.statusCode;
      const msg = err instanceof Error ? err.message : 'Failed uploading file';
      if (statusCode === 400) return reply.badRequest(msg);
      return reply.badGateway(msg);
    }
  });

  app.patch<{ Params: { id: string } }>(
    '/files/:id',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) return reply.unauthorized();

      const params = UuidParamSchema.safeParse(request.params);
      if (!params.success) return reply.badRequest('Invalid file ID format');

      const parsed = UpdatePersonalFileInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.badRequest(parsed.error.issues[0]?.message ?? 'Invalid file update');
      }

      const updated = await deps.assistantStore.updatePersonalFile(
        params.data.id,
        userId,
        {
          ...parsed.data,
          updatedBy: 'user',
        }
      );
      if (!updated) return reply.notFound('File not found');
      return updated;
    }
  );

  app.delete<{ Params: { id: string } }>(
    '/files/:id',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) return reply.unauthorized();

      const params = UuidParamSchema.safeParse(request.params);
      if (!params.success) return reply.badRequest('Invalid file ID format');

      const deleted = await deps.assistantStore.deletePersonalFileForUser(
        params.data.id,
        userId
      );
      if (!deleted) return reply.notFound('File not found');
      return { deleted: true, id: params.data.id };
    }
  );
}
