import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {
  ClaudeRoutineProvider,
  GeminiAntigravityProvider,
  getProvider,
  parseAntigravityConfig,
  parseClaudeCredential,
  resolveAgyBinary,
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

class InMemoryPhase8Store implements DataStore {
  private repos = new Map<string, Repo>();
  private credentials = new Map<string, string>();
  private githubTokens = new Map<string, string>();
  private tasks = new Map<string, TaskDetailRecord>();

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
    const event: TaskEvent = {
      id: randomUUID(),
      taskId: task.id,
      type: 'prompt_submitted',
      payload: {
        prompt: input.prompt,
        baseBranch: input.baseBranch,
        provider: input.provider,
      },
      createdAt: now,
    };
    this.tasks.set(task.id, { task, events: [event] });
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
    const record = this.tasks.get(taskId);
    return record && record.task.userId === userId ? record : null;
  }
  async listActiveTasksForPolling(): Promise<Task[]> {
    return Array.from(this.tasks.values()).map((d) => d.task);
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
    const event: TaskEvent = {
      id: randomUUID(),
      taskId: input.taskId,
      type: input.eventType,
      payload: input.eventPayload,
      createdAt: now,
    };
    const updated = { task: updatedTask, events: [...existing.events, event] };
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function runPhase8Tests() {
  // 1. Registry + credential parsing
  assert.equal(getProvider('claude_routine').id, 'claude_routine');

  assert.deepEqual(parseClaudeCredential('sk-ant-api03-secret'), {
    mode: 'managed_agents',
    apiKey: 'sk-ant-api03-secret',
  });

  assert.deepEqual(
    parseClaudeCredential(
      JSON.stringify({ routineId: 'trig_123', token: 'sk-ant-oat01-abc' })
    ),
    {
      mode: 'routine_trigger',
      routineId: 'trig_123',
      token: 'sk-ant-oat01-abc',
    }
  );

  assert.throws(() => parseClaudeCredential('   '));
  assert.throws(() => parseClaudeCredential('{bad json'));

  // 2. Managed Agents lifecycle via mocked fetch
  const recordedCalls: Array<{
    url: string;
    method: string;
    headers: Record<string, string>;
    body?: Record<string, unknown>;
  }> = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = init?.method ?? 'GET';
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const body =
      typeof init?.body === 'string'
        ? (JSON.parse(init.body) as Record<string, unknown>)
        : undefined;
    recordedCalls.push({ url, method, headers, body });

    if (url.endsWith('/v1/agents?limit=50') && method === 'GET') {
      return jsonResponse({ data: [] });
    }
    if (url.endsWith('/v1/agents') && method === 'POST') {
      return jsonResponse({ id: 'agent_01wc' }, 201);
    }
    if (url.endsWith('/v1/environments?limit=50') && method === 'GET') {
      return jsonResponse({ data: [{ id: 'env_01existing', name: 'walkie-codie-cloud-env' }] });
    }
    if (url.endsWith('/v1/sessions') && method === 'POST') {
      return jsonResponse({ id: 'sesn_01run', status: 'running' }, 201);
    }
    if (url.endsWith('/v1/sessions/sesn_01run') && method === 'GET') {
      return jsonResponse({
        id: 'sesn_01run',
        status: 'idle',
        updated_at: '2026-12-03T10:15:00.000Z',
      });
    }
    if (url.endsWith('/v1/sessions/sesn_01run/events?limit=50') && method === 'GET') {
      return jsonResponse({
        data: [
          {
            id: 'evt_1',
            type: 'agent.tool_use',
            name: 'bash',
            timestamp: '2026-12-03T10:14:00.000Z',
          },
          {
            id: 'evt_2',
            type: 'assistant.message',
            timestamp: '2026-12-03T10:15:00.000Z',
            content: [
              {
                type: 'text',
                text: 'Opened PR https://github.com/octocat/walkie-codie/pull/88 with tests passing.',
              },
            ],
          },
        ],
      });
    }
    if (url.endsWith('/v1/sessions/sesn_01run/events') && method === 'POST') {
      return jsonResponse({ events: [{ id: 'evt_user_1' }] }, 200);
    }
    if (url.endsWith('/v1/sessions/sesn_01run/archive') && method === 'POST') {
      return jsonResponse({ id: 'sesn_01run', archived_at: '2026-12-03T10:16:00.000Z' });
    }
    if (url.endsWith('/v1/claude_code/routines/trig_01abc/fire') && method === 'POST') {
      return jsonResponse({
        type: 'routine_fire',
        claude_code_session_id: 'session_01routine_run',
        claude_code_session_url: 'https://claude.ai/code/session_01routine_run',
      });
    }

    return jsonResponse({ error: { message: `Unexpected route ${method} ${url}` } }, 404);
  };

  const claudeProvider = new ClaudeRoutineProvider({ fetchFn: mockFetch });
  const created = await claudeProvider.createTask({
    repoFullName: 'octocat/walkie-codie',
    baseBranch: 'main',
    prompt: 'Add dark mode toggle',
    userCredentials: { provider: 'claude_routine', token: 'sk-ant-api03-testkey' },
    repoAccessToken: 'gho_repo_token',
  });
  assert.equal(created.providerTaskId, 'sesn_01run');

  const sessionCall = recordedCalls.find(
    (c) => c.url.endsWith('/v1/sessions') && c.method === 'POST'
  );
  assert.ok(sessionCall);
  assert.equal(sessionCall.headers['x-api-key'], 'sk-ant-api03-testkey');
  assert.equal(sessionCall.headers['anthropic-beta'], 'managed-agents-2026-04-01');
  assert.equal(sessionCall.body?.agent, 'agent_01wc');
  assert.equal(sessionCall.body?.environment_id, 'env_01existing');
  const resources = sessionCall.body?.resources as Array<Record<string, unknown>>;
  assert.equal(resources[0]?.url, 'https://github.com/octocat/walkie-codie');
  assert.equal(resources[0]?.authorization_token, 'gho_repo_token');

  const polled = await claudeProvider.getTaskStatus('sesn_01run', {
    provider: 'claude_routine',
    token: 'sk-ant-api03-testkey',
  });
  assert.equal(polled.status, 'awaiting_review');
  assert.equal(polled.prUrl, 'https://github.com/octocat/walkie-codie/pull/88');
  assert.ok((polled.activityLog?.length ?? 0) >= 3);

  await claudeProvider.sendFollowup('sesn_01run', 'Also update README', {
    provider: 'claude_routine',
    token: 'sk-ant-api03-testkey',
  });
  const followupCall = recordedCalls.find(
    (c) =>
      c.url.endsWith('/v1/sessions/sesn_01run/events') &&
      c.method === 'POST' &&
      (c.body?.events as Array<{ type: string }>)?.[0]?.type === 'user.message'
  );
  assert.ok(followupCall);

  await claudeProvider.cancelTask('sesn_01run', {
    provider: 'claude_routine',
    token: 'sk-ant-api03-testkey',
  });
  assert.ok(
    recordedCalls.some(
      (c) => c.url.endsWith('/v1/sessions/sesn_01run/archive') && c.method === 'POST'
    )
  );

  // 3. Routine /fire trigger mode
  const routineRun = await claudeProvider.createTask({
    repoFullName: 'octocat/walkie-codie',
    baseBranch: 'main',
    prompt: 'Fix CI test',
    userCredentials: {
      provider: 'claude_routine',
      token: JSON.stringify({ routineId: 'trig_01abc', token: 'sk-ant-oat01-routine' }),
    },
  });
  assert.equal(routineRun.providerTaskId, 'session_01routine_run');

  // 4. End-to-end backend route integration with provider: 'claude_routine'
  const encryptionKey =
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const jwtSecret = 'phase8-jwt-secret-must-be-32-chars!!';
  const store = new InMemoryPhase8Store();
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
  store.seedGithubToken(userId, encryptSecret('gho_oauth_token_123', encryptionKey));

  const jwt = await signSessionToken(
    { userId, githubUsername: 'octocat' },
    jwtSecret
  );

  let capturedRepoToken: string | undefined;
  let cancelledRemotely = false;
  let followupCaptured = '';

  const testClaudeProvider: AgentTaskProvider = {
    id: 'claude_routine',
    async createTask(input) {
      capturedRepoToken = input.repoAccessToken;
      return { providerTaskId: 'sesn_backend_test' };
    },
    async getTaskStatus() {
      return {
        status: 'awaiting_review',
        prUrl: 'https://github.com/octocat/walkie-codie/pull/99',
        activityLog: [
          {
            id: 'evt-status-1',
            type: 'status_change',
            message: 'Claude session state: idle',
            timestamp: new Date().toISOString(),
          },
        ],
      };
    },
    async sendFollowup(_id, prompt) {
      followupCaptured = prompt;
    },
    async cancelTask() {
      cancelledRemotely = true;
    },
  };

  const app = await buildApp({
    store,
    githubService: new UnusedGitHubService(),
    getProvider: (id) => {
      assert.equal(id, 'claude_routine');
      return testClaudeProvider;
    },
    validateCredential: async (provider, secret) => {
      assert.equal(provider, 'claude_routine');
      assert.equal(secret, 'sk-ant-api03-live');
    },
    enablePoller: false,
    config: {
      jwtSecret,
      credentialEncryptionKey: encryptionKey,
    },
  });

  const saveCredResp = await app.inject({
    method: 'POST',
    url: '/credentials/claude_routine',
    headers: { Authorization: `Bearer ${jwt}` },
    payload: { secret: 'sk-ant-api03-live' },
  });
  assert.equal(saveCredResp.statusCode, 201);

  const createTaskResp = await app.inject({
    method: 'POST',
    url: '/tasks',
    headers: { Authorization: `Bearer ${jwt}` },
    payload: {
      repoId,
      prompt: 'Implement dark mode with Claude',
      provider: 'claude_routine',
    },
  });
  assert.equal(createTaskResp.statusCode, 201);
  const createdTask = createTaskResp.json() as Task;
  assert.equal(createdTask.provider, 'claude_routine');
  assert.equal(capturedRepoToken, 'gho_oauth_token_123');

  const syncResp = await app.inject({
    method: 'POST',
    url: `/tasks/${createdTask.id}/sync`,
    headers: { Authorization: `Bearer ${jwt}` },
  });
  assert.equal(syncResp.statusCode, 200);
  const syncedDetail = syncResp.json() as TaskDetailRecord;
  assert.equal(syncedDetail.task.status, 'awaiting_review');
  assert.equal(syncedDetail.task.prUrl, 'https://github.com/octocat/walkie-codie/pull/99');

  const followupResp = await app.inject({
    method: 'POST',
    url: `/tasks/${createdTask.id}/followup`,
    headers: { Authorization: `Bearer ${jwt}` },
    payload: { prompt: 'Rename variable to themeMode' },
  });
  assert.equal(followupResp.statusCode, 200);
  assert.equal(followupCaptured, 'Rename variable to themeMode');

  const cancelResp = await app.inject({
    method: 'POST',
    url: `/tasks/${createdTask.id}/cancel`,
    headers: { Authorization: `Bearer ${jwt}` },
  });
  assert.equal(cancelResp.statusCode, 200);
  assert.equal(cancelledRemotely, true);
  assert.equal((cancelResp.json() as { task: Task }).task.status, 'cancelled');

  await app.close();

  // 5. GeminiAntigravityProvider (agy CLI + git + PR creation)
  assert.equal(getProvider('gemini_antigravity').id, 'gemini_antigravity');

  assert.deepEqual(parseAntigravityConfig('agy-pro'), {
    model: 'gemini-4-hydrogen-medium',
    remoteAgent: false,
  });
  assert.deepEqual(
    parseAntigravityConfig(
      JSON.stringify({ model: 'gemini-4-hydrogen-high', remoteAgent: true })
    ),
    {
      model: 'gemini-4-hydrogen-high',
      remoteAgent: true,
    }
  );
  assert.throws(() => parseAntigravityConfig('  '));
  assert.throws(() =>
    parseAntigravityConfig(JSON.stringify({ model: 'bad model with spaces!' }))
  );

  const executedCommands: Array<{ command: string; args: string[]; cwd?: string }> = [];
  let cancelCalledCount = 0;

  const mockRunner: CommandRunner = {
    run(command, args, options) {
      executedCommands.push({ command, args, cwd: options.cwd });

      if (command.endsWith('agy')) {
        options.onStdoutLine?.(
          JSON.stringify({
            event: 'init',
            conversation_id: 'conv_agy_001',
          })
        );
        options.onStdoutLine?.(
          JSON.stringify({
            event: 'result',
            result: {
              conversation_id: 'conv_agy_001',
              status: 'SUCCESS',
              response: 'Implemented dark mode toggle cleanly.',
            },
          })
        );
      }

      const stdout =
        command === 'git' && args[0] === 'status' ? ' M lib/app.dart\n' : '';

      return {
        cancel: () => {
          cancelCalledCount += 1;
        },
        result: Promise.resolve({
          exitCode: 0,
          stdout,
          stderr: '',
        }),
      };
    },
  };

  let openedPrPayload: Record<string, unknown> | undefined;
  const mockPrFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.endsWith('/repos/octocat/walkie-codie/pulls') && init?.method === 'POST') {
      openedPrPayload = JSON.parse(String(init.body)) as Record<string, unknown>;
      return jsonResponse({
        html_url: 'https://github.com/octocat/walkie-codie/pull/202',
      }, 201);
    }
    return jsonResponse({ message: 'Not found' }, 404);
  };

  const agyProvider = new GeminiAntigravityProvider({
    agyBin: '/usr/local/bin/agy',
    workspaceBaseDir: path.join(os.tmpdir(), 'wc-phase8-test'),
    runner: mockRunner,
    fetchFn: mockPrFetch,
  });

  const agyCreated = await agyProvider.createTask({
    repoFullName: 'octocat/walkie-codie',
    baseBranch: 'main',
    prompt: 'Add dark mode toggle',
    userCredentials: {
      provider: 'gemini_antigravity',
      token: JSON.stringify({ model: 'gemini-4-hydrogen-high', remoteAgent: true }),
    },
    repoAccessToken: 'gho_secret_repo_token',
  });
  assert.ok(agyCreated.providerTaskId.startsWith('agy_'));

  // Wait briefly for microtask chain to finish the mocked git + agy + PR flow
  await new Promise((resolve) => setTimeout(resolve, 30));

  const agyStatus = await agyProvider.getTaskStatus(agyCreated.providerTaskId, {
    provider: 'gemini_antigravity',
    token: 'agy-pro',
  });
  assert.equal(agyStatus.status, 'awaiting_review');
  assert.equal(agyStatus.prUrl, 'https://github.com/octocat/walkie-codie/pull/202');
  assert.ok(openedPrPayload?.head);

  const resolvedBin = await resolveAgyBinary();
  assert.ok(resolvedBin.endsWith('agy'));

  const agyCmdCall = executedCommands.find((c) => c.command === '/usr/local/bin/agy');
  assert.ok(agyCmdCall);
  assert.ok(agyCmdCall.args.includes('--model'));
  assert.ok(agyCmdCall.args.includes('gemini-4-hydrogen-high'));
  assert.ok(!agyCmdCall.args.includes('--remote-agent'));

  // Follow-up resumes existing conversation_id
  await agyProvider.sendFollowup(agyCreated.providerTaskId, 'Add unit test too', {
    provider: 'gemini_antigravity',
    token: 'agy-pro',
  });
  await new Promise((resolve) => setTimeout(resolve, 30));
  const followupAgyCall = executedCommands.filter((c) => c.command === '/usr/local/bin/agy')[1];
  assert.ok(followupAgyCall?.args.includes('--conversation'));
  assert.ok(followupAgyCall?.args.includes('conv_agy_001'));

  await agyProvider.cancelTask(agyCreated.providerTaskId, {
    provider: 'gemini_antigravity',
    token: 'agy-pro',
  });
  const cancelledStatus = await agyProvider.getTaskStatus(agyCreated.providerTaskId, {
    provider: 'gemini_antigravity',
    token: 'agy-pro',
  });
  assert.equal(cancelledStatus.status, 'cancelled');
  assert.equal(cancelCalledCount, 0); // already finished before cancel

  // 6. Fastify route integration for gemini_antigravity
  const agyApp = await buildApp({
    store,
    githubService: new UnusedGitHubService(),
    getProvider: (id) => {
      assert.equal(id, 'gemini_antigravity');
      return agyProvider;
    },
    validateCredential: async (provider, secret) => {
      assert.equal(provider, 'gemini_antigravity');
      assert.ok(secret.includes('gemini-4-hydrogen-medium'));
    },
    enablePoller: false,
    config: {
      jwtSecret,
      credentialEncryptionKey: encryptionKey,
    },
  });

  const saveAgyCredResp = await agyApp.inject({
    method: 'POST',
    url: '/credentials/gemini_antigravity',
    headers: { Authorization: `Bearer ${jwt}` },
    payload: { secret: JSON.stringify({ model: 'gemini-4-hydrogen-medium' }) },
  });
  assert.equal(saveAgyCredResp.statusCode, 201);

  const createAgyTaskResp = await agyApp.inject({
    method: 'POST',
    url: '/tasks',
    headers: { Authorization: `Bearer ${jwt}` },
    payload: {
      repoId,
      prompt: 'Add dark mode via Antigravity Pro',
      provider: 'gemini_antigravity',
    },
  });
  assert.equal(createAgyTaskResp.statusCode, 201);
  const createdAgyTask = createAgyTaskResp.json() as Task;
  assert.equal(createdAgyTask.provider, 'gemini_antigravity');
  assert.ok(createdAgyTask.providerTaskId.startsWith('agy_'));

  await agyApp.inject({
    method: 'POST',
    url: `/tasks/${createdAgyTask.id}/cancel`,
    headers: { Authorization: `Bearer ${jwt}` },
  });

  const retryAgyTaskResp = await agyApp.inject({
    method: 'POST',
    url: `/tasks/${createdAgyTask.id}/retry`,
    headers: {
      Authorization: `Bearer ${jwt}`,
      'content-type': 'application/json',
    },
  });
  assert.equal(retryAgyTaskResp.statusCode, 201);
  const retriedTask = retryAgyTaskResp.json() as Task;
  assert.notEqual(retriedTask.id, createdAgyTask.id);
  assert.equal(retriedTask.prompt, createdAgyTask.prompt);
  assert.equal(retriedTask.provider, 'gemini_antigravity');

  await agyApp.close();

  // 7. Claude Max local CLI mode (claude_cli) via ClaudeRoutineProvider
  assert.deepEqual(parseClaudeCredential('claude_cli'), {
    mode: 'claude_cli',
    model: 'sonnet',
  });
  assert.deepEqual(
    parseClaudeCredential(JSON.stringify({ mode: 'claude_cli', model: 'opus' })),
    {
      mode: 'claude_cli',
      model: 'opus',
    }
  );

  const claudeCliCmds: Array<{ command: string; args: string[] }> = [];
  const claudeCliRunner: CommandRunner = {
    run(command, args, options) {
      claudeCliCmds.push({ command, args });
      if (command.endsWith('claude')) {
        options.onStdoutLine?.(
          JSON.stringify({
            type: 'system',
            subtype: 'init',
            session_id: 'sess_claude_max_001',
          })
        );
        options.onStdoutLine?.(
          JSON.stringify({
            type: 'result',
            session_id: 'sess_claude_max_001',
            result: 'Applied fix via Claude Max CLI.',
          })
        );
      }
      const stdout =
        command === 'git' && args[0] === 'status' ? ' M README.md\n' : '';
      return {
        cancel: () => {},
        result: Promise.resolve({ exitCode: 0, stdout, stderr: '' }),
      };
    },
  };

  const claudeMaxProvider = new ClaudeRoutineProvider({
    claudeBin: '/opt/homebrew/bin/claude',
    workspaceBaseDir: path.join(os.tmpdir(), 'wc-phase8-claude-cli'),
    runner: claudeCliRunner,
    fetchFn: mockPrFetch,
  });

  const maxTask = await claudeMaxProvider.createTask({
    repoFullName: 'octocat/walkie-codie',
    baseBranch: 'main',
    prompt: 'Document usage with Claude Max',
    userCredentials: {
      provider: 'claude_routine',
      token: JSON.stringify({ mode: 'claude_cli', model: 'opus' }),
    },
    repoAccessToken: 'gho_max_cli_token',
  });
  assert.ok(maxTask.providerTaskId.startsWith('ccli_'));
  await new Promise((resolve) => setTimeout(resolve, 30));

  const maxStatus = await claudeMaxProvider.getTaskStatus(maxTask.providerTaskId, {
    provider: 'claude_routine',
    token: 'claude_cli',
  });
  assert.equal(maxStatus.status, 'awaiting_review');
  assert.equal(maxStatus.prUrl, 'https://github.com/octocat/walkie-codie/pull/202');

  const firstClaudeCmd = claudeCliCmds.find((c) => c.command === '/opt/homebrew/bin/claude');
  assert.ok(firstClaudeCmd?.args.includes('--model'));
  assert.ok(firstClaudeCmd?.args.includes('opus'));

  await claudeMaxProvider.sendFollowup(maxTask.providerTaskId, 'Polish formatting', {
    provider: 'claude_routine',
    token: 'claude_cli',
  });
  await new Promise((resolve) => setTimeout(resolve, 30));

  const followupClaudeCmd = claudeCliCmds.filter(
    (c) => c.command === '/opt/homebrew/bin/claude'
  )[1];
  assert.ok(followupClaudeCmd?.args.includes('--resume'));
  assert.ok(followupClaudeCmd?.args.includes('sess_claude_max_001'));

  console.log('Phase 8 ClaudeRoutineProvider & GeminiAntigravityProvider tests passed!');
}

runPhase8Tests().catch((err) => {
  console.error('Phase 8 test failed:', err);
  process.exit(1);
});
