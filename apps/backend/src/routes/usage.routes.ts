import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type {
  CopilotPremiumUsage,
  UsageSummaryResponse,
} from '@walkie-codie/shared-types';
import type { DataStore } from '../services/data-store.js';
import type { GitHubService } from '../services/github-oauth.service.js';
import { decryptSecret } from '../utils/crypto.js';

export interface UsageRoutesDeps {
  store: DataStore;
  githubService: GitHubService;
  authenticate: preHandlerHookHandler;
  credentialEncryptionKey: string;
}

export async function registerUsageRoutes(
  app: FastifyInstance,
  deps: UsageRoutesDeps
): Promise<void> {
  app.get(
    '/usage',
    { preHandler: deps.authenticate },
    async (request, reply): Promise<UsageSummaryResponse | unknown> => {
      const authUser = request.authUser;
      if (!authUser) {
        return reply.unauthorized();
      }

      const metrics = await deps.store.getUserUsageMetrics(authUser.userId);

      const encryptedPat = await deps.store.getEncryptedUserCredential(
        authUser.userId,
        'github_copilot'
      );
      const encryptedOAuth = await deps.store.getEncryptedGithubToken(authUser.userId);
      const encryptedToken = encryptedPat ?? encryptedOAuth;

      let copilotPremiumUsage: CopilotPremiumUsage;
      if (!encryptedToken) {
        copilotPremiumUsage = {
          available: false,
          reason: 'Connect GitHub or Copilot PAT to check premium request usage; showing local task counts.',
        };
      } else {
        const token = decryptSecret(encryptedToken, deps.credentialEncryptionKey);
        copilotPremiumUsage = await deps.githubService.getCopilotPremiumUsage(
          token,
          authUser.githubUsername
        );
      }

      return {
        ...metrics,
        copilotPremiumUsage,
      };
    }
  );
}
