import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import {
  getClaudeQuotaAccountStatus,
  getGeminiAgyQuotaStatus,
} from '@walkie-codie/providers';
import type {
  ClaudeQuotaStatus,
  CopilotPremiumUsage,
  GeminiQuotaStatus,
  UsageSummaryResponse,
} from '@walkie-codie/shared-types';
import { env } from '../config/env.js';
import type { DataStore } from '../services/data-store.js';
import type { GitHubService } from '../services/github-oauth.service.js';
import { decryptSecret } from '../utils/crypto.js';
import { isLocalCliAuthorized } from '../utils/security.js';

export type ProviderQuotaFetcher = (params: {
  hasGeminiCred: boolean;
  hasClaudeCred: boolean;
  claudeSecret?: string;
}) => Promise<{
  geminiQuota: GeminiQuotaStatus;
  claudeAccount: Omit<
    ClaudeQuotaStatus,
    'tokensLast5Hours' | 'tokensLast7Days' | 'costLast7DaysUsd'
  >;
}>;

export interface UsageRoutesDeps {
  store: DataStore;
  githubService: GitHubService;
  authenticate: preHandlerHookHandler;
  credentialEncryptionKey: string;
  fetchProviderQuotas?: ProviderQuotaFetcher;
  allowedLocalCliUsers?: ReadonlySet<string>;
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

      const [
        metrics,
        encryptedPat,
        encryptedOAuth,
        encryptedGeminiCred,
        encryptedClaudeCred,
      ] = await Promise.all([
        deps.store.getUserUsageMetrics(authUser.userId),
        deps.store.getEncryptedUserCredential(authUser.userId, 'github_copilot'),
        deps.store.getEncryptedGithubToken(authUser.userId),
        deps.store.getEncryptedUserCredential(authUser.userId, 'gemini_antigravity'),
        deps.store.getEncryptedUserCredential(authUser.userId, 'claude_routine'),
      ]);

      const encryptedToken = encryptedPat ?? encryptedOAuth;
      const claudeSecret = encryptedClaudeCred
        ? decryptSecret(encryptedClaudeCred, deps.credentialEncryptionKey)
        : undefined;

      const copilotPromise: Promise<CopilotPremiumUsage> = !encryptedToken
        ? Promise.resolve({
            available: false,
            reason:
              'Connect GitHub or Copilot PAT to check premium request usage; showing local task counts.',
          })
        : deps.githubService.getCopilotPremiumUsage(
            decryptSecret(encryptedToken, deps.credentialEncryptionKey),
            authUser.githubUsername
          );

      const allowHostCliQuota =
        deps.allowedLocalCliUsers === undefined ||
        isLocalCliAuthorized(authUser.githubUsername, deps.allowedLocalCliUsers);

      const quotaPromise = !allowHostCliQuota
        ? Promise.resolve({
            geminiQuota: {
              available: false,
              buckets: [],
              reason:
                'Host CLI quota checks are restricted to allowlisted operators.',
            },
            claudeAccount: {
              available: false,
              reason:
                'Host CLI quota details are restricted to allowlisted operators; showing your WalkieCodie token spend.',
            },
          })
        : deps.fetchProviderQuotas
          ? deps.fetchProviderQuotas({
              hasGeminiCred: Boolean(encryptedGeminiCred),
              hasClaudeCred: Boolean(encryptedClaudeCred),
              claudeSecret,
            })
          : defaultProviderQuotaFetcher({
              hasGeminiCred: Boolean(encryptedGeminiCred),
              hasClaudeCred: Boolean(encryptedClaudeCred),
              claudeSecret,
            });

      const [copilotPremiumUsage, providerQuotas] = await Promise.all([
        copilotPromise,
        quotaPromise,
      ]);

      const claudeWindow = metrics.claudeWindowUsage ?? {
        tokensLast5Hours: 0,
        tokensLast7Days: 0,
        costLast7DaysUsd: 0,
      };

      const sanitizedClaudeAccount = allowHostCliQuota
        ? providerQuotas.claudeAccount
        : {
            available: providerQuotas.claudeAccount.available,
            reason: providerQuotas.claudeAccount.reason,
          };

      return {
        totalTasks: metrics.totalTasks,
        tasksThisMonth: metrics.tasksThisMonth,
        tasksLast30Days: metrics.tasksLast30Days,
        byStatus: metrics.byStatus,
        byProvider: metrics.byProvider,
        ...(metrics.tokenUsage ? { tokenUsage: metrics.tokenUsage } : {}),
        copilotPremiumUsage,
        geminiQuota: providerQuotas.geminiQuota,
        claudeQuota: {
          ...sanitizedClaudeAccount,
          tokensLast5Hours: claudeWindow.tokensLast5Hours,
          tokensLast7Days: claudeWindow.tokensLast7Days,
          costLast7DaysUsd: claudeWindow.costLast7DaysUsd,
        },
      };
    }
  );
}

const defaultProviderQuotaFetcher: ProviderQuotaFetcher = async ({
  hasGeminiCred,
  hasClaudeCred,
  claudeSecret,
}) => {
  if (env.NODE_ENV === 'test') {
    return {
      geminiQuota: {
        available: false,
        buckets: [],
        reason: hasGeminiCred
          ? 'Gemini CLI quota check skipped in test mode.'
          : 'Enable Gemini (Antigravity) to view live 5-hour & weekly quotas.',
      },
      claudeAccount: {
        available: false,
        reason: hasClaudeCred
          ? 'Claude CLI status check skipped in test mode.'
          : 'Connect Claude Code to view subscription tier & token spend.',
      },
    };
  }

  const [geminiQuota, claudeAccount] = await Promise.all([
    hasGeminiCred
      ? getGeminiAgyQuotaStatus()
      : Promise.resolve<GeminiQuotaStatus>({
          available: false,
          buckets: [],
          reason:
            'Enable Gemini (Antigravity) in settings to view live 5-hour & weekly quotas.',
        }),
    hasClaudeCred
      ? getClaudeQuotaAccountStatus({ credentialSecret: claudeSecret })
      : Promise.resolve({
          available: false,
          reason:
            'Connect Claude Code in settings to view subscription tier & token spend.',
        }),
  ]);

  return { geminiQuota, claudeAccount };
};
