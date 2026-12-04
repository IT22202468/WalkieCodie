import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { AssistantChatInputSchema } from '@walkie-codie/shared-types';
import type { CodieAssistantService } from '../services/codie-assistant.service.js';
import type { AssistantDataStore } from '../services/codie-store.js';

export interface AssistantRoutesDeps {
  assistantStore: AssistantDataStore;
  assistantService: CodieAssistantService;
  authenticate: preHandlerHookHandler;
}

const ListMessagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export async function registerAssistantRoutes(
  app: FastifyInstance,
  deps: AssistantRoutesDeps
): Promise<void> {
  app.get('/assistant/messages', { preHandler: deps.authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) return reply.unauthorized();

    const query = ListMessagesQuerySchema.safeParse(request.query ?? {});
    const limit = query.success ? query.data.limit ?? 50 : 50;
    const messages = await deps.assistantStore.listAssistantMessages(userId, limit);
    return { messages };
  });

  app.post('/assistant/chat', { preHandler: deps.authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) return reply.unauthorized();

    const parsed = AssistantChatInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.badRequest(parsed.error.issues[0]?.message ?? 'Invalid chat payload');
    }

    try {
      const response = await deps.assistantService.handleChat(userId, parsed.data);
      return reply.code(201).send(response);
    } catch (err) {
      const statusCode = (err as { statusCode?: number; retryAfterSeconds?: number })?.statusCode;
      const retryAfter = (err as { retryAfterSeconds?: number })?.retryAfterSeconds;
      if (statusCode === 429) {
        if (retryAfter) {
          reply.header('Retry-After', String(retryAfter));
        }
        return reply.code(429).send({
          statusCode: 429,
          error: 'Too Many Requests',
          message: err instanceof Error ? err.message : 'Rate limit exceeded',
        });
      }
      request.log.error(err, 'Failed handling Codie assistant chat');
      return reply.badGateway(
        err instanceof Error ? err.message : 'Assistant request failed'
      );
    }
  });

  app.delete('/assistant/messages', { preHandler: deps.authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) return reply.unauthorized();

    const deletedCount = await deps.assistantStore.clearAssistantMessages(userId);
    return { deletedCount };
  });
}
