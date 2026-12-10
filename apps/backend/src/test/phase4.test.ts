import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type {
  ConnectRepoInput,
  CopilotPremiumUsage,
  DevicePushToken,
  GitHubBranch,
  GitHubRepoSummary,
  RegisterPushTokenInput,
  Repo,
  Task,
  TaskDiffResponse,
  TaskEvent,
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
import type {
  GitHubService,
  GitHubUserProfile,
  MergePullRequestResult,
  PullRequestDiffPayload,
} from '../services/github-oauth.service.js';
import { signSessionToken } from '../services/jwt.service.js';
import { encryptSecret } from '../utils/crypto.js';
import { parsePullRequestUrl } from '../utils/github-pr.js';

class InMemoryPhase4Store implements DataStore {
  private encryptedTokens = new Map<string, string>();
  private tasks = new Map<string, Task>();

  seedGithubToken(userId: string, encryptedToken: string): void {
    this.encryptedTokens.set(userId, encryptedToken);
  }

  seedTask(task: Task): void {
    this.tasks.set(task.id, task);
  }

  async upsertGitHubUser(_input: UpsertGitHubUserInput): Promise<User> {
    throw new Error('Not used');
  }
  async findUserById(_userId: string): Promise<User | null> {
    return null;
  }
  async getEncryptedGithubToken(userId: string): Promise<string | null> {
    return this.encryptedTokens.get(userId) ?? null;
  }
  async listConnectedRepos(_userId: string): Promise<Repo[]> {
    return [];
  }
  async findRepoByIdForUser(_repoId: string, _userId: string): Promise<Repo | null> {
    return null;
  }
  async upsertConnectedRepo(_userId: string, _input: ConnectRepoInput): Promise<Repo> {
    throw new Error('Not used');
  }
  async listUserCredentials(_userId: string): Promise<UserCredentialSummary[]> {
    return [];
  }
  async upsertUserCredential(): Promise<UserCredentialSummary> {
    throw new Error('Not used');
  }
  async getEncryptedUserCredential(): Promise<string | null> {
    return null;
  }
  async deleteUserCredential(): Promise<boolean> {
    return false;
  }
  async createTaskWithEvent(_input: CreateTaskRecordInput): Promise<Task> {
    throw new Error('Not used');
  }
  async listUserTasks(_userId: string): Promise<Task[]> {
    return [];
  }
  async findTaskDetailForUser(
    taskId: string,
    userId: string
  ): Promise<TaskDetailRecord | null> {
    const task = this.tasks.get(taskId);
    if (!task || task.userId !== userId) {
      return null;
    }
    const events: TaskEvent[] = [];
    return { task, events };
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

class MockDiffGitHubService implements GitHubService {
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

  async getPullRequestDiff(
    accessToken: string,
    owner: string,
    repo: string,
    pullNumber: number
  ): Promise<PullRequestDiffPayload> {
    assert.equal(accessToken, 'gho_user_login_token');
    assert.equal(owner, 'octocat');
    assert.equal(repo, 'walkie-codie');
    assert.equal(pullNumber, 42);

    return {
      prNumber: 42,
      prTitle: 'Add dark mode toggle',
      prState: 'open',
      merged: false,
      prUrl: 'https://github.com/octocat/walkie-codie/pull/42',
      headRef: 'copilot/dark-mode',
      baseRef: 'main',
      totalAdditions: 12,
      totalDeletions: 3,
      changedFiles: 2,
      files: [
        {
          filename: 'lib/app.dart',
          status: 'modified',
          additions: 10,
          deletions: 3,
          changes: 13,
          patch: '@@ -10,4 +10,11 @@\n-  themeMode: ThemeMode.light,\n+  themeMode: ThemeMode.dark,',
          previousFilename: null,
        },
        {
          filename: 'assets/logo.png',
          status: 'added',
          additions: 2,
          deletions: 0,
          changes: 2,
          patch: null,
          previousFilename: null,
        },
      ],
    };
  }

  async mergePullRequest(): Promise<MergePullRequestResult> {
    throw new Error('Not used in Phase 4 tests');
  }

  async getCopilotPremiumUsage(): Promise<CopilotPremiumUsage> {
    return { available: false };
  }
}

async function runPhase4Tests() {
  // 1. PR URL parser unit tests
  assert.deepEqual(
    parsePullRequestUrl('https://github.com/octocat/walkie-codie/pull/42'),
    { owner: 'octocat', repo: 'walkie-codie', pullNumber: 42 }
  );
  assert.deepEqual(
    parsePullRequestUrl('https://github.com/octocat/walkie-codie/pull/42/files'),
    { owner: 'octocat', repo: 'walkie-codie', pullNumber: 42 }
  );
  assert.equal(parsePullRequestUrl('https://github.com/octocat/walkie-codie/issues/42'), null);
  assert.equal(parsePullRequestUrl('not-a-url'), null);

  const jwtSecret = 'phase4_test_jwt_secret';
  const encryptionKey = 'phase4_test_encryption_key_32_ch';
  const store = new InMemoryPhase4Store();
  const userId = randomUUID();
  const otherUserId = randomUUID();

  store.seedGithubToken(
    userId,
    encryptSecret('gho_user_login_token', encryptionKey)
  );

  const taskWithoutPr: Task = {
    id: randomUUID(),
    repoId: randomUUID(),
    userId,
    provider: 'github_copilot',
    providerTaskId: 'copilot-1',
    status: 'in_progress',
    prompt: 'Working...',
    prUrl: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const taskWithPr: Task = {
    id: randomUUID(),
    repoId: randomUUID(),
    userId,
    provider: 'github_copilot',
    providerTaskId: 'copilot-2',
    status: 'awaiting_review',
    prompt: 'Add dark mode toggle',
    prUrl: 'https://github.com/octocat/walkie-codie/pull/42',
    repoFullName: 'octocat/walkie-codie',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  store.seedTask(taskWithoutPr);
  store.seedTask(taskWithPr);

  const app = await buildApp({
    store,
    githubService: new MockDiffGitHubService(),
    enablePoller: false,
    config: {
      jwtSecret,
      credentialEncryptionKey: encryptionKey,
    },
  });

  const token = await signSessionToken(
    { userId, githubUsername: 'octocat' },
    jwtSecret
  );
  const otherToken = await signSessionToken(
    { userId: otherUserId, githubUsername: 'intruder' },
    jwtSecret
  );

  // 2. Unauthenticated rejected
  const unauth = await app.inject({
    method: 'GET',
    url: `/tasks/${taskWithPr.id}/diff`,
  });
  assert.equal(unauth.statusCode, 401);

  // 3. Invalid task UUID rejected
  const badUuid = await app.inject({
    method: 'GET',
    url: '/tasks/not-a-uuid/diff',
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(badUuid.statusCode, 400);

  // 4. Ownership enforced
  const forbidden = await app.inject({
    method: 'GET',
    url: `/tasks/${taskWithPr.id}/diff`,
    headers: { Authorization: `Bearer ${otherToken}` },
  });
  assert.equal(forbidden.statusCode, 404);

  // 5. Task without PR returns 400
  const noPr = await app.inject({
    method: 'GET',
    url: `/tasks/${taskWithoutPr.id}/diff`,
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(noPr.statusCode, 400);

  // 6. Happy path returns PR diff metadata and file patches
  const ok = await app.inject({
    method: 'GET',
    url: `/tasks/${taskWithPr.id}/diff`,
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(ok.statusCode, 200);
  const body = ok.json() as TaskDiffResponse;
  assert.equal(body.taskId, taskWithPr.id);
  assert.equal(body.prNumber, 42);
  assert.equal(body.prTitle, 'Add dark mode toggle');
  assert.equal(body.headRef, 'copilot/dark-mode');
  assert.equal(body.baseRef, 'main');
  assert.equal(body.totalAdditions, 12);
  assert.equal(body.totalDeletions, 3);
  assert.equal(body.files.length, 2);
  assert.equal(body.files[0].filename, 'lib/app.dart');
  assert.ok(body.files[0].patch?.includes('+  themeMode: ThemeMode.dark,'));
  assert.equal(body.files[1].patch, null);

  await app.close();
  console.log('All Phase 4 PR diff tests passed!');
}

runPhase4Tests().catch((err) => {
  console.error('Phase 4 tests failed:', err);
  process.exit(1);
});
