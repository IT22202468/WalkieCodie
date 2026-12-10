import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { parseClaudeCredential, type AgentTaskProvider } from '@walkie-codie/providers';
import {
  ApproveTaskInputSchema,
  CreateTaskInputSchema,
  FollowupTaskInputSchema,
  type DeploymentViewResponse,
  type ProviderId,
  type TaskDiffResponse,
  type TaskEffort,
  type TaskMode,
  type TaskStatus,
} from '@walkie-codie/shared-types';
import type { DataStore, TaskDetailRecord } from '../services/data-store.js';
import type { GitHubService } from '../services/github-oauth.service.js';
import { verifySessionToken } from '../services/jwt.service.js';
import type { PushNotificationService } from '../services/push.service.js';
import type { SlidingWindowRateLimiter } from '../services/rate-limit.service.js';
import type { TaskPoller } from '../services/task-poller.service.js';
import type { TaskStreamHub } from '../services/task-stream.service.js';
import { decryptSecret } from '../utils/crypto.js';
import { parsePullRequestUrl } from '../utils/github-pr.js';
import {
  doesPrBelongToTaskRepo,
  isLocalCliAuthorized,
  sanitizePublicErrorMessage,
} from '../utils/security.js';

export interface TasksRoutesDeps {
  store: DataStore;
  githubService: GitHubService;
  getProvider: (id: ProviderId) => AgentTaskProvider;
  poller: TaskPoller;
  streamHub: TaskStreamHub;
  pushService?: PushNotificationService;
  rateLimiter?: SlidingWindowRateLimiter;
  authenticate: preHandlerHookHandler;
  jwtSecret: string;
  credentialEncryptionKey: string;
  allowedLocalCliUsers?: ReadonlySet<string>;
}

const UuidParamSchema = z.object({
  id: z.string().uuid('Invalid task id'),
});

const TERMINAL_STATUSES: ReadonlySet<TaskStatus> = new Set([
  'completed',
  'failed',
  'timed_out',
  'cancelled',
]);

const RETRYABLE_STATUSES: ReadonlySet<TaskStatus> = new Set([
  'failed',
  'timed_out',
  'cancelled',
]);

function checkRateLimit(
  limiter: SlidingWindowRateLimiter | undefined,
  key: string,
  reply: FastifyReply
): boolean {
  if (!limiter) {
    return true;
  }
  const limitResult = limiter.consume(key);
  if (!limitResult.allowed) {
    reply.header('Retry-After', String(limitResult.retryAfterSeconds));
    void reply.code(429).send({
      statusCode: 429,
      error: 'Too Many Requests',
      message: `Rate limit exceeded (max ${limitResult.limit} requests per window). Please retry in ${limitResult.retryAfterSeconds}s.`,
    });
    return false;
  }
  return true;
}

function isLocalCliBlocked(
  deps: TasksRoutesDeps,
  githubUsername: string | undefined,
  providerId: ProviderId,
  secretToken: string
): boolean {
  if (deps.allowedLocalCliUsers === undefined) {
    return false;
  }
  const usesLocalCli =
    providerId === 'gemini_antigravity' ||
    (providerId === 'claude_routine' &&
      (() => {
        try {
          return parseClaudeCredential(secretToken).mode === 'claude_cli';
        } catch {
          return false;
        }
      })());
  if (!usesLocalCli) {
    return false;
  }
  return !isLocalCliAuthorized(githubUsername, deps.allowedLocalCliUsers);
}

async function resolveExpectedTaskRepo(
  store: DataStore,
  task: TaskDetailRecord['task'],
  userId: string
): Promise<string | undefined> {
  if (task.repoFullName && task.repoFullName.trim()) {
    return task.repoFullName.trim();
  }
  const repo = await store.findRepoByIdForUser(task.repoId, userId);
  return repo?.fullName?.trim();
}

async function launchAndPersistTask(params: {
  deps: TasksRoutesDeps;
  request: FastifyRequest;
  reply: FastifyReply;
  userId: string;
  repoId: string;
  prompt: string;
  providerId: ProviderId;
  baseBranch?: string;
  mode?: TaskMode;
  effort?: TaskEffort;
  model?: string;
}) {
  const {
    deps,
    request,
    reply,
    userId,
    repoId,
    prompt,
    providerId,
    baseBranch,
    mode = 'edit',
    effort = 'medium',
    model,
  } = params;

  if (mode === 'ask' && providerId === 'github_copilot') {
    return reply.badRequest(
      'Ask Repo mode is supported with Claude and Gemini providers only.'
    );
  }

  if (!checkRateLimit(deps.rateLimiter, userId, reply)) {
    return;
  }

  const repo = await deps.store.findRepoByIdForUser(repoId, userId);
  if (!repo) {
    return reply.notFound('Repository not found or not connected to your account');
  }

  const encryptedSecret = await deps.store.getEncryptedUserCredential(
    userId,
    providerId
  );
  if (!encryptedSecret) {
    return reply.badRequest(
      `No credentials configured for ${providerId}. Connect your PAT/API key first.`
    );
  }

  let providerTaskId: string;
  const resolvedBranch = baseBranch?.trim() || repo.defaultBranch;

  try {
    const token = decryptSecret(encryptedSecret, deps.credentialEncryptionKey);
    if (isLocalCliBlocked(deps, request.authUser?.githubUsername, providerId, token)) {
      return reply.forbidden(
        'Local host CLI providers are restricted to allowlisted operator accounts (ALLOWED_LOCAL_CLI_USERS).'
      );
    }

    const encryptedGithubToken =
      providerId === 'github_copilot'
        ? null
        : await deps.store.getEncryptedGithubToken(userId);
    const repoAccessToken = encryptedGithubToken
      ? decryptSecret(encryptedGithubToken, deps.credentialEncryptionKey)
      : undefined;
    const provider = deps.getProvider(providerId);
    const created = await provider.createTask({
      userId,
      repoFullName: repo.fullName,
      baseBranch: resolvedBranch,
      prompt,
      userCredentials: {
        provider: providerId,
        token,
      },
      mode,
      effort,
      ...(model ? { model } : {}),
      ...(repoAccessToken ? { repoAccessToken } : {}),
    });
    providerTaskId = created.providerTaskId;
  } catch (err) {
    request.log.error(err, 'Failed to create task on provider');
    return reply.badGateway(
      sanitizePublicErrorMessage(err, 'Failed to create task with provider')
    );
  }

  const saved = await deps.store.createTaskWithEvent({
    repoId: repo.id,
    userId,
    provider: providerId,
    providerTaskId,
    status: 'queued',
    prompt,
    baseBranch: resolvedBranch,
    mode,
    effort,
    model: model ?? null,
    repoFullName: repo.fullName,
  });

  return reply.code(201).send(saved);
}

async function continueExistingTask(params: {
  deps: TasksRoutesDeps;
  request: FastifyRequest;
  reply: FastifyReply;
  userId: string;
  repoId: string;
  continueTaskId: string;
  prompt: string;
}) {
  const { deps, request, reply, userId, repoId, continueTaskId, prompt } = params;

  if (!checkRateLimit(deps.rateLimiter, userId, reply)) {
    return;
  }

  const detail = await deps.store.findTaskDetailForUser(continueTaskId, userId);
  if (!detail) {
    return reply.notFound('Target task to continue was not found');
  }
  if (detail.task.repoId !== repoId) {
    return reply.badRequest('Target task belongs to a different repository');
  }
  if (detail.task.mode === 'ask') {
    return reply.badRequest(
      'Read-only Ask Repo sessions do not persist a git branch to continue on.'
    );
  }
  if (RETRYABLE_STATUSES.has(detail.task.status)) {
    return reply.badRequest(
      `Cannot continue a ${detail.task.status} task; use Retry or launch a new task instead.`
    );
  }

  const encryptedProviderToken = await deps.store.getEncryptedUserCredential(
    userId,
    detail.task.provider
  );
  if (!encryptedProviderToken) {
    return reply.badRequest(
      `No credentials configured for ${detail.task.provider}. Connect your PAT/API key first.`
    );
  }

  const token = decryptSecret(encryptedProviderToken, deps.credentialEncryptionKey);
  if (
    isLocalCliBlocked(
      deps,
      request.authUser?.githubUsername,
      detail.task.provider,
      token
    )
  ) {
    return reply.forbidden(
      'Local host CLI providers are restricted to allowlisted operator accounts (ALLOWED_LOCAL_CLI_USERS).'
    );
  }

  const encryptedGithubToken =
    detail.task.provider === 'github_copilot'
      ? null
      : await deps.store.getEncryptedGithubToken(userId);
  const repoAccessToken = encryptedGithubToken
    ? decryptSecret(encryptedGithubToken, deps.credentialEncryptionKey)
    : undefined;
  const provider = deps.getProvider(detail.task.provider);

  try {
    await provider.sendFollowup(
      detail.task.providerTaskId,
      prompt,
      {
        provider: detail.task.provider,
        token,
      },
      repoAccessToken
    );
  } catch (err) {
    request.log.error(err, 'Failed to continue existing task');
    return reply.badGateway(
      sanitizePublicErrorMessage(err, 'Failed to continue existing task on provider')
    );
  }

  const updated = await deps.store.applyTaskAction({
    taskId: detail.task.id,
    userId,
    status: 'in_progress',
    prompt,
    eventType: 'followup',
    eventPayload: {
      prompt,
      prUrl: detail.task.prUrl,
      continuedFromComposer: true,
    },
  });

  if (updated) {
    deps.streamHub.publishTaskUpdate(updated.task, updated.events.slice(-1));
  }

  return reply.code(200).send(updated?.task ?? detail.task);
}

async function loadOwnedTask(
  request: FastifyRequest<{ Params: { id: string } }>,
  reply: FastifyReply,
  store: DataStore
): Promise<{ userId: string; detail: TaskDetailRecord } | null> {
  const userId = request.authUser?.userId;
  if (!userId) {
    reply.unauthorized();
    return null;
  }

  const paramsResult = UuidParamSchema.safeParse(request.params);
  if (!paramsResult.success) {
    reply.badRequest('Invalid task ID format');
    return null;
  }

  const detail = await store.findTaskDetailForUser(paramsResult.data.id, userId);
  if (!detail) {
    reply.notFound('Task not found');
    return null;
  }

  return { userId, detail };
}

async function resolveGitHubToken(
  store: DataStore,
  userId: string,
  provider: ProviderId,
  encryptionKey: string
): Promise<string | null> {
  const encryptedGithubToken = await store.getEncryptedGithubToken(userId);
  if (encryptedGithubToken) {
    return decryptSecret(encryptedGithubToken, encryptionKey);
  }
  if (provider !== 'github_copilot') {
    return null;
  }
  const encryptedProviderToken = await store.getEncryptedUserCredential(userId, provider);
  return encryptedProviderToken
    ? decryptSecret(encryptedProviderToken, encryptionKey)
    : null;
}

export async function registerTasksRoutes(
  app: FastifyInstance,
  deps: TasksRoutesDeps
): Promise<void> {
  app.get('/tasks', { preHandler: deps.authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      return reply.unauthorized();
    }

    const list = await deps.store.listUserTasks(userId);
    return { tasks: list };
  });

  app.get<{ Params: { id: string } }>(
    '/tasks/:id',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) {
        return reply.unauthorized();
      }

      if (!checkRateLimit(deps.rateLimiter, `sync:${userId}`, reply)) {
        return;
      }

      const paramsResult = UuidParamSchema.safeParse(request.params);
      if (!paramsResult.success) {
        return reply.badRequest('Invalid task ID format');
      }

      const detail = await deps.store.findTaskDetailForUser(
        paramsResult.data.id,
        userId
      );
      if (!detail) {
        return reply.notFound('Task not found');
      }

      return detail;
    }
  );

  app.post('/tasks', { preHandler: deps.authenticate }, async (request, reply) => {
    const userId = request.authUser?.userId;
    if (!userId) {
      return reply.unauthorized();
    }

    const parsed = CreateTaskInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.badRequest(parsed.error.issues[0]?.message ?? 'Invalid task payload');
    }

    const {
      repoId,
      prompt,
      provider: providerId,
      baseBranch,
      mode,
      effort,
      model,
      continueTaskId,
    } = parsed.data;

    if (continueTaskId) {
      return continueExistingTask({
        deps,
        request,
        reply,
        userId,
        repoId,
        continueTaskId,
        prompt,
      });
    }

    return launchAndPersistTask({
      deps,
      request,
      reply,
      userId,
      repoId,
      prompt,
      providerId,
      baseBranch,
      mode,
      effort,
      model,
    });
  });

  app.post<{ Params: { id: string } }>(
    '/tasks/:id/retry',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const ctx = await loadOwnedTask(request, reply, deps.store);
      if (!ctx) return;

      const { userId, detail } = ctx;
      if (!RETRYABLE_STATUSES.has(detail.task.status)) {
        return reply.badRequest(
          `Only failed, timed_out, or cancelled tasks can be retried (current status: ${detail.task.status})`
        );
      }

      const submitEvent = detail.events.find((e) => e.type === 'prompt_submitted');
      const baseBranch =
        typeof submitEvent?.payload?.baseBranch === 'string'
          ? submitEvent.payload.baseBranch
          : undefined;

      return launchAndPersistTask({
        deps,
        request,
        reply,
        userId,
        repoId: detail.task.repoId,
        prompt: detail.task.prompt,
        providerId: detail.task.provider,
        baseBranch,
        mode: detail.task.mode,
        effort: detail.task.effort,
        model: detail.task.model ?? undefined,
      });
    }
  );

  app.post<{ Params: { id: string } }>(
    '/tasks/:id/sync',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const userId = request.authUser?.userId;
      if (!userId) {
        return reply.unauthorized();
      }

      if (!checkRateLimit(deps.rateLimiter, `sync:${userId}`, reply)) {
        return;
      }

      const paramsResult = UuidParamSchema.safeParse(request.params);
      if (!paramsResult.success) {
        return reply.badRequest('Invalid task ID format');
      }

      const existing = await deps.store.findTaskDetailForUser(
        paramsResult.data.id,
        userId
      );
      if (!existing) {
        return reply.notFound('Task not found');
      }

      await deps.poller.pollTask(existing.task, { force: true });
      const updated = await deps.store.findTaskDetailForUser(
        paramsResult.data.id,
        userId
      );
      return updated;
    }
  );

  app.get<{ Params: { id: string } }>(
    '/tasks/:id/diff',
    { preHandler: deps.authenticate },
    async (request, reply): Promise<TaskDiffResponse | unknown> => {
      const ctx = await loadOwnedTask(request, reply, deps.store);
      if (!ctx) return;

      const { userId, detail } = ctx;
      const prUrl = detail.task.prUrl;
      if (!prUrl) {
        return reply.badRequest('No pull request is associated with this task yet');
      }

      const parsedPr = parsePullRequestUrl(prUrl);
      if (!parsedPr) {
        return reply.badRequest('Task PR URL is not a valid GitHub pull request link');
      }

      const expectedRepo = await resolveExpectedTaskRepo(
        deps.store,
        detail.task,
        userId
      );
      if (!doesPrBelongToTaskRepo(parsedPr.owner, parsedPr.repo, expectedRepo)) {
        return reply.badRequest(
          'Pull request repository does not match the repository attached to this task'
        );
      }

      const githubToken = await resolveGitHubToken(
        deps.store,
        userId,
        detail.task.provider,
        deps.credentialEncryptionKey
      );
      if (!githubToken) {
        return reply.unauthorized('GitHub access token missing; please sign in again');
      }

      try {
        const diff = await deps.githubService.getPullRequestDiff(
          githubToken,
          parsedPr.owner,
          parsedPr.repo,
          parsedPr.pullNumber
        );

        return {
          taskId: detail.task.id,
          ...diff,
        };
      } catch (err) {
        request.log.error(err, 'Failed to fetch PR diff from GitHub');
        return reply.badGateway(
          sanitizePublicErrorMessage(err, 'Failed to fetch PR diff from GitHub')
        );
      }
    }
  );

  app.get<{ Params: { id: string } }>(
    '/tasks/:id/deployments',
    { preHandler: deps.authenticate },
    async (request, reply): Promise<DeploymentViewResponse | unknown> => {
      const ctx = await loadOwnedTask(request, reply, deps.store);
      if (!ctx) return;

      const { userId, detail } = ctx;
      if (detail.task.mode === 'ask') {
        return reply.badRequest('Read-only Ask Repo tasks do not produce deployments');
      }

      const githubToken = await resolveGitHubToken(
        deps.store,
        userId,
        detail.task.provider,
        deps.credentialEncryptionKey
      );
      if (!githubToken) {
        return reply.unauthorized('GitHub access token missing; please sign in again');
      }

      const parsedPr = detail.task.prUrl ? parsePullRequestUrl(detail.task.prUrl) : null;
      let owner = parsedPr?.owner;
      let repo = parsedPr?.repo;
      let ref: string | undefined;

      if (parsedPr) {
        const expectedRepo = await resolveExpectedTaskRepo(
          deps.store,
          detail.task,
          userId
        );
        if (!doesPrBelongToTaskRepo(parsedPr.owner, parsedPr.repo, expectedRepo)) {
          return reply.badRequest(
            'Pull request repository does not match the repository attached to this task'
          );
        }
      }

      if (!owner || !repo) {
        const connectedRepo = await deps.store.findRepoByIdForUser(
          detail.task.repoId,
          userId
        );
        const fullName = detail.task.repoFullName ?? connectedRepo?.fullName;
        if (fullName) {
          const [rawOwner, rawRepo] = fullName.split('/');
          if (rawOwner && rawRepo) {
            owner = rawOwner.trim();
            repo = rawRepo.trim();
          }
        }
        const submitEvent = detail.events.find((e) => e.type === 'prompt_submitted');
        if (typeof submitEvent?.payload?.baseBranch === 'string') {
          ref = submitEvent.payload.baseBranch;
        } else if (connectedRepo?.defaultBranch) {
          ref = connectedRepo.defaultBranch;
        }
      }

      if (!owner || !repo) {
        return reply.badRequest('Unable to determine repository for this task');
      }

      try {
        if (deps.githubService.getDeploymentView) {
          return await deps.githubService.getDeploymentView({
            accessToken: githubToken,
            owner,
            repo,
            ref,
            pullNumber: parsedPr?.pullNumber,
          });
        }
        return {
          repoFullName: `${owner}/${repo}`,
          ref: ref ?? null,
          prNumber: parsedPr?.pullNumber ?? null,
          deployments: [],
          checks: [],
        } satisfies DeploymentViewResponse;
      } catch (err) {
        request.log.error(err, 'Failed to fetch deployment status from GitHub');
        return reply.badGateway(
          sanitizePublicErrorMessage(err, 'Failed to fetch deployment status from GitHub')
        );
      }
    }
  );

  app.post<{ Params: { id: string } }>(
    '/tasks/:id/followup',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const ctx = await loadOwnedTask(request, reply, deps.store);
      if (!ctx) return;

      const { userId, detail } = ctx;
      if (!checkRateLimit(deps.rateLimiter, userId, reply)) {
        return;
      }
      if (detail.task.mode === 'ask') {
        return reply.badRequest(
          'Read-only Ask Repo tasks do not support follow-up code edits'
        );
      }
      if (TERMINAL_STATUSES.has(detail.task.status)) {
        return reply.badRequest(`Cannot send follow-up for a ${detail.task.status} task`);
      }

      const parsed = FollowupTaskInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.badRequest(
          parsed.error.issues[0]?.message ?? 'Follow-up prompt cannot be empty'
        );
      }

      const encryptedProviderToken = await deps.store.getEncryptedUserCredential(
        userId,
        detail.task.provider
      );
      if (!encryptedProviderToken) {
        return reply.badRequest(
          `No credentials configured for ${detail.task.provider}. Connect your PAT/API key first.`
        );
      }

      const token = decryptSecret(encryptedProviderToken, deps.credentialEncryptionKey);
      if (
        isLocalCliBlocked(
          deps,
          request.authUser?.githubUsername,
          detail.task.provider,
          token
        )
      ) {
        return reply.forbidden(
          'Local host CLI providers are restricted to allowlisted operator accounts (ALLOWED_LOCAL_CLI_USERS).'
        );
      }
      const encryptedGithubToken =
        detail.task.provider === 'github_copilot'
          ? null
          : await deps.store.getEncryptedGithubToken(userId);
      const repoAccessToken = encryptedGithubToken
        ? decryptSecret(encryptedGithubToken, deps.credentialEncryptionKey)
        : undefined;
      const provider = deps.getProvider(detail.task.provider);

      try {
        await provider.sendFollowup(
          detail.task.providerTaskId,
          parsed.data.prompt,
          {
            provider: detail.task.provider,
            token,
          },
          repoAccessToken
        );
      } catch (err) {
        request.log.error(err, 'Failed to send task follow-up');
        return reply.badGateway(
          sanitizePublicErrorMessage(err, 'Failed to send follow-up to provider')
        );
      }

      const updated = await deps.store.applyTaskAction({
        taskId: detail.task.id,
        userId,
        status: 'in_progress',
        prompt: parsed.data.prompt,
        eventType: 'followup',
        eventPayload: {
          prompt: parsed.data.prompt,
          prUrl: detail.task.prUrl,
        },
      });

      if (updated) {
        deps.streamHub.publishTaskUpdate(updated.task, updated.events.slice(-1));
      }

      return updated;
    }
  );

  app.post<{ Params: { id: string } }>(
    '/tasks/:id/approve',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const ctx = await loadOwnedTask(request, reply, deps.store);
      if (!ctx) return;

      const { userId, detail } = ctx;
      if (TERMINAL_STATUSES.has(detail.task.status)) {
        return reply.badRequest(`Task is already ${detail.task.status}`);
      }

      const parsedBody = ApproveTaskInputSchema.safeParse(request.body ?? {});
      if (!parsedBody.success) {
        return reply.badRequest(
          parsedBody.error.issues[0]?.message ?? 'Invalid approval payload'
        );
      }

      let mergeResult: { merged: boolean; sha?: string; message: string } | null = null;
      if (detail.task.prUrl) {
        const parsedPr = parsePullRequestUrl(detail.task.prUrl);
        if (!parsedPr) {
          return reply.badRequest('Task PR URL is not a valid GitHub pull request link');
        }

        const expectedRepo = await resolveExpectedTaskRepo(
          deps.store,
          detail.task,
          userId
        );
        if (!doesPrBelongToTaskRepo(parsedPr.owner, parsedPr.repo, expectedRepo)) {
          return reply.badRequest(
            'Pull request repository does not match the repository attached to this task'
          );
        }

        const githubToken = await resolveGitHubToken(
          deps.store,
          userId,
          detail.task.provider,
          deps.credentialEncryptionKey
        );
        if (!githubToken) {
          return reply.unauthorized('GitHub access token missing; please sign in again');
        }

        try {
          mergeResult = await deps.githubService.mergePullRequest(
            githubToken,
            parsedPr.owner,
            parsedPr.repo,
            parsedPr.pullNumber,
            {
              mergeMethod: parsedBody.data.mergeMethod,
              commitTitle: parsedBody.data.commitTitle,
              ...(parsedBody.data.expectedHeadSha
                ? { sha: parsedBody.data.expectedHeadSha }
                : {}),
            }
          );
          if (!mergeResult.merged) {
            return reply.conflict(mergeResult.message || 'Pull request could not be merged');
          }
        } catch (err) {
          request.log.error(err, 'Failed to merge PR on GitHub');
          const status = (err as { status?: number })?.status;
          const message = sanitizePublicErrorMessage(err, 'Failed to merge pull request');
          if (status === 405 || status === 409) {
            return reply.conflict(message);
          }
          return reply.badGateway(message);
        }
      }

      const updated = await deps.store.applyTaskAction({
        taskId: detail.task.id,
        userId,
        status: 'completed',
        eventType: 'status_change',
        eventPayload: {
          from: detail.task.status,
          to: 'completed',
          action: 'approved',
          prUrl: detail.task.prUrl,
          merged: Boolean(mergeResult?.merged),
          ...(mergeResult?.sha ? { mergeSha: mergeResult.sha } : {}),
        },
      });

      if (updated) {
        deps.streamHub.publishTaskUpdate(updated.task, updated.events.slice(-1));
        await deps.pushService?.notifyTaskStateChange(updated.task, 'completed');
      }

      return updated;
    }
  );

  app.post<{ Params: { id: string } }>(
    '/tasks/:id/cancel',
    { preHandler: deps.authenticate },
    async (request, reply) => {
      const ctx = await loadOwnedTask(request, reply, deps.store);
      if (!ctx) return;

      const { userId, detail } = ctx;
      if (TERMINAL_STATUSES.has(detail.task.status)) {
        return reply.badRequest(`Task is already ${detail.task.status}`);
      }

      let remoteCancelled = false;
      let warning: string | undefined;

      const encryptedProviderToken = await deps.store.getEncryptedUserCredential(
        userId,
        detail.task.provider
      );

      if (encryptedProviderToken) {
        const token = decryptSecret(encryptedProviderToken, deps.credentialEncryptionKey);
        const provider = deps.getProvider(detail.task.provider);
        try {
          await provider.cancelTask(detail.task.providerTaskId, {
            provider: detail.task.provider,
            token,
          });
          remoteCancelled = true;
        } catch (err) {
          warning =
            err instanceof Error
              ? err.message
              : 'Provider could not cancel the remote task automatically';
        }
      }

      const updated = await deps.store.applyTaskAction({
        taskId: detail.task.id,
        userId,
        status: 'cancelled',
        eventType: 'status_change',
        eventPayload: {
          from: detail.task.status,
          to: 'cancelled',
          action: 'cancelled',
          remoteCancelled,
          ...(warning ? { note: warning } : {}),
        },
      });

      if (updated) {
        deps.streamHub.publishTaskUpdate(updated.task, updated.events.slice(-1));
      }

      return {
        ...updated,
        ...(warning ? { warning } : {}),
      };
    }
  );

  app.get<{
    Params: { id: string };
    Querystring: { token?: string };
  }>(
    '/tasks/:id/stream',
    { websocket: true },
    async (socket, request) => {
      if (request.query.token) {
        socket.close(
          1008,
          'Session tokens must not be passed in query parameters; use Authorization header or auth frame'
        );
        return;
      }

      const paramsResult = UuidParamSchema.safeParse(request.params);
      if (!paramsResult.success) {
        socket.close(1008, 'Invalid task ID format');
        return;
      }

      const finishSubscribe = async (token: string) => {
        let userId: string;
        try {
          const session = await verifySessionToken(token, deps.jwtSecret);
          userId = session.userId;
        } catch {
          socket.close(1008, 'Invalid or expired session token');
          return;
        }

        const detail = await deps.store.findTaskDetailForUser(
          paramsResult.data.id,
          userId
        );
        if (!detail) {
          socket.close(1008, 'Task not found');
          return;
        }

        deps.streamHub.subscribe(detail.task.id, socket);
        deps.streamHub.sendSnapshot(socket, detail.task, detail.events);

        socket.on('close', () => {
          deps.streamHub.unsubscribe(detail.task.id, socket);
        });

        socket.on('error', () => {
          deps.streamHub.unsubscribe(detail.task.id, socket);
        });
      };

      const authHeader = request.headers.authorization;
      const bearerToken =
        authHeader && authHeader.startsWith('Bearer ')
          ? authHeader.slice('Bearer '.length).trim()
          : undefined;

      if (bearerToken) {
        await finishSubscribe(bearerToken);
        return;
      }

      // Allow first-frame JSON auth `{ type: 'auth', token }` so clients never expose JWTs in URLs.
      let authenticated = false;
      const authTimeout = setTimeout(() => {
        if (!authenticated) {
          socket.close(1008, 'Missing session token');
        }
      }, 1500);

      socket.on('close', () => {
        clearTimeout(authTimeout);
      });

      socket.once('message', (raw: unknown) => {
        clearTimeout(authTimeout);
        try {
          const parsed = JSON.parse(String(raw)) as {
            type?: string;
            token?: string;
          };
          if (parsed.type === 'auth' && typeof parsed.token === 'string' && parsed.token.trim()) {
            authenticated = true;
            void finishSubscribe(parsed.token.trim());
            return;
          }
        } catch {
          // ignore malformed frame
        }
        socket.close(1008, 'Invalid authentication frame');
      });
    }
  );
}
