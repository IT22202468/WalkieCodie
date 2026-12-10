import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import {
  parseAntigravityConfig,
  parseClaudeCredential,
  resolveAgyBinary,
  resolveClaudeBinary,
} from '@walkie-codie/providers';
import {
  ProviderIdSchema,
  StoreCredentialBodySchema,
  type ProviderId,
} from '@walkie-codie/shared-types';
import type { DataStore } from '../services/data-store.js';
import type { SlidingWindowRateLimiter } from '../services/rate-limit.service.js';
import { encryptSecret } from '../utils/crypto.js';
import {
  isLocalCliAuthorized,
  sanitizePublicErrorMessage,
} from '../utils/security.js';

export type CredentialValidator = (
  provider: ProviderId,
  secret: string
) => Promise<void>;

export interface CredentialsRoutesDeps {
  store: DataStore;
  authenticate: preHandlerHookHandler;
  credentialEncryptionKey: string;
  validateCredential?: CredentialValidator;
  rateLimiter?: SlidingWindowRateLimiter;
  allowedLocalCliUsers?: ReadonlySet<string>;
}

export async function defaultValidateCredential(
  provider: ProviderId,
  secret: string
): Promise<void> {
  if (provider === 'github_copilot') {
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
    return;
  }

  if (provider === 'claude_routine') {
    const parsed = parseClaudeCredential(secret);
    if (parsed.mode === 'routine_trigger') {
      return;
    }

    if (parsed.mode === 'claude_cli') {
      const claudeBin = await resolveClaudeBinary();
      const execFileAsync = promisify(execFile);
      let stdout = '';
      try {
        const res = await execFileAsync(claudeBin, ['auth', 'status'], { timeout: 5000 });
        stdout = res.stdout;
      } catch (err) {
        const errStdout =
          err && typeof err === 'object' && 'stdout' in err
            ? String((err as { stdout?: unknown }).stdout ?? '')
            : '';
        if (!errStdout.trim()) {
          throw new Error(
            `Claude Code CLI ("${claudeBin}") is not available or failed on the backend host.`
          );
        }
        stdout = errStdout;
      }

      try {
        const status = JSON.parse(stdout) as { loggedIn?: boolean };
        if (status.loggedIn !== true) {
          throw new Error(
            'Claude Code CLI is not signed in. Run "claude auth login" on your Mac with your Claude Max account first.'
          );
        }
      } catch (err) {
        if (err instanceof Error && err.message.includes('not signed in')) {
          throw err;
        }
        throw new Error('Unable to verify Claude Code CLI authentication status.');
      }
      return;
    }

    const response = await fetch('https://api.anthropic.com/v1/models?limit=1', {
      method: 'GET',
      headers: {
        'x-api-key': parsed.apiKey,
        'anthropic-version': '2023-06-01',
      },
    });

    if (response.status === 401 || response.status === 403) {
      throw new Error(`Anthropic rejected this API key (${response.status}).`);
    }
    return;
  }

  if (provider === 'gemini_antigravity') {
    parseAntigravityConfig(secret);
    const agyBin = await resolveAgyBinary();
    const execFileAsync = promisify(execFile);
    try {
      await execFileAsync(agyBin, ['--help'], { timeout: 5000 });
    } catch (err) {
      throw new Error(
        `Antigravity CLI ("${agyBin}") is not available or failed on the backend host: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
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

      if (deps.rateLimiter) {
        const limit = deps.rateLimiter.consume(`cred:${userId}`);
        if (!limit.allowed) {
          reply.header('Retry-After', String(limit.retryAfterSeconds));
          return reply.code(429).send({
            statusCode: 429,
            error: 'Too Many Requests',
            message: `Too many credential updates. Retry in ${limit.retryAfterSeconds}s.`,
          });
        }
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

      const requiresLocalCli =
        provider === 'gemini_antigravity' ||
        (provider === 'claude_routine' &&
          (() => {
            try {
              return parseClaudeCredential(secret).mode === 'claude_cli';
            } catch {
              return false;
            }
          })());

      if (
        requiresLocalCli &&
        deps.allowedLocalCliUsers !== undefined &&
        !isLocalCliAuthorized(
          request.authUser?.githubUsername,
          deps.allowedLocalCliUsers
        )
      ) {
        return reply.forbidden(
          'Local host CLI providers are restricted to allowlisted operator accounts (ALLOWED_LOCAL_CLI_USERS).'
        );
      }

      try {
        await validateCredential(provider, secret);
      } catch (err) {
        return reply.badRequest(
          sanitizePublicErrorMessage(err, 'Credential validation failed')
        );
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
