import { randomUUID } from 'node:crypto';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { DataStore } from '../services/data-store.js';
import type { GitHubService } from '../services/github-oauth.service.js';
import {
  signOAuthState,
  signSessionToken,
  verifyOAuthState,
} from '../services/jwt.service.js';
import { encryptSecret } from '../utils/crypto.js';

export interface AuthRoutesDeps {
  store: DataStore;
  githubService: GitHubService;
  authenticate: preHandlerHookHandler;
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
  app.get<{
    Querystring: { redirect_uri?: string; mode?: string };
  }>('/auth/github/login', async (request, reply) => {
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
      const message = err instanceof Error ? err.message : 'GitHub authentication failed';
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
