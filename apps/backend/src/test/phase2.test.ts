import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { GithubCopilotProvider } from '@walkie-codie/providers';
import type {
  ConnectRepoInput,
  DevicePushToken,
  ProviderId,
  RegisterPushTokenInput,
  Repo,
  Task,
  User,
  UserCredentialSummary,
} from '@walkie-codie/shared-types';
import { buildApp } from '../app.js';
import type {
  CreateTaskRecordInput,
  DataStore,
  LocalUsageMetrics,
  TaskDetailRecord,
  UpdateTaskFromPollInput,
  UpdateTaskFromPollResult,
  UpsertGitHubUserInput,
} from '../services/data-store.js';
import { signSessionToken } from '../services/jwt.service.js';
import { decryptSecret } from '../utils/crypto.js';

class InMemoryPhase2Store implements DataStore {
  private credentials = new Map<
    string,
    { id: string; userId: string; provider: ProviderId; encryptedSecret: string; createdAt: string }
  >();

  async upsertGitHubUser(_input: UpsertGitHubUserInput): Promise<User> {
    throw new Error('Not used');
  }
  async findUserById(_userId: string): Promise<User | null> {
    return null;
  }
  async getEncryptedGithubToken(_userId: string): Promise<string | null> {
    return null;
  }
  async listConnectedRepos(_userId: string): Promise<Repo[]> {
    return [];
  }
  async upsertConnectedRepo(_userId: string, _input: ConnectRepoInput): Promise<Repo> {
    throw new Error('Not used');
  }

  private key(userId: string, provider: ProviderId): string {
    return `${userId}:${provider}`;
  }

  async listUserCredentials(userId: string): Promise<UserCredentialSummary[]> {
    return Array.from(this.credentials.values())
      .filter((item) => item.userId === userId)
      .map((item) => ({
        id: item.id,
        provider: item.provider,
        createdAt: item.createdAt,
      }));
  }

  async upsertUserCredential(
    userId: string,
    provider: ProviderId,
    encryptedSecret: string
  ): Promise<UserCredentialSummary> {
    const k = this.key(userId, provider);
    const existing = this.credentials.get(k);
    const row = {
      id: existing?.id ?? randomUUID(),
      userId,
      provider,
      encryptedSecret,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    this.credentials.set(k, row);
    return {
      id: row.id,
      provider: row.provider,
      createdAt: row.createdAt,
    };
  }

  async getEncryptedUserCredential(
    userId: string,
    provider: ProviderId
  ): Promise<string | null> {
    return this.credentials.get(this.key(userId, provider))?.encryptedSecret ?? null;
  }

  async deleteUserCredential(userId: string, provider: ProviderId): Promise<boolean> {
    return this.credentials.delete(this.key(userId, provider));
  }

  async findRepoByIdForUser(_repoId: string, _userId: string): Promise<Repo | null> {
    return null;
  }

  async createTaskWithEvent(_input: CreateTaskRecordInput): Promise<Task> {
    throw new Error('Not used');
  }

  async listUserTasks(_userId: string): Promise<Task[]> {
    return [];
  }

  async findTaskDetailForUser(
    _taskId: string,
    _userId: string
  ): Promise<TaskDetailRecord | null> {
    return null;
  }

  async listActiveTasksForPolling(): Promise<Task[]> {
    return [];
  }

  async updateTaskFromPoll(_input: UpdateTaskFromPollInput): Promise<UpdateTaskFromPollResult> {
    throw new Error('Not used');
  }

  async applyTaskAction(): Promise<TaskDetailRecord | null> {
    return null;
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

async function runPhase2Tests() {
  const jwtSecret = 'phase2_test_jwt_secret';
  const encryptionKey = 'phase2_test_encryption_key_32_ch';
  const store = new InMemoryPhase2Store();

  const app = await buildApp({
    store,
    validateCredential: async (_provider, secret) => {
      if (secret === 'bad_pat') {
        throw new Error('GitHub rejected this PAT (401 Bad credentials).');
      }
    },
    config: {
      jwtSecret,
      credentialEncryptionKey: encryptionKey,
    },
  });

  const userId = randomUUID();
  const token = await signSessionToken(
    { userId, githubUsername: 'octocat' },
    jwtSecret
  );

  // 1. Unauthenticated requests are rejected
  const unauthGet = await app.inject({ method: 'GET', url: '/credentials' });
  assert.equal(unauthGet.statusCode, 401);

  const unauthPost = await app.inject({
    method: 'POST',
    url: '/credentials/github_copilot',
    payload: { secret: 'github_pat_valid' },
  });
  assert.equal(unauthPost.statusCode, 401);

  // 2. Reject invalid provider or invalid PAT
  const badProvider = await app.inject({
    method: 'POST',
    url: '/credentials/unknown_provider',
    headers: { Authorization: `Bearer ${token}` },
    payload: { secret: 'abc' },
  });
  assert.equal(badProvider.statusCode, 400);

  const rejectedPat = await app.inject({
    method: 'POST',
    url: '/credentials/github_copilot',
    headers: { Authorization: `Bearer ${token}` },
    payload: { secret: 'bad_pat' },
  });
  assert.equal(rejectedPat.statusCode, 400);

  // 3. Store encrypted credential and never return secret
  const storeResp = await app.inject({
    method: 'POST',
    url: '/credentials/github_copilot',
    headers: { Authorization: `Bearer ${token}` },
    payload: { secret: 'github_pat_first_secret' },
  });
  assert.equal(storeResp.statusCode, 201);
  const storeBody = storeResp.json();
  assert.equal(storeBody.provider, 'github_copilot');
  assert.equal('encryptedSecret' in storeBody, false);
  assert.equal('secret' in storeBody, false);

  const encryptedInStore = await store.getEncryptedUserCredential(
    userId,
    'github_copilot'
  );
  assert.ok(encryptedInStore);
  assert.notEqual(encryptedInStore, 'github_pat_first_secret');
  assert.equal(
    decryptSecret(encryptedInStore, encryptionKey),
    'github_pat_first_secret'
  );

  // 4. Upsert replaces existing credential without duplicate rows
  const updateResp = await app.inject({
    method: 'POST',
    url: '/credentials/github_copilot',
    headers: { Authorization: `Bearer ${token}` },
    payload: { secret: 'github_pat_rotated_secret' },
  });
  assert.equal(updateResp.statusCode, 201);

  const listResp = await app.inject({
    method: 'GET',
    url: '/credentials',
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(listResp.statusCode, 200);
  const listBody = listResp.json();
  assert.equal(listBody.credentials.length, 1);
  assert.equal(listBody.credentials[0].provider, 'github_copilot');

  const updatedEncrypted = await store.getEncryptedUserCredential(
    userId,
    'github_copilot'
  );
  assert.equal(
    decryptSecret(updatedEncrypted!, encryptionKey),
    'github_pat_rotated_secret'
  );

  // 5. Delete credential
  const deleteResp = await app.inject({
    method: 'DELETE',
    url: '/credentials/github_copilot',
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(deleteResp.statusCode, 200);
  assert.equal(deleteResp.json().deleted, true);

  const listAfterDelete = await app.inject({
    method: 'GET',
    url: '/credentials',
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(listAfterDelete.json().credentials.length, 0);

  await app.close();

  // 6. GithubCopilotProvider unit tests (mocked fetch against Agent Tasks API)
  const calls: Array<{ url: string; method?: string; body?: string; auth?: string }> = [];
  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({
      url,
      method: init?.method,
      body: typeof init?.body === 'string' ? init.body : undefined,
      auth: headers.Authorization,
    });

    if (url.endsWith('/agents/repos/octocat/walkie-codie/tasks') && init?.method === 'POST') {
      return new Response(
        JSON.stringify({
          id: 'task-uuid-123',
          state: 'queued',
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.endsWith('/agents/tasks/task-uuid-123') && init?.method === 'GET') {
      return new Response(
        JSON.stringify({
          id: 'task-uuid-123',
          state: 'waiting_for_user',
          html_url: 'https://github.com/octocat/walkie-codie/copilot/tasks/task-uuid-123',
          updated_at: '2026-12-02T00:00:00Z',
          pull_request: {
            html_url: 'https://github.com/octocat/walkie-codie/pull/42',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(JSON.stringify({ message: 'Forbidden' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const provider = new GithubCopilotProvider({ fetchFn: mockFetch });
  const created = await provider.createTask({
    repoFullName: 'octocat/walkie-codie',
    baseBranch: 'main',
    prompt: 'Add dark mode toggle',
    userCredentials: { provider: 'github_copilot', token: 'github_pat_123' },
  });
  assert.equal(created.providerTaskId, 'task-uuid-123');
  assert.equal(calls[0].auth, 'Bearer github_pat_123');
  assert.deepEqual(JSON.parse(calls[0].body!), {
    prompt: 'Add dark mode toggle',
    base_ref: 'main',
    create_pull_request: true,
  });

  const statusResult = await provider.getTaskStatus('task-uuid-123', {
    provider: 'github_copilot',
    token: 'github_pat_123',
  });
  assert.equal(statusResult.status, 'awaiting_review');
  assert.equal(statusResult.prUrl, 'https://github.com/octocat/walkie-codie/pull/42');
  assert.equal(statusResult.activityLog?.length, 1);

  await assert.rejects(
    () =>
      provider.cancelTask('task-uuid-123', {
        provider: 'github_copilot',
        token: 'github_pat_123',
      }),
    /does not currently support programmatic task cancellation/
  );

  await assert.rejects(
    () =>
      provider.getTaskStatus('missing-task', {
        provider: 'github_copilot',
        token: 'github_pat_123',
      }),
    /403/
  );

  console.log('All Phase 2 backend & provider tests passed!');
}

runPhase2Tests().catch((err) => {
  console.error('Phase 2 tests failed:', err);
  process.exit(1);
});
