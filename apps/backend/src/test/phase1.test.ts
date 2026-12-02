import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
import { decryptSecret, encryptSecret } from '../utils/crypto.js';

class InMemoryDataStore implements DataStore {
  private usersById = new Map<string, User>();
  private userIdByGithubId = new Map<bigint, string>();
  private encryptedTokens = new Map<string, string>();
  private reposById = new Map<string, Repo>();

  async upsertGitHubUser(input: UpsertGitHubUserInput): Promise<User> {
    const existingId = this.userIdByGithubId.get(input.githubUserId);
    const id = existingId ?? randomUUID();
    const existing = existingId ? this.usersById.get(existingId) : undefined;
    const user: User = {
      id,
      githubUserId: input.githubUserId.toString(),
      githubUsername: input.githubUsername,
      avatarUrl: input.avatarUrl,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    this.usersById.set(id, user);
    this.userIdByGithubId.set(input.githubUserId, id);
    this.encryptedTokens.set(id, input.encryptedGithubToken);
    return user;
  }

  async findUserById(userId: string): Promise<User | null> {
    return this.usersById.get(userId) ?? null;
  }

  async getEncryptedGithubToken(userId: string): Promise<string | null> {
    return this.encryptedTokens.get(userId) ?? null;
  }

  async listConnectedRepos(userId: string): Promise<Repo[]> {
    return Array.from(this.reposById.values()).filter((r) => r.userId === userId);
  }

  async upsertConnectedRepo(userId: string, input: ConnectRepoInput): Promise<Repo> {
    const existing = Array.from(this.reposById.values()).find(
      (r) => r.userId === userId && r.githubRepoId === input.githubRepoId
    );
    const repo: Repo = {
      id: existing?.id ?? randomUUID(),
      userId,
      githubRepoId: input.githubRepoId,
      fullName: input.fullName,
      defaultBranch: input.defaultBranch,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    this.reposById.set(repo.id, repo);
    return repo;
  }

  async listUserCredentials(_userId: string): Promise<UserCredentialSummary[]> {
    return [];
  }

  async upsertUserCredential(
    _userId: string,
    provider: ProviderId,
    _encryptedSecret: string
  ): Promise<UserCredentialSummary> {
    return {
      id: randomUUID(),
      provider,
      createdAt: new Date().toISOString(),
    };
  }

  async getEncryptedUserCredential(
    _userId: string,
    _provider: ProviderId
  ): Promise<string | null> {
    return null;
  }

  async deleteUserCredential(
    _userId: string,
    _provider: ProviderId
  ): Promise<boolean> {
    return false;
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
    _userId: string,
    _input: RegisterPushTokenInput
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
    return {
      totalTasks: 0,
      tasksThisMonth: 0,
      tasksLast30Days: 0,
      byStatus: [],
      byProvider: [],
    };
  }
}

class MockGitHubService implements GitHubService {
  buildAuthorizeUrl(params: {
    clientId: string;
    callbackUrl: string;
    state: string;
  }): string {
    const url = new URL('https://github.com/login/oauth/authorize');
    url.searchParams.set('client_id', params.clientId);
    url.searchParams.set('redirect_uri', params.callbackUrl);
    url.searchParams.set('scope', 'read:user repo');
    url.searchParams.set('state', params.state);
    return url.toString();
  }

  async exchangeCodeForToken(params: { code: string }): Promise<string> {
    assert.equal(params.code, 'valid_oauth_code');
    return 'gho_mock_github_access_token';
  }

  async getAuthenticatedUser(accessToken: string): Promise<GitHubUserProfile> {
    assert.equal(accessToken, 'gho_mock_github_access_token');
    return {
      githubUserId: 123456n,
      githubUsername: 'octocat',
      avatarUrl: 'https://avatars.githubusercontent.com/u/583231?v=4',
    };
  }

  async listUserRepos(
    accessToken: string,
    query?: string
  ): Promise<GitHubRepoSummary[]> {
    assert.equal(accessToken, 'gho_mock_github_access_token');
    const all: GitHubRepoSummary[] = [
      {
        githubRepoId: '991',
        name: 'walkie-codie',
        owner: 'octocat',
        fullName: 'octocat/walkie-codie',
        defaultBranch: 'main',
        isPrivate: true,
        description: 'Mobile coding agent control plane',
        htmlUrl: 'https://github.com/octocat/walkie-codie',
        updatedAt: '2026-12-01T00:00:00Z',
      },
      {
        githubRepoId: '992',
        name: 'other-repo',
        owner: 'octocat',
        fullName: 'octocat/other-repo',
        defaultBranch: 'develop',
        isPrivate: false,
        description: 'Another repo',
        htmlUrl: 'https://github.com/octocat/other-repo',
        updatedAt: '2026-11-30T00:00:00Z',
      },
    ];
    if (!query) return all;
    return all.filter((r) => r.fullName.toLowerCase().includes(query.toLowerCase()));
  }

  async listRepoBranches(
    accessToken: string,
    owner: string,
    repo: string
  ): Promise<GitHubBranch[]> {
    assert.equal(accessToken, 'gho_mock_github_access_token');
    assert.equal(owner, 'octocat');
    assert.equal(repo, 'walkie-codie');
    return [
      { name: 'main', isProtected: true },
      { name: 'feat/phase-1', isProtected: false },
    ];
  }

  async getPullRequestDiff(): Promise<PullRequestDiffPayload> {
    throw new Error('Not used in Phase 1 tests');
  }

  async mergePullRequest(): Promise<MergePullRequestResult> {
    throw new Error('Not used in Phase 1 tests');
  }

  async getCopilotPremiumUsage(): Promise<CopilotPremiumUsage> {
    return { available: false };
  }
}

async function runPhase1Tests() {
  // 1. Crypto round-trip check
  const encryptionKey = 'test_encryption_key_32_bytes_min';
  const encrypted = encryptSecret('secret_token_123', encryptionKey);
  assert.notEqual(encrypted, 'secret_token_123');
  assert.equal(decryptSecret(encrypted, encryptionKey), 'secret_token_123');

  const store = new InMemoryDataStore();
  const app = await buildApp({
    store,
    githubService: new MockGitHubService(),
    config: {
      jwtSecret: 'test_jwt_secret_key_for_phase_1',
      credentialEncryptionKey: encryptionKey,
      githubClientId: 'test_client_id',
      githubClientSecret: 'test_client_secret',
      githubCallbackUrl: 'http://localhost:3000/auth/github/callback',
    },
  });

  // 2. Unauthenticated /me and /repos return 401
  const unauthMe = await app.inject({ method: 'GET', url: '/me' });
  assert.equal(unauthMe.statusCode, 401);

  const unauthRepos = await app.inject({ method: 'GET', url: '/repos' });
  assert.equal(unauthRepos.statusCode, 401);

  // 3. Reject invalid redirect_uri
  const badRedirect = await app.inject({
    method: 'GET',
    url: '/auth/github/login?redirect_uri=https://evil.example/steal',
  });
  assert.equal(badRedirect.statusCode, 400);

  // 4. Initiate GitHub OAuth login
  const loginResp = await app.inject({
    method: 'GET',
    url: '/auth/github/login?redirect_uri=walkiecodie://auth/callback',
  });
  assert.equal(loginResp.statusCode, 302);
  const authorizeLocation = loginResp.headers.location as string;
  const authorizeUrl = new URL(authorizeLocation);
  assert.equal(authorizeUrl.origin, 'https://github.com');
  const state = authorizeUrl.searchParams.get('state');
  assert.ok(state, 'Expected signed OAuth state in redirect URL');

  // 5. Handle GitHub OAuth callback and issue session JWT
  const callbackResp = await app.inject({
    method: 'GET',
    url: `/auth/github/callback?code=valid_oauth_code&state=${encodeURIComponent(state)}`,
  });
  assert.equal(callbackResp.statusCode, 302);
  const mobileRedirect = new URL(callbackResp.headers.location as string);
  assert.equal(mobileRedirect.protocol, 'walkiecodie:');
  const sessionToken = mobileRedirect.searchParams.get('token');
  assert.ok(sessionToken, 'Expected session JWT token in callback redirect');

  // 6. Authenticated GET /me returns user profile without encrypted token
  const meResp = await app.inject({
    method: 'GET',
    url: '/me',
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  assert.equal(meResp.statusCode, 200);
  const meBody = meResp.json();
  assert.equal(meBody.githubUsername, 'octocat');
  assert.equal(meBody.githubUserId, '123456');
  assert.equal('encryptedGithubToken' in meBody, false);

  // 7. Authenticated GET /repos with search query
  const reposResp = await app.inject({
    method: 'GET',
    url: '/repos?q=walkie',
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  assert.equal(reposResp.statusCode, 200);
  const reposBody = reposResp.json();
  assert.equal(reposBody.repos.length, 1);
  assert.equal(reposBody.repos[0].fullName, 'octocat/walkie-codie');

  // 8. Authenticated GET /repos/:owner/:repo/branches
  const branchesResp = await app.inject({
    method: 'GET',
    url: '/repos/octocat/walkie-codie/branches',
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  assert.equal(branchesResp.statusCode, 200);
  assert.equal(branchesResp.json().branches.length, 2);

  // 9. Connect repo (POST /repos) & list connected (GET /repos/connected)
  const connectResp = await app.inject({
    method: 'POST',
    url: '/repos',
    headers: { Authorization: `Bearer ${sessionToken}` },
    payload: {
      githubRepoId: '991',
      fullName: 'octocat/walkie-codie',
      defaultBranch: 'feat/phase-1',
    },
  });
  assert.equal(connectResp.statusCode, 201);
  assert.equal(connectResp.json().defaultBranch, 'feat/phase-1');

  const connectedResp = await app.inject({
    method: 'GET',
    url: '/repos/connected',
    headers: { Authorization: `Bearer ${sessionToken}` },
  });
  assert.equal(connectedResp.statusCode, 200);
  assert.equal(connectedResp.json().repos.length, 1);

  await app.close();
  console.log('All Phase 1 backend tests passed!');
}

runPhase1Tests().catch((err) => {
  console.error('Phase 1 tests failed:', err);
  process.exit(1);
});
