import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import {
  ArtifactKindSchema,
  CommitArtifactInputSchema,
  GenerateArtifactInputSchema,
} from '@walkie-codie/shared-types';
import type { CodieArtifactService } from '../services/codie-artifact.service.js';
import type { AssistantDataStore } from '../services/codie-store.js';
import type { SlidingWindowRateLimiter } from '../services/rate-limit.service.js';

export interface ArtifactsRoutesDeps {
  assistantStore: AssistantDataStore;
  artifactService: CodieArtifactService;
  rateLimiter?: SlidingWindowRateLimiter;
  authenticate: preHandlerHookHandler;
}

const UuidParamSchema = z.object({
  id: z.string().uuid('Invalid artifact id'),
});

const ListArtifactsQuerySchema = z.object({
  kind: ArtifactKindSchema.optional(),
});

export async function registerArtifactsRoutes(
  app: FastifyInstance,
  deps: ArtifactsRoutesDeps
): Promise<void> {
  app.get('/artifacts', { preHandler: deps.authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) return reply.unauthorized();

    const query = ListArtifactsQuerySchema.safeParse(request.query ?? {});
    if (!query.success) {
      return reply.badRequest('Invalid artifact kind filter');
    }

    const artifacts = await deps.assistantStore.listArtifactsForUser(
      userId,
      query.data.kind
    );
    return { artifacts };
  });

  app.get<{ Params: { id: string } }>(
    '/artifacts/:id',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) return reply.unauthorized();

      const params = UuidParamSchema.safeParse(request.params);
      if (!params.success) {
        return reply.badRequest('Invalid artifact ID format');
      }

      const artifact = await deps.assistantStore.findArtifactForUser(
        params.data.id,
        userId
      );
      if (!artifact) {
        return reply.notFound('Artifact not found');
      }

      return artifact;
    }
  );

  app.post(
    '/artifacts/generate',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) return reply.unauthorized();

      if (deps.rateLimiter) {
        const limit = deps.rateLimiter.consume(userId);
        if (!limit.allowed) {
          reply.header('Retry-After', String(limit.retryAfterSeconds));
          return reply.code(429).send({
            statusCode: 429,
            error: 'Too Many Requests',
            message: `Artifact generation rate limit exceeded. Please retry in ${limit.retryAfterSeconds}s.`,
          });
        }
      }

      const parsed = GenerateArtifactInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.badRequest(
          parsed.error.issues[0]?.message ?? 'Invalid artifact generation payload'
        );
      }

      const artifact = await deps.artifactService.generate(userId, parsed.data);
      return reply.code(201).send(artifact);
    }
  );

  app.post<{ Params: { id: string } }>(
    '/artifacts/:id/commit',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) return reply.unauthorized();

      const params = UuidParamSchema.safeParse(request.params);
      if (!params.success) {
        return reply.badRequest('Invalid artifact ID format');
      }

      const parsed = CommitArtifactInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.badRequest(
          parsed.error.issues[0]?.message ?? 'Invalid commit export payload'
        );
      }

      try {
        return await deps.artifactService.commitToRepo(
          userId,
          params.data.id,
          parsed.data
        );
      } catch (err) {
        const statusCode = (err as { statusCode?: number })?.statusCode;
        const message =
          err instanceof Error ? err.message : 'Failed committing artifact to GitHub';
        if (statusCode === 404) return reply.notFound(message);
        if (statusCode === 401) return reply.unauthorized(message);
        return reply.badGateway(message);
      }
    }
  );

  app.delete<{ Params: { id: string } }>(
    '/artifacts/:id',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) return reply.unauthorized();

      const params = UuidParamSchema.safeParse(request.params);
      if (!params.success) {
        return reply.badRequest('Invalid artifact ID format');
      }

      const deleted = await deps.assistantStore.deleteArtifactForUser(
        params.data.id,
        userId
      );
      if (!deleted) {
        return reply.notFound('Artifact not found');
      }

      return { deleted: true, id: params.data.id };
    }
  );
}
