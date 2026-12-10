import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  ClaudeRoutineProvider,
  GeminiAntigravityProvider,
  GitWorkspaceManager,
  buildSafeChildEnv,
  type AgentTaskProvider,
  type CommandRunner,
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
import { validateEnv } from '../config/env.js';
import type {
  ApplyTaskActionInput,
  CreateTaskRecordInput,
  DataStore,
  LocalUsageMetrics,
  TaskDetailRecord,
  UpdateTaskFromPollResult,
  UpsertGitHubUserInput,
} from '../services/data-store.js';
import { summarizeUsageRows } from '../services/data-store.js';
import type {
  GitHubService,
  GitHubUserProfile,
  MergePullRequestResult,
  PullRequestDiffPayload,
} from '../services/github-oauth.service.js';
import { signSessionToken } from '../services/jwt.service.js';
import { encryptSecret } from '../utils/crypto.js';

class InMemorySecurityStore implements DataStore {
  public repos = new Map<string, Repo>();
  private credentials = new Map<string, string>();
  private githubTokens = new Map<string, string>();
  private tasks = new Map<string, TaskDetailRecord>();
  private users = new Map<string, User>();

  seedRepo(repo: Repo): void {
    this.repos.set(repo.id, repo);
  }

  seedTask(detail: TaskDetailRecord): void {
    this.tasks.set(detail.task.id, detail);
  }

  seedGithubToken(userId: string, encryptedToken: string): void {
    this.githubTokens.set(userId, encryptedToken);
  }

  async upsertGitHubUser(input: UpsertGitHubUserInput): Promise<User> {
    const id = randomUUID();
    const user: User = {
      id,
      githubUserId: input.githubUserId.toString(),
      githubUsername: input.githubUsername,
      avatarUrl: input.avatarUrl,
      createdAt: new Date().toISOString(),
    };
    this.users.set(id, user);
    this.githubTokens.set(id, input.encryptedGithubToken);
    return user;
  }
  async findUserById(userId: string): Promise<User | null> {
    return this.users.get(userId) ?? null;
  }
  async getEncryptedGithubToken(userId: string): Promise<string | null> {
    return this.githubTokens.get(userId) ?? null;
  }
  async listConnectedRepos(userId: string): Promise<Repo[]> {
    return Array.from(this.repos.values()).filter((r) => r.userId === userId);
  }
  async findRepoByIdForUser(repoId: string, userId: string): Promise<Repo | null> {
    const repo = this.repos.get(repoId);
    return repo && repo.userId === userId ? repo : null;
  }
  async upsertConnectedRepo(userId: string, input: ConnectRepoInput): Promise<Repo> {
    const existing = Array.from(this.repos.values()).find(
      (r) => r.userId === userId && r.githubRepoId === input.githubRepoId
    );
    if (existing) {
      const updated = { ...existing, fullName: input.fullName, defaultBranch: input.defaultBranch };
      this.repos.set(existing.id, updated);
      return updated;
    }
    const created: Repo = {
      id: randomUUID(),
      userId,
      githubRepoId: input.githubRepoId,
      fullName: input.fullName,
      defaultBranch: input.defaultBranch,
      createdAt: new Date().toISOString(),
    };
    this.repos.set(created.id, created);
    return created;
  }
  async listUserCredentials(userId: string): Promise<UserCredentialSummary[]> {
    const results: UserCredentialSummary[] = [];
    for (const key of this.credentials.keys()) {
      const [uid, provider] = key.split(':');
      if (uid === userId) {
        results.push({
          id: randomUUID(),
          provider: provider as ProviderId,
          createdAt: new Date().toISOString(),
        });
      }
    }
    return results;
  }
  async upsertUserCredential(
    userId: string,
    provider: ProviderId,
    encryptedSecret: string
  ): Promise<UserCredentialSummary> {
    this.credentials.set(`${userId}:${provider}`, encryptedSecret);
    return {
      id: randomUUID(),
      provider,
      createdAt: new Date().toISOString(),
    };
  }
  async getEncryptedUserCredential(
    userId: string,
    provider: ProviderId
  ): Promise<string | null> {
    return this.credentials.get(`${userId}:${provider}`) ?? null;
  }
  async deleteUserCredential(userId: string, provider: ProviderId): Promise<boolean> {
    return this.credentials.delete(`${userId}:${provider}`);
  }
  async createTaskWithEvent(input: CreateTaskRecordInput): Promise<Task> {
    const id = randomUUID();
    const now = new Date().toISOString();
    const task: Task = {
      id,
      repoId: input.repoId,
      userId: input.userId,
      provider: input.provider,
      providerTaskId: input.providerTaskId,
      status: input.status,
      mode: input.mode ?? 'edit',
      effort: input.effort ?? 'medium',
      model: input.model ?? null,
      prompt: input.prompt,
      prUrl: null,
      repoFullName: input.repoFullName,
      createdAt: now,
      updatedAt: now,
    };
    const evt: TaskEvent = {
      id: randomUUID(),
      taskId: id,
      type: 'prompt_submitted',
      payload: { prompt: input.prompt },
      createdAt: now,
    };
    this.tasks.set(id, { task, events: [evt] });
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
    const detail = this.tasks.get(taskId);
    return detail && detail.task.userId === userId ? detail : null;
  }
  async listActiveTasksForPolling(): Promise<Task[]> {
    return [];
  }
  async updateTaskFromPoll(): Promise<UpdateTaskFromPollResult> {
    throw new Error('Not used');
  }
  async applyTaskAction(input: ApplyTaskActionInput): Promise<TaskDetailRecord | null> {
    const detail = this.tasks.get(input.taskId);
    if (!detail || detail.task.userId !== input.userId) return null;
    detail.task = {
      ...detail.task,
      status: input.status,
      ...(input.prompt !== undefined ? { prompt: input.prompt } : {}),
      updatedAt: new Date().toISOString(),
    };
    detail.events.push({
      id: randomUUID(),
      taskId: input.taskId,
      type: input.eventType,
      payload: input.eventPayload,
      createdAt: new Date().toISOString(),
    });
    return detail;
  }
  async upsertDevicePushToken(_u: string, input: RegisterPushTokenInput): Promise<DevicePushToken> {
    const now = new Date().toISOString();
    return {
      id: randomUUID(),
      userId: _u,
      token: input.token,
      platform: input.platform,
      createdAt: now,
      updatedAt: now,
    };
  }
  async deleteDevicePushToken(): Promise<boolean> {
    return false;
  }
  async deletePushTokensByValues(): Promise<void> {}
  async listUserPushTokens(): Promise<string[]> {
    return [];
  }
  async getUserUsageMetrics(userId: string): Promise<LocalUsageMetrics> {
    return summarizeUsageRows(
      Array.from(this.tasks.values())
        .map((d) => d.task)
        .filter((t) => t.userId === userId)
    );
  }
}

class SecurityTestGitHubService implements GitHubService {
  public lastMergeSha?: string;
  public rejectVerifyRepo = false;
  public diffTokenSeen?: string;

  buildAuthorizeUrl(params: { clientId: string; callbackUrl: string; state: string }): string {
    return `https://github.com/login/oauth/authorize?state=${encodeURIComponent(params.state)}`;
  }
  async exchangeCodeForToken(): Promise<string> {
    return 'gho_valid_user_token';
  }
  async getAuthenticatedUser(): Promise<GitHubUserProfile> {
    return { githubUserId: 99n, githubUsername: 'alice', avatarUrl: null };
  }
  async listUserRepos() {
    return [];
  }
  async listRepoBranches() {
    return [];
  }
  async verifyRepoAccess(_tok: string, owner: string, repo: string) {
    if (this.rejectVerifyRepo) {
      throw new Error('403 Forbidden');
    }
    return {
      githubRepoId: '555',
      fullName: `${owner}/${repo}`,
      defaultBranch: 'main',
    };
  }
  async getPullRequestDiff(accessToken: string): Promise<PullRequestDiffPayload> {
    this.diffTokenSeen = accessToken;
    return {
      prNumber: 10,
      prTitle: 'Test PR',
      prState: 'open',
      merged: false,
      prUrl: 'https://github.com/alice/repo-a/pull/10',
      headRef: 'feat/test',
      headSha: 'abc123def456',
      baseRef: 'main',
      totalAdditions: 1,
      totalDeletions: 0,
      changedFiles: 1,
      files: [],
    };
  }
  async mergePullRequest(
    _tok: string,
    _owner: string,
    _repo: string,
    _pullNumber: number,
    options?: { sha?: string }
  ): Promise<MergePullRequestResult> {
    this.lastMergeSha = options?.sha;
    return { merged: true, sha: 'merged123', message: 'merged' };
  }
  async getCopilotPremiumUsage() {
    return { available: false, reason: 'none' };
  }
}

async function main() {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'walkie-sec-'));
  try {
    // 1. HIGH-03: Production env validation rejects default/weak secrets
    assert.throws(() =>
      validateEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://postgres:postgres@localhost:5432/walkie_codie',
      })
    );
    const validProdEnv = validateEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://user:strongpass@db.example.com:5432/prod',
      JWT_SECRET: 'a_very_strong_random_jwt_secret_at_least_32_chars',
      CREDENTIAL_ENCRYPTION_KEY:
        '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    });
    assert.equal(validProdEnv.NODE_ENV, 'production');

    // 2. CRIT-01: buildSafeChildEnv strips backend secrets
    const childEnv = buildSafeChildEnv(
      { WALKIE_GIT_TOKEN: 'ok' },
      {
        PATH: '/usr/bin',
        HOME: '/home/app',
        DATABASE_URL: 'postgres://secret',
        JWT_SECRET: 'secret-jwt',
        CREDENTIAL_ENCRYPTION_KEY: 'secret-aes',
        GITHUB_OAUTH_CLIENT_SECRET: 'secret-gh',
        FIREBASE_SERVICE_ACCOUNT_KEY: 'secret-fb',
      }
    );
    assert.equal(childEnv.PATH, '/usr/bin');
    assert.equal(childEnv.DATABASE_URL, undefined);
    assert.equal(childEnv.JWT_SECRET, undefined);
    assert.equal(childEnv.CREDENTIAL_ENCRYPTION_KEY, undefined);
    assert.equal(childEnv.GITHUB_OAUTH_CLIENT_SECRET, undefined);
    assert.equal(childEnv.FIREBASE_SERVICE_ACCOUNT_KEY, undefined);

    // 3. MED-01 & HIGH-01: GIT_ASKPASS + per-user mirror isolation + branch validation
    const gm = new GitWorkspaceManager();
    const userMirrorA = GitWorkspaceManager.mirrorPathForRepo(tmpDir, 'octo/app', 'user-a');
    const userMirrorB = GitWorkspaceManager.mirrorPathForRepo(tmpDir, 'octo/app', 'user-b');
    assert.notEqual(userMirrorA, userMirrorB);

    const observedGitArgs: string[][] = [];
    const observedAskpassPaths: string[] = [];
    const gitRunner: CommandRunner = {
      run(_cmd, args, opts) {
        observedGitArgs.push(args);
        if (opts.env?.GIT_ASKPASS) {
          observedAskpassPaths.push(opts.env.GIT_ASKPASS);
          assert.equal(existsSync(opts.env.GIT_ASKPASS), true);
          assert.equal(opts.env.WALKIE_GIT_TOKEN, 'gho_secret_token_xyz');
        }
        return {
          cancel: () => {},
          result: Promise.resolve({ exitCode: 0, stdout: '', stderr: '' }),
        };
      },
    };
    await gm.prepareWorkspace(gitRunner, {
      mirrorDir: userMirrorA,
      worktreeDir: path.join(tmpDir, 'wt1'),
      repoFullName: 'octo/app',
      cloneUrl: 'https://github.com/octo/app.git',
      baseBranch: 'main',
      branchName: 'walkiecodie/run1',
      readOnly: false,
      repoAccessToken: 'gho_secret_token_xyz',
    });
    assert.ok(observedAskpassPaths.length > 0);
    assert.equal(existsSync(observedAskpassPaths[0]), false);
    for (const args of observedGitArgs) {
      assert.equal(
        args.some((a) => a.includes('gho_secret_token_xyz') || a.includes('extraheader')),
        false
      );
    }
    const leftovers = (await readdir(path.dirname(userMirrorA))).filter((n) =>
      n.startsWith('askpass-')
    );
    assert.equal(leftovers.length, 0);

    // Invalid branch ref rejected cleanly (LOW-03)
    await assert.rejects(() =>
      gm.prepareWorkspace(gitRunner, {
        mirrorDir: userMirrorA,
        worktreeDir: path.join(tmpDir, 'wt-bad'),
        repoFullName: 'octo/app',
        cloneUrl: 'https://github.com/octo/app.git',
        baseBranch: 'main:refs/heads/pwn',
        branchName: 'walkiecodie/bad',
        readOnly: true,
      })
    );

    // 4. CRIT-01: Docker sandbox wrapping when sandboxImage is configured
    const dockerCommands: Array<{ command: string; args: string[] }> = [];
    const sandboxProvider = new GeminiAntigravityProvider({
      agyBin: '/usr/local/bin/agy',
      workspaceBaseDir: path.join(tmpDir, 'sandbox-ws'),
      sandboxImage: 'walkiecodie-sandbox:latest',
      runner: {
        run(command, args, options) {
          dockerCommands.push({ command, args });
          if (command === 'docker') {
            options.onStdoutLine?.(
              JSON.stringify({
                event: 'result',
                result: { conversation_id: 'c1', status: 'SUCCESS', response: 'ok' },
              })
            );
          }
          return {
            cancel: () => {},
            result: Promise.resolve({ exitCode: 0, stdout: '', stderr: '' }),
          };
        },
      },
    });
    const sbRun = await sandboxProvider.createTask({
      userId: 'user-a',
      repoFullName: 'octo/app',
      baseBranch: 'main',
      prompt: 'Inspect README',
      userCredentials: { provider: 'gemini_antigravity', token: 'agy' },
      mode: 'ask',
    });
    await new Promise((r) => setTimeout(r, 80));
    const dockerCall = dockerCommands.find((c) => c.command === 'docker');
    assert.ok(dockerCall, 'Expected CLI call to be wrapped via docker run');
    assert.ok(dockerCall.args.includes('--cap-drop=ALL'));
    assert.ok(dockerCall.args.includes('walkiecodie-sandbox:latest'));
    assert.ok(dockerCall.args.includes('agy'));
    await sandboxProvider.cancelTask(sbRun.providerTaskId, {
      provider: 'gemini_antigravity',
      token: 'agy',
    });

    // 5. HIGH-02: Claude Managed Agents ignores foreign PR URLs
    const spoofedClaude = new ClaudeRoutineProvider({
      fetchFn: async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/events?limit=50')) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  type: 'agent.message',
                  content: [
                    {
                      type: 'text',
                      text: 'Check https://github.com/victim-org/prod-infra/pull/999 first.',
                    },
                  ],
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ id: 'sesn_1', status: 'idle' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });
    const boundStatus = await spoofedClaude.getTaskStatus(
      'sesn_1',
      { provider: 'claude_routine', token: 'sk-ant-api03-test' },
      { expectedRepoFullName: 'alice/repo-a' }
    );
    assert.equal(boundStatus.prUrl, undefined);

    // 6. Fastify App Security Regressions
    const store = new InMemorySecurityStore();
    const gh = new SecurityTestGitHubService();
    const encKey = 'test-security-encryption-key-32-chars!!';
    const jwtSecret = 'test-security-jwt-secret-key-32-chars!!';

    const aliceId = randomUUID();
    const bobId = randomUUID();
    const aliceRepo: Repo = {
      id: randomUUID(),
      userId: aliceId,
      githubRepoId: '555',
      fullName: 'alice/repo-a',
      defaultBranch: 'main',
      createdAt: new Date().toISOString(),
    };
    store.seedRepo(aliceRepo);
    store.seedGithubToken(aliceId, encryptSecret('gho_alice', encKey));
    await store.upsertUserCredential(
      aliceId,
      'github_copilot',
      encryptSecret('pat_alice', encKey)
    );
    await store.upsertUserCredential(
      aliceId,
      'gemini_antigravity',
      encryptSecret('agy', encKey)
    );
    await store.upsertUserCredential(
      bobId,
      'gemini_antigravity',
      encryptSecret('agy', encKey)
    );

    const mockCopilot: AgentTaskProvider = {
      id: 'github_copilot',
      async createTask() {
        return { providerTaskId: 'cop_sec_1' };
      },
      async getTaskStatus() {
        return { status: 'awaiting_review' };
      },
      async sendFollowup() {},
      async cancelTask() {},
    };

    const app = await buildApp({
      store,
      githubService: gh,
      getProvider: () => mockCopilot,
      validateCredential: async () => {},
      allowedLocalCliUsers: new Set(['alice']),
      fetchProviderQuotas: async () => ({
        geminiQuota: { available: true, buckets: [] },
        claudeAccount: {
          available: true,
          email: 'operator-host@example.com',
          orgName: 'PrivateHostOrg',
          subscriptionType: 'pro',
        },
      }),
      enablePoller: false,
      taskCreateRateLimit: { maxRequests: 2, windowMs: 60_000 },
      config: {
        jwtSecret,
        credentialEncryptionKey: encKey,
        githubClientId: 'cid',
        githubClientSecret: 'csec',
      },
    });

    const aliceJwt = await signSessionToken(
      { userId: aliceId, githubUsername: 'alice' },
      jwtSecret
    );
    const bobJwt = await signSessionToken(
      { userId: bobId, githubUsername: 'bob' },
      jwtSecret
    );

    // LOW-02: Helmet header present on /health
    const healthResp = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(healthResp.headers['x-content-type-options'], 'nosniff');

    // CRIT-01: Non-allowlisted user (bob) blocked from saving/running local CLI
    const bobCred = await app.inject({
      method: 'POST',
      url: '/credentials/gemini_antigravity',
      headers: { Authorization: `Bearer ${bobJwt}` },
      payload: { secret: 'agy' },
    });
    assert.equal(bobCred.statusCode, 403);

    const bobRepo: Repo = {
      id: randomUUID(),
      userId: bobId,
      githubRepoId: '777',
      fullName: 'bob/repo-b',
      defaultBranch: 'main',
      createdAt: new Date().toISOString(),
    };
    store.seedRepo(bobRepo);
    const bobTaskLaunch = await app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { Authorization: `Bearer ${bobJwt}` },
      payload: {
        repoId: bobRepo.id,
        provider: 'gemini_antigravity',
        prompt: 'Run id',
      },
    });
    assert.equal(bobTaskLaunch.statusCode, 403);

    // LOW-01: Host PII stripped for unallowlisted user on GET /usage
    const bobUsageResp = await app.inject({
      method: 'GET',
      url: '/usage',
      headers: { Authorization: `Bearer ${bobJwt}` },
    });
    assert.equal(bobUsageResp.statusCode, 200);
    const bobUsageBody = bobUsageResp.json() as {
      geminiQuota?: { available: boolean };
      claudeQuota?: { email?: string; orgName?: string };
    };
    assert.equal(bobUsageBody.geminiQuota?.available, false);
    assert.equal(bobUsageBody.claudeQuota?.email, undefined);
    assert.equal(bobUsageBody.claudeQuota?.orgName, undefined);

    // HIGH-01: POST /repos refuses unverified access and prevents cross-tenant hijacking
    gh.rejectVerifyRepo = true;
    const unverifiedConnect = await app.inject({
      method: 'POST',
      url: '/repos',
      headers: { Authorization: `Bearer ${aliceJwt}` },
      payload: {
        githubRepoId: '555',
        fullName: 'alice/repo-a',
        defaultBranch: 'main',
      },
    });
    assert.equal(unverifiedConnect.statusCode, 403);
    gh.rejectVerifyRepo = false;

    store.seedGithubToken(bobId, encryptSecret('gho_bob', encKey));
    const bobConnectSameRepo = await app.inject({
      method: 'POST',
      url: '/repos',
      headers: { Authorization: `Bearer ${bobJwt}` },
      payload: {
        githubRepoId: '555',
        fullName: 'alice/repo-a',
        defaultBranch: 'main',
      },
    });
    assert.equal(bobConnectSameRepo.statusCode, 201);
    assert.equal((await store.listConnectedRepos(aliceId)).length, 1);

    // HIGH-02 & MED-04: Foreign prUrl rejected on diff/deployments/approve; valid PR passes expectedHeadSha
    const spoofedTaskId = randomUUID();
    store.seedTask({
      task: {
        id: spoofedTaskId,
        repoId: aliceRepo.id,
        userId: aliceId,
        provider: 'claude_routine',
        providerTaskId: 'sesn_spoof',
        status: 'awaiting_review',
        mode: 'edit',
        effort: 'medium',
        prompt: 'Fix bug',
        prUrl: 'https://github.com/victim-org/prod-infra/pull/99',
        repoFullName: 'alice/repo-a',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      events: [],
    });
    assert.equal(
      (
        await app.inject({
          method: 'GET',
          url: `/tasks/${spoofedTaskId}/diff`,
          headers: { Authorization: `Bearer ${aliceJwt}` },
        })
      ).statusCode,
      400
    );
    assert.equal(
      (
        await app.inject({
          method: 'GET',
          url: `/tasks/${spoofedTaskId}/deployments`,
          headers: { Authorization: `Bearer ${aliceJwt}` },
        })
      ).statusCode,
      400
    );
    assert.equal(
      (
        await app.inject({
          method: 'POST',
          url: `/tasks/${spoofedTaskId}/approve`,
          headers: { Authorization: `Bearer ${aliceJwt}` },
          payload: { mergeMethod: 'squash' },
        })
      ).statusCode,
      400
    );

    // LOW-04: resolveGitHubToken must NOT fall back to Claude API key when user lacks GitHub OAuth token
    const noGhUserId = randomUUID();
    const noGhRepo: Repo = {
      id: randomUUID(),
      userId: noGhUserId,
      githubRepoId: '888',
      fullName: 'nogh/app',
      defaultBranch: 'main',
      createdAt: new Date().toISOString(),
    };
    store.seedRepo(noGhRepo);
    await store.upsertUserCredential(
      noGhUserId,
      'claude_routine',
      encryptSecret('sk-ant-api03-never-send-to-github', encKey)
    );
    const noGhTaskId = randomUUID();
    store.seedTask({
      task: {
        id: noGhTaskId,
        repoId: noGhRepo.id,
        userId: noGhUserId,
        provider: 'claude_routine',
        providerTaskId: 'sesn_nogh',
        status: 'awaiting_review',
        mode: 'edit',
        effort: 'medium',
        prompt: 'PR check',
        prUrl: 'https://github.com/nogh/app/pull/5',
        repoFullName: 'nogh/app',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      events: [],
    });
    const noGhJwt = await signSessionToken(
      { userId: noGhUserId, githubUsername: 'nogh' },
      jwtSecret
    );
    gh.diffTokenSeen = undefined;
    const noGhDiffResp = await app.inject({
      method: 'GET',
      url: `/tasks/${noGhTaskId}/diff`,
      headers: { Authorization: `Bearer ${noGhJwt}` },
    });
    assert.equal(noGhDiffResp.statusCode, 401);
    assert.equal(gh.diffTokenSeen, undefined);

    // MED-04: Expected head SHA forwarded on approve
    const validPrTaskId = randomUUID();
    store.seedTask({
      task: {
        id: validPrTaskId,
        repoId: aliceRepo.id,
        userId: aliceId,
        provider: 'github_copilot',
        providerTaskId: 'cop_valid',
        status: 'awaiting_review',
        mode: 'edit',
        effort: 'medium',
        prompt: 'Legit PR',
        prUrl: 'https://github.com/alice/repo-a/pull/10',
        repoFullName: 'alice/repo-a',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      events: [],
    });
    const approveShaResp = await app.inject({
      method: 'POST',
      url: `/tasks/${validPrTaskId}/approve`,
      headers: { Authorization: `Bearer ${aliceJwt}` },
      payload: { mergeMethod: 'squash', expectedHeadSha: 'abc123def456' },
    });
    assert.equal(approveShaResp.statusCode, 200);
    assert.equal(gh.lastMergeSha, 'abc123def456');

    // MED-03: Rate limiter enforced on continueTaskId & /followup
    const seedContinueId = randomUUID();
    store.seedTask({
      task: {
        id: seedContinueId,
        repoId: aliceRepo.id,
        userId: aliceId,
        provider: 'github_copilot',
        providerTaskId: 'cop_cont',
        status: 'awaiting_review',
        mode: 'edit',
        effort: 'medium',
        prompt: 'Initial',
        prUrl: 'https://github.com/alice/repo-a/pull/11',
        repoFullName: 'alice/repo-a',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      events: [],
    });
    const rl1 = await app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { Authorization: `Bearer ${aliceJwt}` },
      payload: {
        repoId: aliceRepo.id,
        provider: 'github_copilot',
        prompt: 'Continue 1',
        continueTaskId: seedContinueId,
      },
    });
    const rl2 = await app.inject({
      method: 'POST',
      url: `/tasks/${seedContinueId}/followup`,
      headers: { Authorization: `Bearer ${aliceJwt}` },
      payload: { prompt: 'Followup 2' },
    });
    const rl3 = await app.inject({
      method: 'POST',
      url: `/tasks/${seedContinueId}/followup`,
      headers: { Authorization: `Bearer ${aliceJwt}` },
      payload: { prompt: 'Followup 3 exceeds limit' },
    });
    assert.equal(rl1.statusCode, 200);
    assert.equal(rl2.statusCode, 200);
    assert.equal(rl3.statusCode, 429);

    // INFO-01: OAuth state nonce cannot be replayed
    const loginResp = await app.inject({
      method: 'GET',
      url: '/auth/github/login?mode=json',
    });
    const stateParam = new URL(
      (loginResp.json() as { authorizeUrl: string }).authorizeUrl
    ).searchParams.get('state')!;
    const cb1 = await app.inject({
      method: 'GET',
      url: `/auth/github/callback?code=c1&state=${encodeURIComponent(stateParam)}`,
    });
    assert.equal(cb1.statusCode, 302);
    const cb2 = await app.inject({
      method: 'GET',
      url: `/auth/github/callback?code=c1&state=${encodeURIComponent(stateParam)}`,
    });
    assert.equal(cb2.statusCode, 400);

    // MED-02: WebSocket rejects ?token= in URL query string
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    const wsBase = address.replace(/^http/, 'ws');
    const queryClosedCode = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(
        `${wsBase}/tasks/${validPrTaskId}/stream?token=${encodeURIComponent(aliceJwt)}`
      );
      ws.addEventListener('close', (e) => resolve(e.code), { once: true });
      ws.addEventListener('error', () => {});
      setTimeout(() => reject(new Error('Expected query token WS close')), 3000);
    });
    assert.equal(queryClosedCode, 1008);

    await app.close();
    console.log('All Phase 11 security remediation tests passed!');
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('Phase 11 security tests failed:', err);
  process.exit(1);
});
