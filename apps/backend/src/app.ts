import fastify, { FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import sensible from '@fastify/sensible';
import type { HealthCheckResponse } from '@walkie-codie/shared-types';

export async function buildApp(): Promise<FastifyInstance> {
  const app = fastify({
    logger: true,
  });

  await app.register(cors, {
    origin: true,
  });

  await app.register(sensible);

  // Health check endpoint
  app.get('/health', async (): Promise<HealthCheckResponse> => {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      service: 'walkie-codie-backend',
    };
  });

  return app;
}
