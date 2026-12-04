import fastify, { FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import sensible from '@fastify/sensible';
import websocket from '@fastify/websocket';
import { createDbClient } from '@walkie-codie/db';
import {
  createProviderResolver,
  type AgentTaskProvider,
  type CliRunStore,
} from '@walkie-codie/providers';
import type { HealthCheckResponse, ProviderId } from '@walkie-codie/shared-types';
import { env } from './config/env.js';
import { createAuthPreHandler } from './middleware/auth.js';
import { registerAssistantRoutes } from './routes/assistant.routes.js';
import { registerArtifactsRoutes } from './routes/artifacts.routes.js';
import { registerAuthRoutes } from './routes/auth.routes.js';
import {
  registerCredentialsRoutes,
  type CredentialValidator,
} from './routes/credentials.routes.js';
import { registerDevicesRoutes } from './routes/devices.routes.js';
import { registerFilesRoutes } from './routes/files.routes.js';
import { registerInboxRoutes } from './routes/inbox.routes.js';
import { registerMemoriesRoutes } from './routes/memories.routes.js';
import { registerRemindersRoutes } from './routes/reminders.routes.js';
import { registerReposRoutes } from './routes/repos.routes.js';
import { registerTasksRoutes } from './routes/tasks.routes.js';
import { registerUsageRoutes } from './routes/usage.routes.js';
import {
  CodieArtifactService,
  type MermaidSvgRenderer,
} from './services/codie-artifact.service.js';
import { CalendarService, type IcsFetcher } from './services/calendar.service.js';
import {
  CodieAssistantService,
  ProviderBackedAssistantResponder,
  type AssistantLlmResponder,
} from './services/codie-assistant.service.js';
import { InboxService, type GmailClient } from './services/inbox.service.js';
import { PersonalFileService } from './services/personal-file.service.js';
import {
  InMemoryAssistantStore,
  isAssistantDataStore,
  isCliRunStore,
  type AssistantDataStore,
} from './services/codie-store.js';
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
import { ReminderScheduler } from './services/reminder-scheduler.service.js';
import { TaskPoller } from './services/task-poller.service.js';
import { TaskStreamHub } from './services/task-stream.service.js';

export interface BuildAppOptions {
  store?: DataStore;
  cliRunStore?: CliRunStore;
  assistantStore?: AssistantDataStore;
  assistantLlmResponder?: AssistantLlmResponder;
  mermaidRenderer?: MermaidSvgRenderer;
  githubService?: GitHubService;
  gmailClient?: GmailClient;
  fetchCalendarIcs?: IcsFetcher;
  getProvider?: (id: ProviderId) => AgentTaskProvider;
  validateCredential?: CredentialValidator;
  pushSender?: PushSender;
  enablePoller?: boolean;
  pollerIntervalMs?: number;
  enableReminderScheduler?: boolean;
  reminderIntervalMs?: number;
  taskCreateRateLimit?: SlidingWindowRateLimiterOptions | false;
  config?: {
    databaseUrl?: string;
    jwtSecret?: string;
    credentialEncryptionKey?: string;
    githubClientId?: string;
    githubClientSecret?: string;
    githubCallbackUrl?: string;
    googleClientId?: string;
    googleClientSecret?: string;
    googleCallbackUrl?: string;
    firebaseServiceAccountKey?: string;
  };
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const app = fastify({
    logger: env.NODE_ENV !== 'test',
    bodyLimit: 12 * 1024 * 1024, // 12 MB to support base64-encoded document uploads
  });

  await app.register(cors, {
    origin: true,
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
  const googleClientId = options.config?.googleClientId ?? env.GOOGLE_OAUTH_CLIENT_ID;
  const googleClientSecret =
    options.config?.googleClientSecret ?? env.GOOGLE_OAUTH_CLIENT_SECRET;
  const googleCallbackUrl =
    options.config?.googleCallbackUrl ?? env.GOOGLE_OAUTH_CALLBACK_URL;
  const firebaseServiceAccountKey =
    options.config?.firebaseServiceAccountKey ?? env.FIREBASE_SERVICE_ACCOUNT_KEY;

  const store =
    options.store ??
    new DrizzleDataStore(createDbClient(options.config?.databaseUrl ?? env.DATABASE_URL));
  const cliRunStore =
    options.cliRunStore ?? (isCliRunStore(store) ? store : undefined);
  const assistantStore =
    options.assistantStore ??
    (isAssistantDataStore(store) ? store : new InMemoryAssistantStore());
  const githubService = options.githubService ?? new OctokitGitHubService();
  const providerResolver = createProviderResolver({ cliRunStore });
  const resolveProvider = options.getProvider ?? providerResolver.getProvider;
  const authenticate = createAuthPreHandler(jwtSecret);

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
  const poller = new TaskPoller({
    store,
    getProvider: resolveProvider,
    credentialEncryptionKey,
    streamHub,
    pushService,
    intervalMs: options.pollerIntervalMs ?? 15_000,
    logger: app.log,
  });
  const llmResponder =
    options.assistantLlmResponder ??
    new ProviderBackedAssistantResponder(store, credentialEncryptionKey);
  const artifactService = new CodieArtifactService({
    store,
    assistantStore,
    githubService,
    credentialEncryptionKey,
    llmResponder,
    mermaidRenderer: options.mermaidRenderer,
  });
  const fileService = new PersonalFileService({
    assistantStore,
    llmResponder,
  });
  const calendarService = new CalendarService({
    assistantStore,
    credentialEncryptionKey,
    fetchIcs: options.fetchCalendarIcs,
  });
  const inboxService = new InboxService({
    assistantStore,
    llmResponder,
    credentialEncryptionKey,
    gmailClient: options.gmailClient,
    googleClientId,
    googleClientSecret,
  });
  const assistantService = new CodieAssistantService({
    store,
    assistantStore,
    getProvider: resolveProvider,
    credentialEncryptionKey,
    rateLimiter: taskRateLimiter,
    llmResponder,
    artifactGenerator: artifactService,
    fileService,
    inboxService,
    calendarService,
  });
  const reminderScheduler = new ReminderScheduler({
    assistantStore,
    pushService,
    intervalMs: options.reminderIntervalMs ?? 30_000,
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
  });

  await registerAssistantRoutes(app, {
    assistantStore,
    assistantService,
    authenticate,
  });

  await registerRemindersRoutes(app, {
    assistantStore,
    authenticate,
  });

  await registerMemoriesRoutes(app, {
    assistantStore,
    authenticate,
  });

  await registerArtifactsRoutes(app, {
    assistantStore,
    artifactService,
    rateLimiter: taskRateLimiter,
    authenticate,
  });

  await registerFilesRoutes(app, {
    assistantStore,
    fileService,
    authenticate,
  });

  await registerInboxRoutes(app, {
    assistantStore,
    inboxService,
    calendarService,
    authenticate,
    rateLimiter: taskRateLimiter,
    config: {
      googleClientId,
      googleClientSecret,
      googleCallbackUrl,
      jwtSecret,
    },
  });

  const shouldEnablePoller = options.enablePoller ?? env.NODE_ENV !== 'test';
  if (shouldEnablePoller) {
    try {
      const reconciled = await providerResolver.reconcileInterruptedRuns();
      if (reconciled > 0) {
        app.log.warn(
          { reconciled },
          'Marked interrupted CLI worker runs from previous session as failed'
        );
      }
    } catch (err) {
      app.log.warn({ err }, 'Could not reconcile interrupted CLI runs on startup');
    }
    poller.start();
  }

  const shouldEnableReminderScheduler =
    options.enableReminderScheduler ?? env.NODE_ENV !== 'test';
  if (shouldEnableReminderScheduler) {
    reminderScheduler.start();
  }

  app.addHook('onClose', async () => {
    poller.stop();
    reminderScheduler.stop();
    streamHub.closeAll();
  });

  return app;
}
