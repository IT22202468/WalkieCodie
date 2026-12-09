import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  ClaudeRoutineProvider,
  GeminiAntigravityProvider,
  GitWorkspaceManager,
  buildCompactRepoMap,
  getClaudeQuotaAccountStatus,
  getGeminiAgyQuotaStatus,
  type AgentTaskProvider,
  type CliRunStore,
  type CommandRunner,
} from '@walkie-codie/providers';
import type {
  CliRunRecord,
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
import {
  OctokitGitHubService,
  type GitHubService,
  type GitHubUserProfile,
  type MergePullRequestResult,
  type PullRequestDiffPayload,
} from '../services/github-oauth.service.js';
import { signSessionToken } from '../services/jwt.service.js';
import { encryptSecret } from '../utils/crypto.js';

class InMemoryPhase10Store implements DataStore, CliRunStore {
  private repos = new Map<string, Repo>();
  private credentials = new Map<string, string>();
  private githubTokens = new Map<string, string>();
  private tasks = new Map<string, TaskDetailRecord>();
  private cliRuns = new Map<string, CliRunRecord>();

  seedRepo(repo: Repo): void {
    this.repos.set(repo.id, repo);
  }

  seedGithubToken(userId: string, encryptedToken: string): void {
    this.githubTokens.set(userId, encryptedToken);
  }

  async upsertGitHubUser(_i: UpsertGitHubUserInput): Promise<User> {
    throw new Error('Not used');
  }
  async findUserById(): Promise<User | null> {
    return null;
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
  async upsertConnectedRepo(_u: string, _i: ConnectRepoInput): Promise<Repo> {
    throw new Error('Not used');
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
    const event: TaskEvent = {
      id: randomUUID(),
      taskId: id,
      type: 'prompt_submitted',
      payload: {
        prompt: input.prompt,
        mode: task.mode,
        effort: task.effort,
        model: task.model,
      },
      createdAt: now,
    };
    this.tasks.set(id, { task, events: [event] });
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
    return detail && detail.task.userId === userId
      ? { task: { ...detail.task }, events: [...detail.events] }
      : null;
  }
  async listActiveTasksForPolling(): Promise<Task[]> {
    return Array.from(this.tasks.values())
      .map((d) => d.task)
      .filter((t) => t.status === 'queued' || t.status === 'in_progress');
  }
  async updateTaskFromPoll(
    input: UpdateTaskFromPollInput
  ): Promise<UpdateTaskFromPollResult> {
    const detail = this.tasks.get(input.taskId);
    assert.ok(detail, `Missing task ${input.taskId}`);
    detail.task = {
      ...detail.task,
      status: input.status,
      ...(input.prUrl !== undefined ? { prUrl: input.prUrl } : {}),
      ...(input.tokenUsage ? { tokenUsage: input.tokenUsage } : {}),
      updatedAt: new Date().toISOString(),
    };
    const newEvents: TaskEvent[] = (input.events ?? []).map((evt) => ({
      id: randomUUID(),
      taskId: input.taskId,
      type: evt.type,
      payload: evt.payload,
      createdAt: new Date().toISOString(),
    }));
    detail.events.push(...newEvents);
    return { task: { ...detail.task }, newEvents };
  }
  async applyTaskAction(
    input: ApplyTaskActionInput
  ): Promise<TaskDetailRecord | null> {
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
    return { task: { ...detail.task }, events: [...detail.events] };
  }
  async upsertDevicePushToken(
    userId: string,
    input: RegisterPushTokenInput
  ): Promise<DevicePushToken> {
    const now = new Date().toISOString();
    return {
      id: randomUUID(),
      userId,
      token: input.token,
      platform: input.platform,
      createdAt: now,
      updatedAt: now,
    };
  }
  async deleteDevicePushToken(): Promise<boolean> {
    return true;
  }
  async deletePushTokensByValues(): Promise<void> {}
  async listUserPushTokens(): Promise<string[]> {
    return [];
  }
  async getUserUsageMetrics(userId: string): Promise<LocalUsageMetrics> {
    const userTasks = Array.from(this.tasks.values())
      .map((d) => d.task)
      .filter((t) => t.userId === userId);
    return summarizeUsageRows(userTasks);
  }
  async saveRun(record: CliRunRecord): Promise<void> {
    this.cliRuns.set(record.id, structuredClone(record));
  }
  async getRun(runId: string): Promise<CliRunRecord | null> {
    const rec = this.cliRuns.get(runId);
    return rec ? structuredClone(rec) : null;
  }
  async markInterruptedRunsFailed(
    provider: ProviderId,
    message: string
  ): Promise<number> {
    let updated = 0;
    for (const [id, run] of this.cliRuns.entries()) {
      if (
        run.provider === provider &&
        (run.status === 'queued' || run.status === 'in_progress')
      ) {
        this.cliRuns.set(id, {
          ...run,
          status: 'failed',
          activityLog: [
            ...run.activityLog,
            {
              id: `${id}:interrupted`,
              type: 'error',
              message,
              timestamp: new Date().toISOString(),
            },
          ],
          updatedAt: new Date().toISOString(),
        });
        updated += 1;
      }
    }
    return updated;
  }
}

class StubGitHubService implements GitHubService {
  buildAuthorizeUrl(): string {
    return '';
  }
  async exchangeCodeForToken(): Promise<string> {
    return 'tok';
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
  async getDeploymentView(params: {
    accessToken: string;
    owner: string;
    repo: string;
    ref?: string;
    pullNumber?: number;
  }) {
    return {
      repoFullName: `${params.owner}/${params.repo}`,
      ref: params.ref ?? (params.pullNumber ? `pr-${params.pullNumber}` : 'main'),
      prNumber: params.pullNumber ?? null,
      deployments: [
        {
          id: 'dep-1',
          environment: params.pullNumber ? 'Preview' : 'Production',
          ref: params.pullNumber ? `pr-${params.pullNumber}` : params.ref ?? 'main',
          sha: 'abc1234',
          state: 'success' as const,
          description: 'Deployment ready',
          previewUrl: params.pullNumber
            ? `https://preview-${params.pullNumber}.example.app`
            : 'https://prod.example.app',
          logUrl: 'https://vercel.com/example/logs',
          creator: 'vercel',
          createdAt: '2026-12-08T10:00:00.000Z',
          updatedAt: '2026-12-08T10:01:00.000Z',
        },
      ],
      checks: [
        {
          id: 'chk-1',
          name: 'ci / build-and-test',
          status: 'completed',
          conclusion: 'success',
          htmlUrl: 'https://github.com/octocat/walkie-codie/runs/1',
          startedAt: '2026-12-08T09:58:00.000Z',
          completedAt: '2026-12-08T10:00:00.000Z',
        },
      ],
    };
  }
}

async function waitFor(fn: () => Promise<boolean>, timeoutMs = 4000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('Timed out waiting for async condition');
}

async function main() {
  const tmpRoot = await mkdtemp(path.join(os.tmpdir(), 'walkie-p10-'));
  try {
    // 1. GitWorkspaceManager bare mirror + worktree reuse + cleanup
    const mirrorCommands: Array<{ command: string; args: string[] }> = [];
    const manager = new GitWorkspaceManager();
    const mirrorDir = GitWorkspaceManager.mirrorPathForRepo(
      tmpRoot,
      'octocat/walkie-codie'
    );
    const wtRunner: CommandRunner = {
      run(command, args) {
        mirrorCommands.push({ command, args });
        return {
          cancel: () => {},
          result: (async () => {
            // Simulate bare clone creating mirrorDir/HEAD
            if (command === 'git' && args.includes('--bare')) {
              await mkdir(mirrorDir, { recursive: true });
              await writeFile(path.join(mirrorDir, 'HEAD'), 'ref: refs/heads/main\n');
            }
            return { exitCode: 0, stdout: '', stderr: '' };
          })(),
        };
      },
    };

    const wt1 = path.join(tmpRoot, 'run1', 'repo');
    const prep1 = await manager.prepareWorkspace(wtRunner, {
      mirrorDir,
      worktreeDir: wt1,
      repoFullName: 'octocat/walkie-codie',
      cloneUrl: 'https://github.com/octocat/walkie-codie.git',
      baseBranch: 'main',
      branchName: 'walkiecodie/run1',
      readOnly: false,
    });
    assert.equal(prep1.reusedMirror, false);
    assert.ok(mirrorCommands.some((c) => c.args.includes('--bare')));
    assert.ok(
      mirrorCommands.some(
        (c) => c.args.includes('worktree') && c.args.includes('-B') && c.args.includes('walkiecodie/run1')
      )
    );

    mirrorCommands.length = 0;
    const wt2 = path.join(tmpRoot, 'run2', 'repo');
    const prep2 = await manager.prepareWorkspace(wtRunner, {
      mirrorDir,
      worktreeDir: wt2,
      repoFullName: 'octocat/walkie-codie',
      cloneUrl: 'https://github.com/octocat/walkie-codie.git',
      baseBranch: 'main',
      branchName: 'walkiecodie/run2',
      readOnly: true,
    });
    assert.equal(prep2.reusedMirror, true);
    assert.equal(
      mirrorCommands.some((c) => c.args.includes('--bare')),
      false
    );
    assert.ok(
      mirrorCommands.some(
        (c) => c.args.includes('worktree') && c.args.includes('--detach')
      )
    );
    await manager.cleanupWorktree(wtRunner, mirrorDir, wt2);
    assert.ok(
      mirrorCommands.some(
        (c) => c.args.includes('worktree') && c.args.includes('remove')
      )
    );

    // 2. buildCompactRepoMap caching & AGENTS.md preference
    const repoWithoutAgents = path.join(tmpRoot, 'repo-no-agents');
    await mkdir(path.join(repoWithoutAgents, 'apps', 'backend'), { recursive: true });
    await writeFile(
      path.join(repoWithoutAgents, 'package.json'),
      JSON.stringify({ name: 'sample', scripts: { test: 'vitest' } })
    );
    const map1 = await buildCompactRepoMap(repoWithoutAgents, 'repo:sha1');
    assert.ok(map1?.includes('<repo_map>'));
    assert.ok(map1?.includes('Scripts: test="vitest"'));

    await writeFile(path.join(repoWithoutAgents, 'EXTRA_FILE.md'), '# should stay cached');
    const cachedMap = await buildCompactRepoMap(repoWithoutAgents, 'repo:sha1');
    assert.equal(cachedMap, map1);
    assert.equal(cachedMap?.includes('EXTRA_FILE.md'), false);

    const repoWithAgents = path.join(tmpRoot, 'repo-with-agents');
    await mkdir(repoWithAgents, { recursive: true });
    await writeFile(path.join(repoWithAgents, 'AGENTS.md'), '# Custom Agents Map\nRun `pnpm test`.');
    const agentsMap = await buildCompactRepoMap(repoWithAgents, 'repo:sha2');
    assert.ok(agentsMap?.includes('Custom Agents Map'));

    // 3. Gemini Ask Repo + effort/model tiering + CliRunStore persistence/hydration
    const cliStore = new InMemoryPhase10Store();
    const askCommands: Array<{ command: string; args: string[] }> = [];
    let prFetchCount = 0;
    const askRunner: CommandRunner = {
      run(command, args, options) {
        askCommands.push({ command, args });
        if (command.endsWith('agy')) {
          options.onStdoutLine?.(
            JSON.stringify({
              event: 'result',
              result: {
                conversation_id: 'conv_ask_1',
                status: 'SUCCESS',
                response: 'Routes live in apps/backend/src/routes.',
                usage: {
                  input_tokens: 1200,
                  output_tokens: 180,
                  thinking_tokens: 45,
                  cache_read_tokens: 300,
                  total_tokens: 1725,
                },
              },
            })
          );
        }
        return {
          cancel: () => {},
          result: Promise.resolve({
            exitCode: 0,
            stdout: command === 'git' && args[0] === 'rev-parse' ? 'deadbeef\n' : '',
            stderr: '',
          }),
        };
      },
    };
    const agyProvider = new GeminiAntigravityProvider({
      agyBin: '/usr/local/bin/agy',
      workspaceBaseDir: path.join(tmpRoot, 'agy-ws'),
      runner: askRunner,
      cliRunStore: cliStore,
      fetchFn: async () => {
        prFetchCount += 1;
        return new Response('{}', { status: 500 });
      },
    });
    const askRun = await agyProvider.createTask({
      repoFullName: 'octocat/walkie-codie',
      baseBranch: 'main',
      prompt: 'Where are backend routes registered?',
      userCredentials: { provider: 'gemini_antigravity', token: 'agy' },
      mode: 'ask',
      effort: 'low',
    });
    await waitFor(
      async () =>
        (await agyProvider.getTaskStatus(askRun.providerTaskId, {
          provider: 'gemini_antigravity',
          token: 'agy',
        })).status === 'completed'
    );
    const askStatus = await agyProvider.getTaskStatus(askRun.providerTaskId, {
      provider: 'gemini_antigravity',
      token: 'agy',
    });
    assert.equal(askStatus.prUrl, undefined);
    assert.equal(prFetchCount, 0);
    assert.ok(askStatus.activityLog?.some((e) => e.type === 'answer'));
    assert.equal(askStatus.tokenUsage?.inputTokens, 1200);
    assert.equal(askStatus.tokenUsage?.outputTokens, 180);
    assert.equal(askStatus.tokenUsage?.thinkingTokens, 45);
    assert.equal(askStatus.tokenUsage?.cacheReadTokens, 300);
    assert.equal(askStatus.tokenUsage?.totalTokens, 1725);
    const agyAskCall = askCommands.find((c) => c.command === '/usr/local/bin/agy');
    assert.ok(agyAskCall?.args.includes('--mode'));
    assert.equal(agyAskCall?.args[agyAskCall.args.indexOf('--mode') + 1], 'plan');
    assert.equal(agyAskCall?.args[agyAskCall.args.indexOf('--effort') + 1], 'low');
    assert.equal(
      agyAskCall?.args[agyAskCall.args.indexOf('--model') + 1],
      'gemini-4-hydrogen-low'
    );
    assert.equal(agyAskCall?.args.includes('--dangerously-skip-permissions'), false);
    assert.ok(
      askCommands.some(
        (c) => c.command === 'git' && c.args.includes('worktree') && c.args.includes('remove')
      )
    );

    // 4. Claude Ask Repo CLI flags + haiku default
    const claudeCommands: Array<{ command: string; args: string[] }> = [];
    const claudeProvider = new ClaudeRoutineProvider({
      claudeBin: '/usr/local/bin/claude',
      workspaceBaseDir: path.join(tmpRoot, 'claude-ws'),
      runner: {
        run(command, args, options) {
          claudeCommands.push({ command, args });
          if (command.endsWith('claude')) {
            options.onStdoutLine?.(
              JSON.stringify({
                type: 'result',
                session_id: 'claude_ask_1',
                result: 'Authentication uses JWT pre-handlers.',
                total_cost_usd: 0.0042,
                usage: {
                  input_tokens: 900,
                  output_tokens: 120,
                  cache_read_input_tokens: 400,
                  cache_creation_input_tokens: 100,
                },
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
    const claudeAsk = await claudeProvider.createTask({
      repoFullName: 'octocat/walkie-codie',
      baseBranch: 'main',
      prompt: 'How does auth work?',
      userCredentials: { provider: 'claude_routine', token: 'claude-cli' },
      mode: 'ask',
      effort: 'low',
    });
    await waitFor(
      async () =>
        (await claudeProvider.getTaskStatus(claudeAsk.providerTaskId, {
          provider: 'claude_routine',
          token: 'claude-cli',
        })).status === 'completed'
    );
    const claudeStatus = await claudeProvider.getTaskStatus(claudeAsk.providerTaskId, {
      provider: 'claude_routine',
      token: 'claude-cli',
    });
    assert.equal(claudeStatus.tokenUsage?.inputTokens, 1000);
    assert.equal(claudeStatus.tokenUsage?.outputTokens, 120);
    assert.equal(claudeStatus.tokenUsage?.cacheReadTokens, 400);
    assert.equal(claudeStatus.tokenUsage?.totalTokens, 1520);
    assert.equal(claudeStatus.tokenUsage?.costUsd, 0.0042);

    // 4b. Quota parser helpers for Gemini (agy usage --json) & Claude (auth status)
    const mockGeminiQuota = await getGeminiAgyQuotaStatus({
      agyBin: '/usr/local/bin/agy',
      runner: {
        run: () => ({
          cancel: () => {},
          result: Promise.resolve({
            exitCode: 0,
            stdout: JSON.stringify({
              command: {
                data: {
                  description: 'Shared quota pool',
                  groups: [
                    {
                      name: 'Gemini Models',
                      description: 'Gemini 4 Hydrogen',
                      buckets: [
                        {
                          id: 'gemini-weekly',
                          name: 'Weekly Limit Remaining',
                          window: 'weekly',
                          remaining_fraction: 0.815,
                          reset_time: '2026-12-15T06:53:06Z',
                        },
                        {
                          id: 'gemini-5h',
                          name: 'Five Hour Limit Remaining',
                          window: '5h',
                          remaining_fraction: 0.259,
                          reset_time: '2026-12-08T11:53:06Z',
                        },
                      ],
                    },
                  ],
                },
              },
            }),
            stderr: '',
          }),
        }),
      },
    });
    assert.equal(mockGeminiQuota.available, true);
    assert.equal(mockGeminiQuota.buckets.length, 2);
    assert.equal(mockGeminiQuota.buckets[0]?.remainingPercent, 81.5);
    assert.equal(mockGeminiQuota.buckets[1]?.remainingPercent, 25.9);

    const mockClaudeQuota = await getClaudeQuotaAccountStatus({
      claudeBin: '/usr/local/bin/claude',
      runner: {
        run: () => ({
          cancel: () => {},
          result: Promise.resolve({
            exitCode: 0,
            stdout: JSON.stringify({
              loggedIn: true,
              authMethod: 'claude.ai',
              subscriptionType: 'pro',
              email: 'dev@example.com',
            }),
            stderr: '',
          }),
        }),
      },
    });
    assert.equal(mockClaudeQuota.available, true);
    assert.equal(mockClaudeQuota.subscriptionType, 'pro');

    const claudeAskCall = claudeCommands.find((c) => c.command === '/usr/local/bin/claude');
    assert.ok(claudeAskCall?.args.includes('--permission-mode'));
    assert.equal(
      claudeAskCall?.args[claudeAskCall.args.indexOf('--permission-mode') + 1],
      'plan'
    );
    assert.ok(claudeAskCall?.args.includes('--tools'));
    assert.equal(
      claudeAskCall?.args[claudeAskCall.args.indexOf('--tools') + 1],
      'Read,Glob,Grep'
    );
    assert.ok(claudeAskCall?.args.includes('--no-session-persistence'));
    assert.equal(claudeAskCall?.args[claudeAskCall.args.indexOf('--model') + 1], 'haiku');

    // 5. CliRunStore hydration & reconciliation across simulated restart
    await cliStore.saveRun({
      id: 'agy_persisted001',
      userId: null,
      provider: 'gemini_antigravity',
      repoFullName: 'octocat/walkie-codie',
      baseBranch: 'main',
      branchName: 'walkiecodie/agy_persisted001',
      repoDir: path.join(tmpRoot, 'repo-no-agents'),
      sessionId: 'conv_saved_77',
      model: 'gemini-4-hydrogen-medium',
      mode: 'edit',
      effort: 'medium',
      status: 'awaiting_review',
      prUrl: 'https://github.com/octocat/walkie-codie/pull/55',
      activityLog: [],
    });
    const restartedAgy = new GeminiAntigravityProvider({
      agyBin: '/usr/local/bin/agy',
      workspaceBaseDir: path.join(tmpRoot, 'agy-ws'),
      runner: askRunner,
      cliRunStore: cliStore,
    });
    const hydratedStatus = await restartedAgy.getTaskStatus('agy_persisted001', {
      provider: 'gemini_antigravity',
      token: 'agy',
    });
    assert.equal(hydratedStatus.status, 'awaiting_review');
    assert.equal(hydratedStatus.prUrl, 'https://github.com/octocat/walkie-codie/pull/55');

    await cliStore.saveRun({
      id: 'agy_inflight001',
      userId: null,
      provider: 'gemini_antigravity',
      repoFullName: 'octocat/walkie-codie',
      baseBranch: 'main',
      branchName: 'walkiecodie/agy_inflight001',
      repoDir: path.join(tmpRoot, 'repo-no-agents'),
      mode: 'edit',
      effort: 'medium',
      status: 'in_progress',
      activityLog: [],
    });
    const reconciledCount = await restartedAgy.reconcileInterruptedRuns();
    assert.equal(reconciledCount, 1);
    assert.equal((await cliStore.getRun('agy_inflight001'))?.status, 'failed');

    // 6. Backend API: Ask Repo mode rejection/completion + continueTaskId
    const store = new InMemoryPhase10Store();
    const userId = randomUUID();
    const repo1: Repo = {
      id: randomUUID(),
      userId,
      githubRepoId: '101',
      fullName: 'octocat/walkie-codie',
      defaultBranch: 'main',
      createdAt: new Date().toISOString(),
    };
    const repo2: Repo = {
      id: randomUUID(),
      userId,
      githubRepoId: '202',
      fullName: 'octocat/other-repo',
      defaultBranch: 'main',
      createdAt: new Date().toISOString(),
    };
    store.seedRepo(repo1);
    store.seedRepo(repo2);

    const encKey = 'test-encryption-key-must-be-32-chars!!';
    const jwtSecret = 'test-jwt-secret-must-be-long-enough';
    await store.upsertUserCredential(
      userId,
      'github_copilot',
      encryptSecret('ghp_tok', encKey)
    );
    await store.upsertUserCredential(
      userId,
      'gemini_antigravity',
      encryptSecret('agy', encKey)
    );
    store.seedGithubToken(userId, encryptSecret('gho_tok', encKey));

    let askDone = false;
    let followupCalls = 0;
    const mockProviders: Record<ProviderId, AgentTaskProvider> = {
      github_copilot: {
        id: 'github_copilot',
        async createTask() {
          return { providerTaskId: 'cop_1' };
        },
        async getTaskStatus() {
          return { status: 'awaiting_review', prUrl: 'https://github.com/octocat/walkie-codie/pull/1' };
        },
        async sendFollowup() {
          followupCalls += 1;
        },
        async cancelTask() {},
      },
      claude_routine: claudeProvider,
      gemini_antigravity: {
        id: 'gemini_antigravity',
        async createTask(input) {
          if (input.mode === 'ask') {
            askDone = true;
            return { providerTaskId: 'agy_route_ask_1' };
          }
          return { providerTaskId: 'agy_route_edit_1' };
        },
        async getTaskStatus(providerTaskId) {
          if (providerTaskId === 'agy_route_ask_1' && askDone) {
            return {
              status: 'completed',
              activityLog: [
                {
                  id: 'ans_1',
                  type: 'answer',
                  message: 'Database schema is in packages/db/src/schema.ts.',
                  timestamp: new Date().toISOString(),
                },
              ],
              tokenUsage: {
                inputTokens: 1200,
                outputTokens: 180,
                cacheReadTokens: 300,
                thinkingTokens: 45,
                totalTokens: 1725,
                costUsd: 0,
              },
            };
          }
          return {
            status: 'awaiting_review',
            prUrl: 'https://github.com/octocat/walkie-codie/pull/88',
            tokenUsage: {
              inputTokens: 3500,
              outputTokens: 650,
              cacheReadTokens: 1000,
              thinkingTokens: 200,
              totalTokens: 5350,
              costUsd: 0.015,
            },
          };
        },
        async sendFollowup() {
          followupCalls += 1;
        },
        async cancelTask() {},
      },
    };

    const app = await buildApp({
      store,
      githubService: new StubGitHubService(),
      getProvider: (id) => mockProviders[id],
      fetchProviderQuotas: async () => ({
        geminiQuota: mockGeminiQuota,
        claudeAccount: mockClaudeQuota,
      }),
      enablePoller: false,
      taskCreateRateLimit: false,
      config: { jwtSecret, credentialEncryptionKey: encKey },
    });
    const jwt = await signSessionToken(
      { userId, githubUsername: 'octocat' },
      jwtSecret
    );

    // Copilot rejects mode: 'ask'
    const copilotAsk = await app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { Authorization: `Bearer ${jwt}` },
      payload: {
        repoId: repo1.id,
        provider: 'github_copilot',
        prompt: 'Explain architecture',
        mode: 'ask',
      },
    });
    assert.equal(copilotAsk.statusCode, 400);

    // Gemini Ask Repo succeeds & produces 'answer' event via sync
    const askCreate = await app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { Authorization: `Bearer ${jwt}` },
      payload: {
        repoId: repo1.id,
        provider: 'gemini_antigravity',
        prompt: 'Where is the DB schema?',
        mode: 'ask',
        effort: 'low',
        model: 'gemini-4-hydrogen-low',
      },
    });
    assert.equal(askCreate.statusCode, 201);
    const createdAsk = askCreate.json() as Task;
    assert.equal(createdAsk.mode, 'ask');
    assert.equal(createdAsk.effort, 'low');

    const askSync = await app.inject({
      method: 'POST',
      url: `/tasks/${createdAsk.id}/sync`,
      headers: { Authorization: `Bearer ${jwt}` },
    });
    assert.equal(askSync.statusCode, 200);
    const syncedAsk = askSync.json() as TaskDetailRecord;
    assert.equal(syncedAsk.task.status, 'completed');
    assert.equal(syncedAsk.task.prUrl, null);
    assert.ok(
      syncedAsk.events.some(
        (e) =>
          e.type === 'answer' &&
          String(e.payload.answer).includes('packages/db/src/schema.ts')
      )
    );

    // Ask Repo rejects followup
    const askFollowup = await app.inject({
      method: 'POST',
      url: `/tasks/${createdAsk.id}/followup`,
      headers: { Authorization: `Bearer ${jwt}` },
      payload: { prompt: 'Edit it anyway' },
    });
    assert.equal(askFollowup.statusCode, 400);

    // Create edit task, sync to awaiting_review, then continue via POST /tasks continueTaskId
    const editCreate = await app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { Authorization: `Bearer ${jwt}` },
      payload: {
        repoId: repo1.id,
        provider: 'gemini_antigravity',
        prompt: 'Add dark theme toggle',
        mode: 'edit',
        effort: 'medium',
      },
    });
    assert.equal(editCreate.statusCode, 201);
    const editTask = editCreate.json() as Task;

    await app.inject({
      method: 'POST',
      url: `/tasks/${editTask.id}/sync`,
      headers: { Authorization: `Bearer ${jwt}` },
    });

    // Reject continueTaskId for different repo
    const wrongRepoContinue = await app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { Authorization: `Bearer ${jwt}` },
      payload: {
        repoId: repo2.id,
        provider: 'gemini_antigravity',
        prompt: 'Continue on wrong repo',
        continueTaskId: editTask.id,
      },
    });
    assert.equal(wrongRepoContinue.statusCode, 400);

    // Valid continueTaskId reuses existing session & task ID
    const validContinue = await app.inject({
      method: 'POST',
      url: '/tasks',
      headers: { Authorization: `Bearer ${jwt}` },
      payload: {
        repoId: repo1.id,
        provider: 'gemini_antigravity',
        prompt: 'Also persist the setting to SharedPreferences',
        continueTaskId: editTask.id,
      },
    });
    assert.equal(validContinue.statusCode, 200);
    const continuedTask = validContinue.json() as Task;
    assert.equal(continuedTask.id, editTask.id);
    assert.equal(continuedTask.status, 'in_progress');
    assert.equal(followupCalls, 1);

    const continuedDetail = (
      await app.inject({
        method: 'GET',
        url: `/tasks/${editTask.id}`,
        headers: { Authorization: `Bearer ${jwt}` },
      })
    ).json() as TaskDetailRecord;
    assert.ok(
      continuedDetail.events.some(
        (e) =>
          e.type === 'followup' &&
          e.payload.continuedFromComposer === true
      )
    );

    // Ask Repo rejects deployment lookup
    const askDeployResp = await app.inject({
      method: 'GET',
      url: `/tasks/${createdAsk.id}/deployments`,
      headers: { Authorization: `Bearer ${jwt}` },
    });
    assert.equal(askDeployResp.statusCode, 400);

    // Edit task with PR returns preview deployment & CI checks
    const taskDeployResp = await app.inject({
      method: 'GET',
      url: `/tasks/${editTask.id}/deployments`,
      headers: { Authorization: `Bearer ${jwt}` },
    });
    assert.equal(taskDeployResp.statusCode, 200);
    const taskDeployBody = taskDeployResp.json() as {
      repoFullName: string;
      prNumber: number | null;
      deployments: Array<{ environment: string; previewUrl: string | null }>;
      checks: Array<{ name: string; conclusion: string | null }>;
    };
    assert.equal(taskDeployBody.repoFullName, 'octocat/walkie-codie');
    assert.equal(taskDeployBody.prNumber, 88);
    assert.equal(
      taskDeployBody.deployments[0]?.previewUrl,
      'https://preview-88.example.app'
    );
    assert.equal(taskDeployBody.checks[0]?.name, 'ci / build-and-test');

    // Repo deployments endpoint works for connected repo
    const repoDeployResp = await app.inject({
      method: 'GET',
      url: '/repos/octocat/walkie-codie/deployments?ref=main',
      headers: { Authorization: `Bearer ${jwt}` },
    });
    assert.equal(repoDeployResp.statusCode, 200);
    const repoDeployBody = repoDeployResp.json() as {
      ref: string | null;
      deployments: Array<{ environment: string; previewUrl: string | null }>;
    };
    assert.equal(repoDeployBody.ref, 'main');
    assert.equal(repoDeployBody.deployments[0]?.environment, 'Production');
    assert.equal(repoDeployBody.deployments[0]?.previewUrl, 'https://prod.example.app');

    // Usage endpoint returns token totals + all 3 provider quota sections
    const usageResp = await app.inject({
      method: 'GET',
      url: '/usage',
      headers: { Authorization: `Bearer ${jwt}` },
    });
    assert.equal(usageResp.statusCode, 200);
    const usageBody = usageResp.json() as {
      tokenUsage: {
        totalTokens: number;
        inputTokens: number;
        outputTokens: number;
        estimatedCostUsd: number;
      };
      byProvider: Array<{ provider: string; totalTokens: number }>;
      geminiQuota: { available: boolean; buckets: Array<{ remainingPercent: number }> };
      claudeQuota: { available: boolean; subscriptionType?: string };
      copilotPremiumUsage: { available: boolean };
    };
    assert.equal(usageBody.tokenUsage.totalTokens, 1725 + 5350);
    assert.equal(usageBody.tokenUsage.inputTokens, 4700);
    assert.equal(usageBody.tokenUsage.outputTokens, 830);
    assert.equal(usageBody.tokenUsage.estimatedCostUsd, 0.015);
    assert.equal(usageBody.byProvider[0]?.totalTokens, 1725 + 5350);
    assert.equal(usageBody.geminiQuota.available, true);
    assert.equal(usageBody.geminiQuota.buckets[0]?.remainingPercent, 81.5);
    assert.equal(usageBody.claudeQuota.available, true);
    assert.equal(usageBody.claudeQuota.subscriptionType, 'pro');
    assert.equal(usageBody.copilotPremiumUsage.available, false);

    await app.close();

    // Verify OctokitGitHubService includes read:org scope & fetches org + exact repos cleanly
    const realGithub = new OctokitGitHubService(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/user/repos')) {
        return new Response(
          JSON.stringify([
            {
              id: 101,
              name: 'personal-app',
              owner: { login: 'octocat' },
              full_name: 'octocat/personal-app',
              default_branch: 'main',
              private: false,
              description: null,
              html_url: 'https://github.com/octocat/personal-app',
              updated_at: '2026-12-08T10:00:00Z',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/user/orgs')) {
        return new Response(
          JSON.stringify([{ login: 'ceylon-org' }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/orgs/ceylon-org/repos')) {
        return new Response(
          JSON.stringify([
            {
              id: 202,
              name: 'Ceylon-Airlines',
              owner: { login: 'ceylon-org' },
              full_name: 'ceylon-org/Ceylon-Airlines',
              default_branch: 'main',
              private: true,
              description: 'Org airline portal',
              html_url: 'https://github.com/ceylon-org/Ceylon-Airlines',
              updated_at: '2026-12-08T12:00:00Z',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/repos/partner-org/hidden-repo')) {
        return new Response(
          JSON.stringify({
            id: 303,
            name: 'hidden-repo',
            owner: { login: 'partner-org' },
            full_name: 'partner-org/hidden-repo',
            default_branch: 'main',
            private: true,
            description: 'Direct collaborator repo',
            html_url: 'https://github.com/partner-org/hidden-repo',
            updated_at: '2026-12-08T13:00:00Z',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    });

    const authUrl = new URL(
      realGithub.buildAuthorizeUrl({
        clientId: 'cid',
        callbackUrl: 'http://localhost/cb',
        state: 'st',
      })
    );
    assert.equal(authUrl.searchParams.get('scope'), 'read:user read:org repo');

    const listedRepos = await realGithub.listUserRepos('gho_tok');
    assert.equal(listedRepos.length, 2);
    assert.equal(listedRepos[0]?.fullName, 'ceylon-org/Ceylon-Airlines');
    assert.equal(listedRepos[1]?.fullName, 'octocat/personal-app');

    const directLookupRepos = await realGithub.listUserRepos(
      'gho_tok',
      'partner-org/hidden-repo'
    );
    assert.equal(directLookupRepos.length, 1);
    assert.equal(directLookupRepos[0]?.fullName, 'partner-org/hidden-repo');

    console.log('Phase 10 token & speed optimization tests passed!');
  } finally {
    await rm(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
