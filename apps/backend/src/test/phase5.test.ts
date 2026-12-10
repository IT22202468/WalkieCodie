import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { GithubCopilotProvider, type AgentTaskProvider } from '@walkie-codie/providers';
import type {
  ConnectRepoInput,
  CopilotPremiumUsage,
  DevicePushToken,
  GitHubBranch,
  GitHubRepoSummary,
  MergeMethod,
  ProviderCredentials,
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
import { encryptSecret } from '../utils/crypto.js';

class InMemoryPhase5Store implements DataStore {
  private encryptedGithubTokens = new Map<string, string>();
  private encryptedProviderTokens = new Map<string, string>();
  private tasks = new Map<string, Task>();
  private events = new Map<string, TaskEvent[]>();

  seedGithubToken(userId: string, encrypted: string): void {
    this.encryptedGithubTokens.set(userId, encrypted);
  }
  seedProviderToken(userId: string, provider: ProviderId, encrypted: string): void {
    this.encryptedProviderTokens.set(`${userId}:${provider}`, encrypted);
  }
  seedTask(task: Task): void {
    this.tasks.set(task.id, task);
    this.events.set(task.id, []);
  }

  async upsertGitHubUser(_input: UpsertGitHubUserInput): Promise<User> {
    throw new Error('Not used');
  }
  async findUserById(): Promise<User | null> {
    return null;
  }
  async getEncryptedGithubToken(userId: string): Promise<string | null> {
    return this.encryptedGithubTokens.get(userId) ?? null;
  }
  async listConnectedRepos(): Promise<Repo[]> {
    return [];
  }
  async findRepoByIdForUser(): Promise<Repo | null> {
    return null;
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
    return this.encryptedProviderTokens.get(`${userId}:${provider}`) ?? null;
  }
  async deleteUserCredential(): Promise<boolean> {
    return false;
  }
  async createTaskWithEvent(_input: CreateTaskRecordInput): Promise<Task> {
    throw new Error('Not used');
  }
  async listUserTasks(): Promise<Task[]> {
    return [];
  }
  async findTaskDetailForUser(
    taskId: string,
    userId: string
  ): Promise<TaskDetailRecord | null> {
    const task = this.tasks.get(taskId);
    if (!task || task.userId !== userId) return null;
    return { task, events: this.events.get(taskId) ?? [] };
  }
  async listActiveTasksForPolling(): Promise<Task[]> {
    return [];
  }
  async updateTaskFromPoll(_input: UpdateTaskFromPollInput): Promise<UpdateTaskFromPollResult> {
    throw new Error('Not used');
  }

  async applyTaskAction(input: ApplyTaskActionInput): Promise<TaskDetailRecord | null> {
    const existing = this.tasks.get(input.taskId);
    if (!existing || existing.userId !== input.userId) {
      return null;
    }
    const updated: Task = {
      ...existing,
      status: input.status,
      ...(input.prompt !== undefined ? { prompt: input.prompt } : {}),
      updatedAt: new Date().toISOString(),
    };
    this.tasks.set(updated.id, updated);

    const list = this.events.get(updated.id) ?? [];
    list.push({
      id: randomUUID(),
      taskId: updated.id,
      type: input.eventType,
      payload: input.eventPayload,
      createdAt: new Date().toISOString(),
    });
    this.events.set(updated.id, list);

    return { task: updated, events: list };
  }

  async upsertDevicePushToken(
    _u: string,
    _i: RegisterPushTokenInput
  ): Promise<DevicePushToken> {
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
    return { totalTasks: 0, tasksThisMonth: 0, tasksLast30Days: 0, byStatus: [], byProvider: [] };
  }
}

class MockActionGitHubService implements GitHubService {
  public failMergeConflict = false;
  public lastMergeMethod: MergeMethod | undefined;

  buildAuthorizeUrl(): string {
    return '';
  }
  async exchangeCodeForToken(): Promise<string> {
    return '';
  }
  async getAuthenticatedUser(): Promise<GitHubUserProfile> {
    throw new Error('Not used');
  }
  async listUserRepos(): Promise<GitHubRepoSummary[]> {
    return [];
  }
  async listRepoBranches(): Promise<GitHubBranch[]> {
    return [];
  }
  async getPullRequestDiff(): Promise<PullRequestDiffPayload> {
    throw new Error('Not used');
  }

  async mergePullRequest(
    accessToken: string,
    owner: string,
    repo: string,
    pullNumber: number,
    options?: { mergeMethod?: MergeMethod; commitTitle?: string }
  ): Promise<MergePullRequestResult> {
    assert.equal(accessToken, 'gho_user_token');
    assert.equal(owner, 'octocat');
    assert.equal(repo, 'walkie-codie');
    assert.equal(pullNumber, 42);
    this.lastMergeMethod = options?.mergeMethod;

    if (this.failMergeConflict) {
      const err = new Error('Pull Request is not mergeable') as Error & { status: number };
      err.status = 405;
      throw err;
    }

    return {
      merged: true,
      sha: 'abc123merge',
      message: 'Pull Request successfully merged',
    };
  }

  async getCopilotPremiumUsage(): Promise<CopilotPremiumUsage> {
    return { available: false };
  }
}

class MockPhase5Provider implements AgentTaskProvider {
  readonly id = 'github_copilot' as const;
  public followupCalls: Array<{ id: string; prompt: string; token: string }> = [];
  public throwUnsupportedCancel = false;

  async createTask(): Promise<{ providerTaskId: string }> {
    return { providerTaskId: '1' };
  }
  async getTaskStatus(): Promise<{ status: 'queued' }> {
    return { status: 'queued' };
  }
  async sendFollowup(
    providerTaskId: string,
    prompt: string,
    creds: ProviderCredentials
  ): Promise<void> {
    this.followupCalls.push({ id: providerTaskId, prompt, token: creds.token });
  }
  async cancelTask(): Promise<void> {
    if (this.throwUnsupportedCancel) {
      throw new Error(
        'GitHub Agent Tasks REST API does not currently support programmatic task cancellation'
      );
    }
  }
}

async function runPhase5Tests() {
  // 1. GithubCopilotProvider.sendFollowup posts @copilot PR comment
  const postedComments: Array<{ url: string; body: string }> = [];
  const copilotProvider = new GithubCopilotProvider({
    fetchFn: async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/agents/tasks/task-99') && init?.method === 'GET') {
        return new Response(
          JSON.stringify({
            id: 'task-99',
            pull_request: {
              html_url: 'https://github.com/octocat/walkie-codie/pull/42',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (
        url.endsWith('/repos/octocat/walkie-codie/issues/42/comments') &&
        init?.method === 'POST'
      ) {
        postedComments.push({
          url,
          body: JSON.parse(init.body as string).body,
        });
        return new Response(JSON.stringify({ id: 1001 }), { status: 201 });
      }
      return new Response('{}', { status: 404 });
    },
  });

  await copilotProvider.sendFollowup('task-99', 'Also add unit tests', {
    provider: 'github_copilot',
    token: 'github_pat_123',
  });
  assert.equal(postedComments.length, 1);
  assert.equal(postedComments[0].body, '@copilot Also add unit tests');

  // 2. Backend routes: followup, approve, cancel
  const jwtSecret = 'phase5_test_jwt_secret';
  const encryptionKey = 'phase5_test_encryption_key_32_ch';
  const store = new InMemoryPhase5Store();
  const githubService = new MockActionGitHubService();
  const mockProvider = new MockPhase5Provider();
  const userId = randomUUID();

  store.seedGithubToken(userId, encryptSecret('gho_user_token', encryptionKey));
  store.seedProviderToken(
    userId,
    'github_copilot',
    encryptSecret('github_pat_secret', encryptionKey)
  );

  const reviewTask: Task = {
    id: randomUUID(),
    repoId: randomUUID(),
    userId,
    provider: 'github_copilot',
    providerTaskId: 'copilot-1',
    status: 'awaiting_review',
    prompt: 'Initial prompt',
    prUrl: 'https://github.com/octocat/walkie-codie/pull/42',
    repoFullName: 'octocat/walkie-codie',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const cancelTask: Task = {
    ...reviewTask,
    id: randomUUID(),
    providerTaskId: 'copilot-2',
    status: 'in_progress',
    prUrl: null,
  };

  store.seedTask(reviewTask);
  store.seedTask(cancelTask);

  const app = await buildApp({
    store,
    githubService,
    getProvider: () => mockProvider,
    enablePoller: false,
    config: { jwtSecret, credentialEncryptionKey: encryptionKey },
  });

  const token = await signSessionToken(
    { userId, githubUsername: 'octocat' },
    jwtSecret
  );

  // Follow-up
  const followupResp = await app.inject({
    method: 'POST',
    url: `/tasks/${reviewTask.id}/followup`,
    headers: { Authorization: `Bearer ${token}` },
    payload: { prompt: 'Rename variable to camelCase' },
  });
  assert.equal(followupResp.statusCode, 200);
  const followupBody = followupResp.json() as TaskDetailRecord;
  assert.equal(followupBody.task.status, 'in_progress');
  assert.equal(followupBody.task.prompt, 'Rename variable to camelCase');
  assert.equal(followupBody.events.at(-1)?.type, 'followup');
  assert.equal(mockProvider.followupCalls[0].token, 'github_pat_secret');

  // Approve fails with 409 on GitHub merge conflict without completing task
  githubService.failMergeConflict = true;
  const conflictResp = await app.inject({
    method: 'POST',
    url: `/tasks/${reviewTask.id}/approve`,
    headers: { Authorization: `Bearer ${token}` },
    payload: { mergeMethod: 'squash' },
  });
  assert.equal(conflictResp.statusCode, 409);

  // Approve succeeds when mergeable
  githubService.failMergeConflict = false;
  const approveResp = await app.inject({
    method: 'POST',
    url: `/tasks/${reviewTask.id}/approve`,
    headers: { Authorization: `Bearer ${token}` },
    payload: { mergeMethod: 'rebase' },
  });
  assert.equal(approveResp.statusCode, 200);
  assert.equal(githubService.lastMergeMethod, 'rebase');
  const approveBody = approveResp.json() as TaskDetailRecord;
  assert.equal(approveBody.task.status, 'completed');
  assert.equal(approveBody.events.at(-1)?.payload.mergeSha, 'abc123merge');

  // Terminal task rejects follow-up
  const afterComplete = await app.inject({
    method: 'POST',
    url: `/tasks/${reviewTask.id}/followup`,
    headers: { Authorization: `Bearer ${token}` },
    payload: { prompt: 'One more thing' },
  });
  assert.equal(afterComplete.statusCode, 400);

  // Cancel marks task cancelled even when provider lacks remote cancel API
  mockProvider.throwUnsupportedCancel = true;
  const cancelResp = await app.inject({
    method: 'POST',
    url: `/tasks/${cancelTask.id}/cancel`,
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(cancelResp.statusCode, 200);
  const cancelBody = cancelResp.json() as TaskDetailRecord & { warning?: string };
  assert.equal(cancelBody.task.status, 'cancelled');
  assert.ok(cancelBody.warning?.includes('does not currently support'));

  await app.close();
  console.log('All Phase 5 approve/followup/cancel tests passed!');
}

runPhase5Tests().catch((err) => {
  console.error('Phase 5 tests failed:', err);
  process.exit(1);
});
