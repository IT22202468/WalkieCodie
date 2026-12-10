import { randomUUID } from 'node:crypto';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { DataStore } from '../services/data-store.js';
import type { GitHubService } from '../services/github-oauth.service.js';
import {
  signOAuthState,
  signSessionToken,
  verifyOAuthState,
} from '../services/jwt.service.js';
import type { SlidingWindowRateLimiter } from '../services/rate-limit.service.js';
import { encryptSecret } from '../utils/crypto.js';
import { sanitizePublicErrorMessage } from '../utils/security.js';

export interface AuthRoutesDeps {
  store: DataStore;
  githubService: GitHubService;
  authenticate: preHandlerHookHandler;
  rateLimiter?: SlidingWindowRateLimiter;
  config: {
    githubClientId?: string;
    githubClientSecret?: string;
    githubCallbackUrl: string;
    jwtSecret: string;
    credentialEncryptionKey: string;
  };
}

const DEFAULT_MOBILE_REDIRECT_URI = 'walkiecodie://auth/callback';

function isAllowedRedirectUri(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    if (parsed.protocol === 'walkiecodie:') {
      return true;
    }
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function appendQueryParams(baseUri: string, params: Record<string, string>): string {
  const url = new URL(baseUri);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return url.toString();
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  deps: AuthRoutesDeps
): Promise<void> {
  const consumedStateNonces = new Map<string, number>();

  const pruneConsumedNonces = () => {
    const now = Date.now();
    for (const [nonce, expiresAt] of consumedStateNonces.entries()) {
      if (expiresAt <= now) {
        consumedStateNonces.delete(nonce);
      }
    }
  };

  app.get<{
    Querystring: { redirect_uri?: string; mode?: string };
  }>('/auth/github/login', async (request, reply) => {
    if (deps.rateLimiter) {
      const limit = deps.rateLimiter.consume(`auth:${request.ip}`);
      if (!limit.allowed) {
        reply.header('Retry-After', String(limit.retryAfterSeconds));
        return reply.code(429).send({
          statusCode: 429,
          error: 'Too Many Requests',
          message: `Too many authentication attempts. Retry in ${limit.retryAfterSeconds}s.`,
        });
      }
    }

    const { githubClientId, githubCallbackUrl, jwtSecret } = deps.config;
    if (!githubClientId) {
      return reply.serviceUnavailable('GitHub OAuth is not configured on this server');
    }

    const requestedRedirect = request.query.redirect_uri ?? DEFAULT_MOBILE_REDIRECT_URI;
    if (!isAllowedRedirectUri(requestedRedirect)) {
      return reply.badRequest('Invalid redirect_uri');
    }

    const state = await signOAuthState(
      {
        redirectUri: requestedRedirect,
        nonce: randomUUID(),
      },
      jwtSecret
    );

    const authorizeUrl = deps.githubService.buildAuthorizeUrl({
      clientId: githubClientId,
      callbackUrl: githubCallbackUrl,
      state,
    });

    if (request.query.mode === 'json') {
      return { authorizeUrl };
    }

    return reply.redirect(authorizeUrl);
  });

  app.get<{
    Querystring: { code?: string; state?: string; error?: string; error_description?: string };
  }>('/auth/github/callback', async (request, reply) => {
    if (deps.rateLimiter) {
      const limit = deps.rateLimiter.consume(`auth:${request.ip}`);
      if (!limit.allowed) {
        reply.header('Retry-After', String(limit.retryAfterSeconds));
        return reply.code(429).send({
          statusCode: 429,
          error: 'Too Many Requests',
          message: `Too many authentication attempts. Retry in ${limit.retryAfterSeconds}s.`,
        });
      }
    }

    const {
      githubClientId,
      githubClientSecret,
      githubCallbackUrl,
      jwtSecret,
      credentialEncryptionKey,
    } = deps.config;

    if (!githubClientId || !githubClientSecret) {
      return reply.serviceUnavailable('GitHub OAuth is not configured on this server');
    }

    const { code, state, error, error_description } = request.query;

    let redirectUri = DEFAULT_MOBILE_REDIRECT_URI;
    if (state) {
      try {
        const verifiedState = await verifyOAuthState(state, jwtSecret);
        pruneConsumedNonces();
        if (consumedStateNonces.has(verifiedState.nonce)) {
          return reply.badRequest('OAuth state has already been used');
        }
        consumedStateNonces.set(verifiedState.nonce, Date.now() + 15 * 60_000);
        if (isAllowedRedirectUri(verifiedState.redirectUri)) {
          redirectUri = verifiedState.redirectUri;
        }
      } catch {
        return reply.badRequest('Invalid or expired OAuth state');
      }
    } else {
      return reply.badRequest('Missing OAuth state');
    }

    if (error) {
      const target = appendQueryParams(redirectUri, {
        error: error_description || error,
      });
      return reply.redirect(target);
    }

    if (!code) {
      const target = appendQueryParams(redirectUri, {
        error: 'Missing authorization code from GitHub',
      });
      return reply.redirect(target);
    }

    try {
      const githubAccessToken = await deps.githubService.exchangeCodeForToken({
        clientId: githubClientId,
        clientSecret: githubClientSecret,
        code,
        callbackUrl: githubCallbackUrl,
      });

      const profile = await deps.githubService.getAuthenticatedUser(githubAccessToken);
      const encryptedGithubToken = encryptSecret(
        githubAccessToken,
        credentialEncryptionKey
      );

      const user = await deps.store.upsertGitHubUser({
        githubUserId: profile.githubUserId,
        githubUsername: profile.githubUsername,
        avatarUrl: profile.avatarUrl,
        encryptedGithubToken,
      });

      const sessionToken = await signSessionToken(
        {
          userId: user.id,
          githubUsername: user.githubUsername,
        },
        jwtSecret
      );

      return reply.redirect(
        appendQueryParams(redirectUri, {
          token: sessionToken,
        })
      );
    } catch (err) {
      request.log.error(err, 'GitHub OAuth callback failed');
      const message = sanitizePublicErrorMessage(err, 'GitHub authentication failed');
      return reply.redirect(appendQueryParams(redirectUri, { error: message }));
    }
  });

  app.get('/me', { preHandler: deps.authenticate }, async (request, reply) => {
    const authUser = request.authUser;
    if (!authUser) {
      return reply.unauthorized();
    }

    const user = await deps.store.findUserById(authUser.userId);
    if (!user) {
      return reply.unauthorized('User session no longer exists');
    }

    return user;
  });
}
