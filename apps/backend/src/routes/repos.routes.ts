import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import {
  ConnectRepoInputSchema,
  type DeploymentViewResponse,
} from '@walkie-codie/shared-types';
import type { DataStore } from '../services/data-store.js';
import type { GitHubService } from '../services/github-oauth.service.js';
import { decryptSecret } from '../utils/crypto.js';

export interface ReposRoutesDeps {
  store: DataStore;
  githubService: GitHubService;
  authenticate: preHandlerHookHandler;
  credentialEncryptionKey: string;
}

async function resolveUserGithubToken(
  store: DataStore,
  userId: string,
  encryptionKey: string
): Promise<string | null> {
  const encrypted = await store.getEncryptedGithubToken(userId);
  if (!encrypted) {
    return null;
  }
  return decryptSecret(encrypted, encryptionKey);
}

export async function registerReposRoutes(
  app: FastifyInstance,
  deps: ReposRoutesDeps
): Promise<void> {
  app.get<{ Querystring: { q?: string } }>(
    '/repos',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) {
        return reply.unauthorized();
      }

      const githubToken = await resolveUserGithubToken(
        deps.store,
        userId,
        deps.credentialEncryptionKey
      );
      if (!githubToken) {
        return reply.unauthorized('GitHub login token missing; please sign in again');
      }

      try {
        const repos = await deps.githubService.listUserRepos(githubToken, request.query.q);
        return { repos };
      } catch (err) {
        request.log.error(err, 'Failed to list GitHub repos');
        return reply.badGateway('Failed to fetch repositories from GitHub');
      }
    }
  );

  app.get<{ Params: { owner: string; repo: string } }>(
    '/repos/:owner/:repo/branches',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) {
        return reply.unauthorized();
      }

      const githubToken = await resolveUserGithubToken(
        deps.store,
        userId,
        deps.credentialEncryptionKey
      );
      if (!githubToken) {
        return reply.unauthorized('GitHub login token missing; please sign in again');
      }

      try {
        const branches = await deps.githubService.listRepoBranches(
          githubToken,
          request.params.owner,
          request.params.repo
        );
        return { branches };
      } catch (err) {
        request.log.error(err, 'Failed to list branches from GitHub');
        return reply.badGateway('Failed to fetch repository branches from GitHub');
      }
    }
  );

  app.get<{
    Params: { owner: string; repo: string };
    Querystring: { ref?: string };
  }>(
    '/repos/:owner/:repo/deployments',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) {
        return reply.unauthorized();
      }

      const githubToken = await resolveUserGithubToken(
        deps.store,
        userId,
        deps.credentialEncryptionKey
      );
      if (!githubToken) {
        return reply.unauthorized('GitHub login token missing; please sign in again');
      }

      const { owner, repo } = request.params;
      try {
        if (deps.githubService.getDeploymentView) {
          return await deps.githubService.getDeploymentView({
            accessToken: githubToken,
            owner,
            repo,
            ref: request.query.ref,
          });
        }
        return {
          repoFullName: `${owner}/${repo}`,
          ref: request.query.ref ?? null,
          prNumber: null,
          deployments: [],
          checks: [],
        } satisfies DeploymentViewResponse;
      } catch (err) {
        request.log.error(err, 'Failed to fetch repo deployments from GitHub');
        return reply.badGateway('Failed to fetch repository deployments from GitHub');
      }
    }
  );

  app.get(
    '/repos/connected',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) {
        return reply.unauthorized();
      }

      const connected = await deps.store.listConnectedRepos(userId);
      return { repos: connected };
    }
  );

  app.post(
    '/repos',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) {
        return reply.unauthorized();
      }

      const parsed = ConnectRepoInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.badRequest(parsed.error.issues[0]?.message ?? 'Invalid repository payload');
      }

      let payload = parsed.data;
      if (deps.githubService.verifyRepoAccess) {
        const githubToken = await resolveUserGithubToken(
          deps.store,
          userId,
          deps.credentialEncryptionKey
        );
        if (!githubToken) {
          return reply.unauthorized('GitHub login token missing; please sign in again');
        }
        const [owner, repo] = parsed.data.fullName.split('/');
        try {
          const verified = await deps.githubService.verifyRepoAccess(
            githubToken,
            owner,
            repo
          );
          payload = {
            githubRepoId: verified.githubRepoId,
            fullName: verified.fullName,
            defaultBranch: parsed.data.defaultBranch || verified.defaultBranch,
          };
        } catch {
          return reply.forbidden(
            `You do not have GitHub access to ${parsed.data.fullName}`
          );
        }
      }

      const saved = await deps.store.upsertConnectedRepo(userId, payload);
      return reply.code(201).send(saved);
    }
  );
}
