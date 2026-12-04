import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import {
  CreateReminderInputSchema,
  ReminderStatusSchema,
  UpdateReminderInputSchema,
} from '@walkie-codie/shared-types';
import type { AssistantDataStore } from '../services/codie-store.js';

export interface RemindersRoutesDeps {
  assistantStore: AssistantDataStore;
  authenticate: preHandlerHookHandler;
}

const UuidParamSchema = z.object({
  id: z.string().uuid('Invalid reminder id'),
});

const ListRemindersQuerySchema = z.object({
  status: ReminderStatusSchema.optional(),
});

export async function registerRemindersRoutes(
  app: FastifyInstance,
  deps: RemindersRoutesDeps
): Promise<void> {
  app.get('/reminders', { preHandler: deps.authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) return reply.unauthorized();

    const query = ListRemindersQuerySchema.safeParse(request.query ?? {});
    if (!query.success) {
      return reply.badRequest('Invalid reminder status filter');
    }

    const reminders = await deps.assistantStore.listRemindersForUser(
      userId,
      query.data.status
    );
    return { reminders };
  });

  app.post('/reminders', { preHandler: deps.authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) return reply.unauthorized();

    const parsed = CreateReminderInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.badRequest(
        parsed.error.issues[0]?.message ?? 'Invalid reminder payload'
      );
    }

    const reminder = await deps.assistantStore.createReminder(userId, parsed.data);
    return reply.code(201).send(reminder);
  });

  app.patch<{ Params: { id: string } }>(
    '/reminders/:id',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) return reply.unauthorized();

      const params = UuidParamSchema.safeParse(request.params);
      if (!params.success) {
        return reply.badRequest('Invalid reminder ID format');
      }

      const parsed = UpdateReminderInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.badRequest(
          parsed.error.issues[0]?.message ?? 'Invalid reminder update payload'
        );
      }

      const updated = await deps.assistantStore.updateReminder(
        params.data.id,
        userId,
        parsed.data
      );
      if (!updated) {
        return reply.notFound('Reminder not found');
      }

      return updated;
    }
  );

  app.delete<{ Params: { id: string } }>(
    '/reminders/:id',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) return reply.unauthorized();

      const params = UuidParamSchema.safeParse(request.params);
      if (!params.success) {
        return reply.badRequest('Invalid reminder ID format');
      }

      const deleted = await deps.assistantStore.deleteReminder(params.data.id, userId);
      if (!deleted) {
        return reply.notFound('Reminder not found');
      }

      return { deleted: true, id: params.data.id };
    }
  );
}
