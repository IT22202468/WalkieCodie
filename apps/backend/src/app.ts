import fastify, { FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import sensible from '@fastify/sensible';
import websocket from '@fastify/websocket';
import { createDbClient } from '@walkie-codie/db';
import {
  createProviderResolver,
  type AgentTaskProvider,
  type CliRunStore,
} from '@walkie-codie/providers';
import type { HealthCheckResponse, ProviderId } from '@walkie-codie/shared-types';
import {
  env,
  parseAllowedLocalCliUsers,
  parseCsvSet,
} from './config/env.js';
import { createAuthPreHandler } from './middleware/auth.js';
import { registerAuthRoutes } from './routes/auth.routes.js';
import {
  registerCredentialsRoutes,
  type CredentialValidator,
} from './routes/credentials.routes.js';
import { registerDevicesRoutes } from './routes/devices.routes.js';
import { registerReposRoutes } from './routes/repos.routes.js';
import { registerTasksRoutes } from './routes/tasks.routes.js';
import {
  registerUsageRoutes,
  type ProviderQuotaFetcher,
} from './routes/usage.routes.js';
import { DrizzleDataStore, type DataStore } from './services/data-store.js';
import {
  OctokitGitHubService,
  type GitHubService,
} from './services/github-oauth.service.js';
import {
  FirebasePushSender,
  PushNotificationService,
  type PushSender,
} from './services/push.service.js';
import {
  SlidingWindowRateLimiter,
  type SlidingWindowRateLimiterOptions,
} from './services/rate-limit.service.js';
import { TaskPoller } from './services/task-poller.service.js';
import { TaskStreamHub } from './services/task-stream.service.js';

export interface BuildAppOptions {
  store?: DataStore;
  githubService?: GitHubService;
  getProvider?: (id: ProviderId) => AgentTaskProvider;
  fetchProviderQuotas?: ProviderQuotaFetcher;
  validateCredential?: CredentialValidator;
  pushSender?: PushSender;
  enablePoller?: boolean;
  pollerIntervalMs?: number;
  taskCreateRateLimit?: SlidingWindowRateLimiterOptions | false;
  allowedLocalCliUsers?: Set<string>;
  allowedCorsOrigins?: Set<string>;
  sandboxImage?: string;
  config?: {
    databaseUrl?: string;
    jwtSecret?: string;
    credentialEncryptionKey?: string;
    githubClientId?: string;
    githubClientSecret?: string;
    githubCallbackUrl?: string;
    firebaseServiceAccountKey?: string;
  };
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const app = fastify({
    logger: env.NODE_ENV !== 'test',
  });

  const allowedCorsOrigins =
    options.allowedCorsOrigins ?? parseCsvSet(env.ALLOWED_CORS_ORIGINS);
  await app.register(cors, {
    origin:
      allowedCorsOrigins.size > 0
        ? (origin, cb) => {
            if (!origin || allowedCorsOrigins.has(origin)) {
              cb(null, true);
              return;
            }
            cb(new Error('Origin not allowed by CORS'), false);
          }
        : env.NODE_ENV === 'production'
          ? false
          : true,
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
  });
  await app.register(sensible);
  await app.register(websocket);

  // Allow clients (e.g. Dio) to send empty body with Content-Type: application/json
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'string' },
    (_request, body, done) => {
      const text = typeof body === 'string' ? body.trim() : '';
      if (!text) {
        done(null, {});
        return;
      }
      try {
        done(null, JSON.parse(text));
      } catch (err) {
        const parseErr = err instanceof Error ? err : new Error('Invalid JSON');
        (parseErr as Error & { statusCode?: number }).statusCode = 400;
        done(parseErr, undefined);
      }
    }
  );

  const jwtSecret = options.config?.jwtSecret ?? env.JWT_SECRET;
  const credentialEncryptionKey =
    options.config?.credentialEncryptionKey ?? env.CREDENTIAL_ENCRYPTION_KEY;
  const githubClientId = options.config?.githubClientId ?? env.GITHUB_OAUTH_CLIENT_ID;
  const githubClientSecret =
    options.config?.githubClientSecret ?? env.GITHUB_OAUTH_CLIENT_SECRET;
  const githubCallbackUrl =
    options.config?.githubCallbackUrl ?? env.GITHUB_OAUTH_CALLBACK_URL;
  const firebaseServiceAccountKey =
    options.config?.firebaseServiceAccountKey ?? env.FIREBASE_SERVICE_ACCOUNT_KEY;

  const store =
    options.store ??
    new DrizzleDataStore(createDbClient(options.config?.databaseUrl ?? env.DATABASE_URL));
  const githubService = options.githubService ?? new OctokitGitHubService();
  const cliRunStore: CliRunStore | undefined =
    'saveRun' in store && typeof store.saveRun === 'function'
      ? (store as CliRunStore)
      : undefined;
  const sandboxImage = options.sandboxImage ?? env.LOCAL_CLI_SANDBOX_IMAGE;
  const defaultResolver = createProviderResolver({ cliRunStore, sandboxImage });
  const resolveProvider =
    options.getProvider ?? ((id: ProviderId) => defaultResolver.getProvider(id));
  const authenticate = createAuthPreHandler(jwtSecret);
  const allowedLocalCliUsers =
    options.allowedLocalCliUsers ??
    (env.NODE_ENV === 'test'
      ? undefined
      : parseAllowedLocalCliUsers(env.ALLOWED_LOCAL_CLI_USERS));

  const pushSender =
    options.pushSender ?? new FirebasePushSender(firebaseServiceAccountKey, app.log);
  const pushService = new PushNotificationService(store, pushSender, app.log);

  const streamHub = new TaskStreamHub();
  const taskRateLimiter =
    options.taskCreateRateLimit === false
      ? undefined
      : new SlidingWindowRateLimiter(
          options.taskCreateRateLimit ?? {
            maxRequests: env.TASK_CREATE_RATE_LIMIT_MAX,
            windowMs: env.TASK_CREATE_RATE_LIMIT_WINDOW_MS,
          }
        );
  const authRateLimiter =
    options.taskCreateRateLimit === false
      ? undefined
      : new SlidingWindowRateLimiter({
          maxRequests: 30,
          windowMs: 60_000,
        });
  const poller = new TaskPoller({
    store,
    getProvider: resolveProvider,
    credentialEncryptionKey,
    streamHub,
    pushService,
    intervalMs: options.pollerIntervalMs ?? 15_000,
    logger: app.log,
  });

  // Health check endpoint
  app.get('/health', async (): Promise<HealthCheckResponse> => {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      service: 'walkie-codie-backend',
    };
  });

  await registerAuthRoutes(app, {
    store,
    githubService,
    authenticate,
    rateLimiter: authRateLimiter,
    config: {
      githubClientId,
      githubClientSecret,
      githubCallbackUrl,
      jwtSecret,
      credentialEncryptionKey,
    },
  });

  await registerReposRoutes(app, {
    store,
    githubService,
    authenticate,
    credentialEncryptionKey,
  });

  await registerCredentialsRoutes(app, {
    store,
    authenticate,
    credentialEncryptionKey,
    validateCredential: options.validateCredential,
    rateLimiter: authRateLimiter,
    allowedLocalCliUsers,
  });

  await registerTasksRoutes(app, {
    store,
    githubService,
    getProvider: resolveProvider,
    poller,
    streamHub,
    pushService,
    rateLimiter: taskRateLimiter,
    authenticate,
    jwtSecret,
    credentialEncryptionKey,
    allowedLocalCliUsers,
  });

  await registerDevicesRoutes(app, {
    store,
    authenticate,
  });

  await registerUsageRoutes(app, {
    store,
    githubService,
    authenticate,
    credentialEncryptionKey,
    fetchProviderQuotas: options.fetchProviderQuotas,
    allowedLocalCliUsers,
  });

  if (cliRunStore && !options.getProvider && env.NODE_ENV !== 'test') {
    try {
      await defaultResolver.reconcileInterruptedRuns();
    } catch (err) {
      app.log.warn({ err }, 'Failed to reconcile interrupted CLI runs');
    }
  }

  const shouldEnablePoller = options.enablePoller ?? env.NODE_ENV !== 'test';
  if (shouldEnablePoller) {
    poller.start();
  }

  app.addHook('onClose', async () => {
    poller.stop();
    streamHub.closeAll();
  });

  return app;
}
