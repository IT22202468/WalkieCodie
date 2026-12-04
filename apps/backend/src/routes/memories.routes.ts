import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { CreateMemoryInputSchema } from '@walkie-codie/shared-types';
import type { AssistantDataStore } from '../services/codie-store.js';

export interface MemoriesRoutesDeps {
  assistantStore: AssistantDataStore;
  authenticate: preHandlerHookHandler;
}

const UuidParamSchema = z.object({
  id: z.string().uuid('Invalid memory id'),
});

export async function registerMemoriesRoutes(
  app: FastifyInstance,
  deps: MemoriesRoutesDeps
): Promise<void> {
  app.get('/memories', { preHandler: deps.authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) return reply.unauthorized();

    const memories = await deps.assistantStore.listMemoriesForUser(userId);
    return { memories };
  });

  app.post('/memories', { preHandler: deps.authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) return reply.unauthorized();

    const parsed = CreateMemoryInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.badRequest(
        parsed.error.issues[0]?.message ?? 'Invalid memory payload'
      );
    }

    const memory = await deps.assistantStore.createMemory(userId, parsed.data);
    return reply.code(201).send(memory);
  });

  app.delete<{ Params: { id: string } }>(
    '/memories/:id',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) return reply.unauthorized();

      const params = UuidParamSchema.safeParse(request.params);
      if (!params.success) {
        return reply.badRequest('Invalid memory ID format');
      }

      const deleted = await deps.assistantStore.deleteMemoryForUser(
        params.data.id,
        userId
      );
      if (!deleted) {
        return reply.notFound('Memory not found');
      }

      return { deleted: true, id: params.data.id };
    }
  );
}
