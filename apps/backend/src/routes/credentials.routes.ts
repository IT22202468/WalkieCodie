import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import {
  ProviderIdSchema,
  StoreCredentialBodySchema,
  type ProviderId,
} from '@walkie-codie/shared-types';
import type { DataStore } from '../services/data-store.js';
import { encryptSecret } from '../utils/crypto.js';

export type CredentialValidator = (
  provider: ProviderId,
  secret: string
) => Promise<void>;

export interface CredentialsRoutesDeps {
  store: DataStore;
  authenticate: preHandlerHookHandler;
  credentialEncryptionKey: string;
  validateCredential?: CredentialValidator;
}

export async function defaultValidateCredential(
  provider: ProviderId,
  secret: string
): Promise<void> {
  if (provider !== 'github_copilot') {
    return;
  }

  const response = await fetch('https://api.github.com/octocat', {
    method: 'GET',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${secret}`,
      'X-GitHub-Api-Version': '2026-03-10',
    },
  });

  if (response.status === 401) {
    throw new Error('GitHub rejected this PAT (401 Bad credentials).');
  }
}

export async function registerCredentialsRoutes(
  app: FastifyInstance,
  deps: CredentialsRoutesDeps
): Promise<void> {
  const validateCredential = deps.validateCredential ?? defaultValidateCredential;

  app.get(
    '/credentials',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) {
        return reply.unauthorized();
      }

      const credentials = await deps.store.listUserCredentials(userId);
      return { credentials };
    }
  );

  app.post<{ Params: { provider: string } }>(
    '/credentials/:provider',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) {
        return reply.unauthorized();
      }

      const providerResult = ProviderIdSchema.safeParse(request.params.provider);
      if (!providerResult.success) {
        return reply.badRequest(`Unsupported provider: ${request.params.provider}`);
      }

      const bodyResult = StoreCredentialBodySchema.safeParse(request.body);
      if (!bodyResult.success) {
        return reply.badRequest(
          bodyResult.error.issues[0]?.message ?? 'Invalid credential payload'
        );
      }

      const provider = providerResult.data;
      const secret = bodyResult.data.secret;

      try {
        await validateCredential(provider, secret);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Credential validation failed';
        return reply.badRequest(message);
      }

      const encryptedSecret = encryptSecret(secret, deps.credentialEncryptionKey);
      const saved = await deps.store.upsertUserCredential(
        userId,
        provider,
        encryptedSecret
      );

      return reply.code(201).send(saved);
    }
  );

  app.delete<{ Params: { provider: string } }>(
    '/credentials/:provider',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) {
        return reply.unauthorized();
      }

      const providerResult = ProviderIdSchema.safeParse(request.params.provider);
      if (!providerResult.success) {
        return reply.badRequest(`Unsupported provider: ${request.params.provider}`);
      }

      const deleted = await deps.store.deleteUserCredential(
        userId,
        providerResult.data
      );
      return { deleted };
    }
  );
}
