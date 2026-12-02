import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import {
  DeletePushTokenInputSchema,
  RegisterPushTokenInputSchema,
} from '@walkie-codie/shared-types';
import type { DataStore } from '../services/data-store.js';

export interface DevicesRoutesDeps {
  store: DataStore;
  authenticate: preHandlerHookHandler;
}

export async function registerDevicesRoutes(
  app: FastifyInstance,
  deps: DevicesRoutesDeps
): Promise<void> {
  app.post(
    '/devices/push-token',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) {
        return reply.unauthorized();
      }

      const parsed = RegisterPushTokenInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.badRequest(
          parsed.error.issues[0]?.message ?? 'Invalid push token payload'
        );
      }

      const saved = await deps.store.upsertDevicePushToken(userId, parsed.data);
      return reply.code(201).send(saved);
    }
  );

  app.delete(
    '/devices/push-token',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) {
        return reply.unauthorized();
      }

      const parsed = DeletePushTokenInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.badRequest(
          parsed.error.issues[0]?.message ?? 'Push token is required'
        );
      }

      const deleted = await deps.store.deleteDevicePushToken(
        userId,
        parsed.data.token
      );
      return { deleted };
    }
  );
}
