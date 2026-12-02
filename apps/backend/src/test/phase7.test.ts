import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AgentTaskProvider } from '@walkie-codie/providers';
import type {
  ConnectRepoInput,
  CopilotPremiumUsage,
  DevicePushToken,
  GitHubBranch,
  GitHubRepoSummary,
  ProviderId,
  RegisterPushTokenInput,
  Repo,
  Task,
  TaskEvent,
  UsageSummaryResponse,
  User,
  UserCredentialSummary,
} from '@walkie-codie/shared-types';
import { buildApp } from '../app.js';
import {
  summarizeUsageRows,
  type ApplyTaskActionInput,
  type CreateTaskRecordInput,
  type DataStore,
  type LocalUsageMetrics,
  type TaskDetailRecord,
  type UpdateTaskFromPollInput,
  type UpdateTaskFromPollResult,
  type UpsertGitHubUserInput,
} from '../services/data-store.js';
import type {
  GitHubService,
  GitHubUserProfile,
  MergePullRequestResult,
  PullRequestDiffPayload,
} from '../services/github-oauth.service.js';
import { signSessionToken } from '../services/jwt.service.js';
import type { PushPayload, PushSender, PushSendResult } from '../services/push.service.js';
import { encryptSecret } from '../utils/crypto.js';

class InMemoryPhase7Store implements DataStore {
  private tokens = new Map<string, DevicePushToken>();
  private credentials = new Map<string, string>();
  private tasks = new Map<string, Task>();

  seedCredential(userId: string, provider: ProviderId, encrypted: string): void {
    this.credentials.set(`${userId}:${provider}`, encrypted);
  }

  seedTask(task: Task): void {
    this.tasks.set(task.id, task);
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
    return this.credentials.get(`${userId}:${provider}`) ?? null;
  }
  async deleteUserCredential(): Promise<boolean> {
    return false;
  }
  async createTaskWithEvent(_i: CreateTaskRecordInput): Promise<Task> {
    throw new Error('Not used');
  }
  async listUserTasks(userId: string): Promise<Task[]> {
    return Array.from(this.tasks.values()).filter((t) => t.userId === userId);
  }
  async findTaskDetailForUser(
    taskId: string,
    userId: string
  ): Promise<TaskDetailRecord | null> {
    const t = this.tasks.get(taskId);
    if (!t || t.userId !== userId) return null;
    return { task: t, events: [] };
  }
  async listActiveTasksForPolling(): Promise<Task[]> {
    return Array.from(this.tasks.values()).filter(
      (t) => t.status === 'queued' || t.status === 'in_progress'
    );
  }
  async updateTaskFromPoll(
    input: UpdateTaskFromPollInput
  ): Promise<UpdateTaskFromPollResult> {
    const existing = this.tasks.get(input.taskId)!;
    const updated: Task = {
      ...existing,
      status: input.status,
      prUrl: input.prUrl ?? existing.prUrl,
      updatedAt: new Date().toISOString(),
    };
    this.tasks.set(updated.id, updated);
    const newEvents: TaskEvent[] = (input.events ?? []).map((e) => ({
      id: randomUUID(),
      taskId: updated.id,
      type: e.type,
      payload: e.payload,
      createdAt: new Date().toISOString(),
    }));
    return { task: updated, newEvents };
  }
  async applyTaskAction(_i: ApplyTaskActionInput): Promise<TaskDetailRecord | null> {
    return null;
  }

  async upsertDevicePushToken(
    userId: string,
    input: RegisterPushTokenInput
  ): Promise<DevicePushToken> {
    const now = new Date().toISOString();
    const existing = this.tokens.get(input.token);
    const record: DevicePushToken = {
      id: existing?.id ?? randomUUID(),
      userId,
      token: input.token,
      platform: input.platform,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    this.tokens.set(input.token, record);
    return record;
  }

  async deleteDevicePushToken(userId: string, token: string): Promise<boolean> {
    const existing = this.tokens.get(token);
    if (!existing || existing.userId !== userId) return false;
    return this.tokens.delete(token);
  }

  async deletePushTokensByValues(tokens: string[]): Promise<void> {
    for (const t of tokens) {
      this.tokens.delete(t);
    }
  }

  async listUserPushTokens(userId: string): Promise<string[]> {
    return Array.from(this.tokens.values())
      .filter((t) => t.userId === userId)
      .map((t) => t.token);
  }

  async getUserUsageMetrics(userId: string): Promise<LocalUsageMetrics> {
    const userTasks = Array.from(this.tasks.values()).filter((t) => t.userId === userId);
    return summarizeUsageRows(userTasks);
  }
}

class MockPushSender implements PushSender {
  readonly isEnabled = true;
  public sent: PushPayload[] = [];
  public staleTokenToPrune: string | null = null;

  async sendMulticast(payload: PushPayload): Promise<PushSendResult> {
    this.sent.push(payload);
    const invalidTokens =
      this.staleTokenToPrune && payload.tokens.includes(this.staleTokenToPrune)
        ? [this.staleTokenToPrune]
        : [];
    return {
      successCount: payload.tokens.length - invalidTokens.length,
      invalidTokens,
    };
  }
}

class MockUsageGitHubService implements GitHubService {
  public mockUsage: CopilotPremiumUsage = {
    available: true,
    totalRequests: 42,
    billedAmount: 0,
    periodLabel: '2026-12',
  };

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
  async mergePullRequest(): Promise<MergePullRequestResult> {
    throw new Error('Not used');
  }
  async getCopilotPremiumUsage(): Promise<CopilotPremiumUsage> {
    return this.mockUsage;
  }
}

class MockPhase7Provider implements AgentTaskProvider {
  readonly id = 'github_copilot' as const;
  private stage = 0;

  async createTask(): Promise<{ providerTaskId: string }> {
    return { providerTaskId: '1' };
  }
  async getTaskStatus() {
    this.stage += 1;
    if (this.stage === 1) {
      return { status: 'in_progress' as const };
    }
    return {
      status: 'awaiting_review' as const,
      prUrl: 'https://github.com/octocat/walkie-codie/pull/101',
    };
  }
  async sendFollowup(): Promise<void> {}
  async cancelTask(): Promise<void> {}
}

async function runPhase7Tests() {
  const jwtSecret = 'phase7_test_jwt_secret';
  const encryptionKey = 'phase7_test_encryption_key_32_ch';
  const store = new InMemoryPhase7Store();
  const pushSender = new MockPushSender();
  const githubService = new MockUsageGitHubService();
  const provider = new MockPhase7Provider();

  const userId = randomUUID();
  const taskId = randomUUID();

  store.seedCredential(
    userId,
    'github_copilot',
    encryptSecret('github_pat_phase7', encryptionKey)
  );
  store.seedTask({
    id: taskId,
    repoId: randomUUID(),
    userId,
    provider: 'github_copilot',
    providerTaskId: 'copilot-7',
    status: 'queued',
    prompt: 'Add dark mode and push alerts',
    prUrl: null,
    repoFullName: 'octocat/walkie-codie',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  store.seedTask({
    id: randomUUID(),
    repoId: randomUUID(),
    userId,
    provider: 'github_copilot',
    providerTaskId: 'copilot-8',
    status: 'completed',
    prompt: 'Completed earlier task',
    prUrl: 'https://github.com/octocat/walkie-codie/pull/50',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  const app = await buildApp({
    store,
    githubService,
    getProvider: () => provider,
    pushSender,
    enablePoller: false,
    config: { jwtSecret, credentialEncryptionKey: encryptionKey },
  });

  const token = await signSessionToken(
    { userId, githubUsername: 'octocat' },
    jwtSecret
  );

  // 1. Register push tokens
  const unauthPush = await app.inject({
    method: 'POST',
    url: '/devices/push-token',
    payload: { token: 'fcm_tok_1', platform: 'android' },
  });
  assert.equal(unauthPush.statusCode, 401);

  const reg1 = await app.inject({
    method: 'POST',
    url: '/devices/push-token',
    headers: { Authorization: `Bearer ${token}` },
    payload: { token: 'fcm_tok_valid', platform: 'android' },
  });
  assert.equal(reg1.statusCode, 201);

  const reg2 = await app.inject({
    method: 'POST',
    url: '/devices/push-token',
    headers: { Authorization: `Bearer ${token}` },
    payload: { token: 'fcm_tok_stale', platform: 'ios' },
  });
  assert.equal(reg2.statusCode, 201);
  pushSender.staleTokenToPrune = 'fcm_tok_stale';

  // 2. Transition queued -> in_progress does NOT push notification
  await app.inject({
    method: 'POST',
    url: `/tasks/${taskId}/sync`,
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(pushSender.sent.length, 0);

  // 3. Transition in_progress -> awaiting_review DOES push notification & prunes stale token
  await app.inject({
    method: 'POST',
    url: `/tasks/${taskId}/sync`,
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(pushSender.sent.length, 1);
  assert.equal(pushSender.sent[0].title, 'PR Ready for Review');
  assert.equal(pushSender.sent[0].data.taskId, taskId);
  assert.equal(pushSender.sent[0].data.status, 'awaiting_review');
  assert.deepEqual(await store.listUserPushTokens(userId), ['fcm_tok_valid']);

  // 4. Delete push token
  const delResp = await app.inject({
    method: 'DELETE',
    url: '/devices/push-token',
    headers: { Authorization: `Bearer ${token}` },
    payload: { token: 'fcm_tok_valid' },
  });
  assert.equal(delResp.statusCode, 200);
  assert.equal(delResp.json().deleted, true);
  assert.deepEqual(await store.listUserPushTokens(userId), []);

  // 5. Usage endpoint returns task summary + Copilot premium usage
  const usageResp = await app.inject({
    method: 'GET',
    url: '/usage',
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(usageResp.statusCode, 200);
  const usageBody = usageResp.json() as UsageSummaryResponse;
  assert.equal(usageBody.totalTasks, 2);
  assert.equal(usageBody.tasksThisMonth, 2);
  assert.equal(usageBody.tasksLast30Days, 2);
  assert.equal(usageBody.copilotPremiumUsage.available, true);
  assert.equal(usageBody.copilotPremiumUsage.totalRequests, 42);

  // 6. Usage endpoint falls back gracefully when GitHub billing is unavailable
  githubService.mockUsage = {
    available: false,
    reason: 'Org seat billing hidden',
  };
  const fallbackUsage = await app.inject({
    method: 'GET',
    url: '/usage',
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(fallbackUsage.statusCode, 200);
  assert.equal(fallbackUsage.json().copilotPremiumUsage.available, false);
  assert.equal(fallbackUsage.json().totalTasks, 2);

  await app.close();
  console.log('All Phase 7 push notification & usage tests passed!');
}

runPhase7Tests().catch((err) => {
  console.error('Phase 7 tests failed:', err);
  process.exit(1);
});
