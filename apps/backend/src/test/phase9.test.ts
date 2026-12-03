import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  ClaudeRoutineProvider,
  GithubCopilotProvider,
  type AgentTaskProvider,
} from '@walkie-codie/providers';
import type {
  ConnectRepoInput,
  DevicePushToken,
  ProviderId,
  RegisterPushTokenInput,
  Repo,
  Task,
  TaskEvent,
  User,
  UserCredentialSummary,
} from '@walkie-codie/shared-types';
import { buildApp } from '../app.js';
import type {
  ApplyTaskActionInput,
  CreateTaskRecordInput,
  DataStore,
  LocalUsageMetrics,
  TaskDetailRecord,
  UpdateTaskFromPollInput,
  UpdateTaskFromPollResult,
  UpsertGitHubUserInput,
} from '../services/data-store.js';
import type {
  GitHubService,
  GitHubUserProfile,
  MergePullRequestResult,
  PullRequestDiffPayload,
} from '../services/github-oauth.service.js';
import { signSessionToken } from '../services/jwt.service.js';
import { SlidingWindowRateLimiter } from '../services/rate-limit.service.js';
import { TaskPoller } from '../services/task-poller.service.js';
import { encryptSecret } from '../utils/crypto.js';

class InMemoryPhase9Store implements DataStore {
  private repos = new Map<string, Repo>();
  private credentials = new Map<string, string>();
  private tasks = new Map<string, TaskDetailRecord>();

  seedRepo(repo: Repo): void {
    this.repos.set(repo.id, repo);
  }
  seedCredential(userId: string, provider: ProviderId, encrypted: string): void {
    this.credentials.set(`${userId}:${provider}`, encrypted);
  }
  seedTask(task: Task): void {
    this.tasks.set(task.id, { task, events: [] });
  }
  getTask(taskId: string): TaskDetailRecord | undefined {
    return this.tasks.get(taskId);
  }

  async upsertGitHubUser(_i: UpsertGitHubUserInput): Promise<User> {
    throw new Error('Not used');
  }
  async findUserById(): Promise<User | null> {
    return null;
  }
  async getEncryptedGithubToken(): Promise<string | null> {
    return null;
  }
  async listConnectedRepos(userId: string): Promise<Repo[]> {
    return Array.from(this.repos.values()).filter((r) => r.userId === userId);
  }
  async findRepoByIdForUser(repoId: string, userId: string): Promise<Repo | null> {
    const repo = this.repos.get(repoId);
    return repo && repo.userId === userId ? repo : null;
  }
  async upsertConnectedRepo(_u: string, _i: ConnectRepoInput): Promise<Repo> {
    throw new Error('Not used');
  }
  async listUserCredentials(): Promise<UserCredentialSummary[]> {
    return [];
  }
  async upsertUserCredential(): Promise<UserCredentialSummary> {
    throw new Error('Not used');
  }
  async getEncryptedUserCredential(
    userId: string,
    provider: ProviderId
  ): Promise<string | null> {
    return this.credentials.get(`${userId}:${provider}`) ?? null;
  }
  async deleteUserCredential(): Promise<boolean> {
    return false;
  }
  async createTaskWithEvent(input: CreateTaskRecordInput): Promise<Task> {
    const now = new Date().toISOString();
    const task: Task = {
      id: randomUUID(),
      repoId: input.repoId,
      userId: input.userId,
      provider: input.provider,
      providerTaskId: input.providerTaskId,
      status: input.status,
      prompt: input.prompt,
      prUrl: null,
      repoFullName: input.repoFullName,
      createdAt: now,
      updatedAt: now,
    };
    this.tasks.set(task.id, {
      task,
      events: [
        {
          id: randomUUID(),
          taskId: task.id,
          type: 'prompt_submitted',
          payload: {
            prompt: input.prompt,
            baseBranch: input.baseBranch,
            provider: input.provider,
          },
          createdAt: now,
        },
      ],
    });
    return task;
  }
  async listUserTasks(userId: string): Promise<Task[]> {
    return Array.from(this.tasks.values())
      .map((d) => d.task)
      .filter((t) => t.userId === userId);
  }
  async findTaskDetailForUser(
    taskId: string,
    userId: string
  ): Promise<TaskDetailRecord | null> {
    const d = this.tasks.get(taskId);
    return d && d.task.userId === userId ? d : null;
  }
  async listActiveTasksForPolling(): Promise<Task[]> {
    return Array.from(this.tasks.values())
      .map((d) => d.task)
      .filter((t) => t.status === 'queued' || t.status === 'in_progress');
  }
  async updateTaskFromPoll(
    input: UpdateTaskFromPollInput
  ): Promise<UpdateTaskFromPollResult> {
    const existing = this.tasks.get(input.taskId);
    if (!existing) throw new Error('Task not found');
    const now = new Date().toISOString();
    const updatedTask: Task = {
      ...existing.task,
      status: input.status,
      prUrl: input.prUrl ?? existing.task.prUrl ?? null,
      updatedAt: now,
    };
    const newEvents: TaskEvent[] = (input.events ?? []).map((evt) => ({
      id: randomUUID(),
      taskId: input.taskId,
      type: evt.type,
      payload: evt.payload,
      createdAt: now,
    }));
    this.tasks.set(input.taskId, {
      task: updatedTask,
      events: [...existing.events, ...newEvents],
    });
    return { task: updatedTask, newEvents };
  }
  async applyTaskAction(input: ApplyTaskActionInput): Promise<TaskDetailRecord | null> {
    const existing = this.tasks.get(input.taskId);
    if (!existing || existing.task.userId !== input.userId) return null;
    const now = new Date().toISOString();
    const updatedTask: Task = {
      ...existing.task,
      status: input.status,
      updatedAt: now,
    };
    const evt: TaskEvent = {
      id: randomUUID(),
      taskId: input.taskId,
      type: input.eventType,
      payload: input.eventPayload,
      createdAt: now,
    };
    const updated = { task: updatedTask, events: [...existing.events, evt] };
    this.tasks.set(input.taskId, updated);
    return updated;
  }
  async upsertDevicePushToken(_u: string, _i: RegisterPushTokenInput): Promise<DevicePushToken> {
    throw new Error('Not used');
  }
  async deleteDevicePushToken(): Promise<boolean> {
    return false;
  }
  async deletePushTokensByValues(): Promise<void> {}
  async listUserPushTokens(): Promise<string[]> {
    return [];
  }
  async getUserUsageMetrics(): Promise<LocalUsageMetrics> {
    return {
      totalTasks: 0,
      tasksThisMonth: 0,
      tasksLast30Days: 0,
      byStatus: [],
      byProvider: [],
    };
  }
}

class UnusedGitHubService implements GitHubService {
  buildAuthorizeUrl(): string {
    return '';
  }
  async exchangeCodeForToken(): Promise<string> {
    return '';
  }
  async getAuthenticatedUser(): Promise<GitHubUserProfile> {
    throw new Error('Not used');
  }
  async listUserRepos() {
    return [];
  }
  async listRepoBranches() {
    return [];
  }
  async getPullRequestDiff(): Promise<PullRequestDiffPayload> {
    throw new Error('Not used');
  }
  async mergePullRequest(): Promise<MergePullRequestResult> {
    return { merged: true, message: 'ok' };
  }
  async getCopilotPremiumUsage() {
    return { available: false, reason: 'unused' };
  }
}

async function runPhase9Tests() {
  // 1. SlidingWindowRateLimiter unit check
  let fakeNow = 100_000;
  const limiter = new SlidingWindowRateLimiter({
    maxRequests: 2,
    windowMs: 10_000,
    nowFn: () => fakeNow,
  });
  assert.equal(limiter.consume('u1').allowed, true);
  assert.equal(limiter.consume('u1').allowed, true);
  const blocked = limiter.consume('u1');
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0);
  // Another user stays independent
  assert.equal(limiter.consume('u2').allowed, true);
  // Advance past window -> allowed again
  fakeNow += 10_001;
  assert.equal(limiter.consume('u1').allowed, true);

  // 2. Per-user HTTP 429 rate limiting on POST /tasks and POST /tasks/:id/retry
  const encryptionKey =
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const jwtSecret = 'phase9-jwt-secret-must-be-32-chars!!';
  const store = new InMemoryPhase9Store();
  const userId = randomUUID();
  const repoId = randomUUID();
  store.seedRepo({
    id: repoId,
    userId,
    githubRepoId: '991',
    fullName: 'octocat/walkie-codie',
    defaultBranch: 'main',
    createdAt: new Date().toISOString(),
  });
  store.seedCredential(
    userId,
    'github_copilot',
    encryptSecret('ghp_phase9_pat', encryptionKey)
  );
  const jwt = await signSessionToken({ userId, githubUsername: 'octocat' }, jwtSecret);

  let taskCounter = 0;
  const mockProvider: AgentTaskProvider = {
    id: 'github_copilot',
    async createTask() {
      taskCounter += 1;
      return { providerTaskId: `copilot-${taskCounter}` };
    },
    async getTaskStatus() {
      return { status: 'in_progress' };
    },
    async sendFollowup() {},
    async cancelTask() {},
  };

  const app = await buildApp({
    store,
    githubService: new UnusedGitHubService(),
    getProvider: () => mockProvider,
    taskCreateRateLimit: { maxRequests: 2, windowMs: 60_000 },
    enablePoller: false,
    config: { jwtSecret, credentialEncryptionKey: encryptionKey },
  });

  const first = await app.inject({
    method: 'POST',
    url: '/tasks',
    headers: { Authorization: `Bearer ${jwt}` },
    payload: { repoId, prompt: 'First task', provider: 'github_copilot' },
  });
  assert.equal(first.statusCode, 201);

  const second = await app.inject({
    method: 'POST',
    url: '/tasks',
    headers: { Authorization: `Bearer ${jwt}` },
    payload: { repoId, prompt: 'Second task', provider: 'github_copilot' },
  });
  assert.equal(second.statusCode, 201);

  const third = await app.inject({
    method: 'POST',
    url: '/tasks',
    headers: { Authorization: `Bearer ${jwt}` },
    payload: { repoId, prompt: 'Third task rate-limited', provider: 'github_copilot' },
  });
  assert.equal(third.statusCode, 429);
  assert.ok(Number(third.headers['retry-after']) >= 1);

  // Cancel first task and verify retry also respects per-user rate limit
  const firstTask = first.json() as Task;
  await app.inject({
    method: 'POST',
    url: `/tasks/${firstTask.id}/cancel`,
    headers: { Authorization: `Bearer ${jwt}` },
  });
  const blockedRetry = await app.inject({
    method: 'POST',
    url: `/tasks/${firstTask.id}/retry`,
    headers: { Authorization: `Bearer ${jwt}`, 'content-type': 'application/json' },
  });
  assert.equal(blockedRetry.statusCode, 429);
  await app.close();

  // 3. TaskPoller exponential backoff + maxConsecutiveFailures transition to 'failed'
  let pollClock = 50_000;
  let pollAttemptCount = 0;
  const flakyProvider: AgentTaskProvider = {
    id: 'github_copilot',
    async createTask() {
      return { providerTaskId: 'flaky-1' };
    },
    async getTaskStatus() {
      pollAttemptCount += 1;
      throw new Error(`Upstream temporary 503 (#${pollAttemptCount})`);
    },
    async sendFollowup() {},
    async cancelTask() {},
  };

  const pollerStore = new InMemoryPhase9Store();
  pollerStore.seedCredential(
    userId,
    'github_copilot',
    encryptSecret('ghp_phase9_pat', encryptionKey)
  );
  const failingTaskId = randomUUID();
  pollerStore.seedTask({
    id: failingTaskId,
    repoId,
    userId,
    provider: 'github_copilot',
    providerTaskId: 'flaky-1',
    status: 'in_progress',
    prompt: 'Flaky poll test',
    prUrl: null,
    repoFullName: 'octocat/walkie-codie',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  const poller = new TaskPoller({
    store: pollerStore,
    getProvider: () => flakyProvider,
    credentialEncryptionKey: encryptionKey,
    baseRetryDelayMs: 1000,
    maxRetryDelayMs: 4000,
    maxConsecutiveFailures: 3,
    nowFn: () => pollClock,
  });

  // Attempt 1 fails -> next retry at +1000ms
  assert.equal(await poller.pollOnce(), 0);
  assert.equal(pollAttemptCount, 1);

  // Immediately polling again skips due to backoff
  pollClock += 500;
  assert.equal(await poller.pollOnce(), 0);
  assert.equal(pollAttemptCount, 1);

  // Advance past 1000ms -> Attempt 2 fails -> next retry at +2000ms
  pollClock += 600;
  assert.equal(await poller.pollOnce(), 0);
  assert.equal(pollAttemptCount, 2);

  // Advance past 2000ms -> Attempt 3 fails -> reaches maxConsecutiveFailures (3) -> failed!
  pollClock += 2100;
  assert.equal(await poller.pollOnce(), 1);
  assert.equal(pollAttemptCount, 3);
  const failedRecord = pollerStore.getTask(failingTaskId);
  assert.equal(failedRecord?.task.status, 'failed');
  assert.ok(
    failedRecord?.events.some(
      (e) =>
        e.type === 'error' &&
        String(e.payload.message).includes('failed after 3 consecutive attempts')
    )
  );

  // 4. Provider-specific status messaging (Copilot waiting_for_user vs Claude idle)
  const copilot = new GithubCopilotProvider({
    fetchFn: async () =>
      new Response(JSON.stringify({ id: 'cp-1', state: 'waiting_for_user' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  });
  const copilotStatus = await copilot.getTaskStatus('cp-1', {
    provider: 'github_copilot',
    token: 't',
  });
  assert.equal(copilotStatus.status, 'awaiting_review');
  assert.ok(
    copilotStatus.activityLog?.[0]?.message.includes('waiting for your review')
  );

  const claude = new ClaudeRoutineProvider({
    fetchFn: async (input) => {
      const url = input.toString();
      if (url.endsWith('/events?limit=50')) {
        return new Response(JSON.stringify({ data: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ id: 'sesn_1', status: 'idle' }), {
        status: 200,
      });
    },
  });
  const claudeStatus = await claude.getTaskStatus('sesn_1', {
    provider: 'claude_routine',
    token: 'sk-ant-api03-test',
  });
  assert.equal(claudeStatus.status, 'awaiting_review');
  assert.ok(
    claudeStatus.activityLog?.some((evt) =>
      evt.message.includes('Claude session is idle')
    )
  );

  console.log('Phase 9 hardening, rate-limit, and poller backoff tests passed!');
}

runPhase9Tests().catch((err) => {
  console.error('Phase 9 test failed:', err);
  process.exit(1);
});
