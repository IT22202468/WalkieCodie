import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AgentTaskProvider } from '@walkie-codie/providers';
import type {
  AssistantChatResponse,
  ConnectRepoInput,
  DevicePushToken,
  Memory,
  ProviderId,
  RegisterPushTokenInput,
  Reminder,
  Repo,
  Task,
  User,
  UserCredentialSummary,
} from '@walkie-codie/shared-types';
import { buildApp } from '../app.js';
import { InMemoryAssistantStore } from '../services/codie-store.js';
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
import type { PushPayload, PushSender, PushSendResult } from '../services/push.service.js';
import { ReminderScheduler } from '../services/reminder-scheduler.service.js';
import { PushNotificationService } from '../services/push.service.js';
import { encryptSecret } from '../utils/crypto.js';

class InMemoryPhase11DataStore implements DataStore {
  private repos = new Map<string, Repo>();
  private credentials = new Map<string, string>();
  private tasks = new Map<string, TaskDetailRecord>();
  private tokens = new Map<string, string[]>();

  seedRepo(repo: Repo): void {
    this.repos.set(repo.id, repo);
  }
  seedCredential(userId: string, provider: ProviderId, encrypted: string): void {
    this.credentials.set(`${userId}:${provider}`, encrypted);
  }
  seedPushToken(userId: string, token: string): void {
    this.tokens.set(userId, [token]);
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
          payload: { prompt: input.prompt, provider: input.provider },
          createdAt: now,
        },
      ],
    });
    return task;
  }
  async listUserTasks(userId: string): Promise<Task[]> {
    return Array.from(this.tasks.values())
      .map((t) => t.task)
      .filter((t) => t.userId === userId);
  }
  async findTaskDetailForUser(): Promise<TaskDetailRecord | null> {
    return null;
  }
  async listActiveTasksForPolling(): Promise<Task[]> {
    return [];
  }
  async updateTaskFromPoll(_input: UpdateTaskFromPollInput): Promise<UpdateTaskFromPollResult> {
    throw new Error('Not used');
  }
  async applyTaskAction(_input: ApplyTaskActionInput): Promise<TaskDetailRecord | null> {
    return null;
  }
  async upsertDevicePushToken(
    _userId: string,
    input: RegisterPushTokenInput
  ): Promise<DevicePushToken> {
    return {
      id: randomUUID(),
      userId: _userId,
      token: input.token,
      platform: input.platform,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }
  async deleteDevicePushToken(): Promise<boolean> {
    return false;
  }
  async deletePushTokensByValues(): Promise<void> {}
  async listUserPushTokens(userId: string): Promise<string[]> {
    return this.tokens.get(userId) ?? [];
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
    throw new Error('Unused');
  }
  async exchangeCodeForToken(): Promise<string> {
    throw new Error('Unused');
  }
  async getAuthenticatedUser(): Promise<GitHubUserProfile> {
    throw new Error('Unused');
  }
  async listUserRepos() {
    return [];
  }
  async listRepoBranches() {
    return [];
  }
  async getPullRequestDiff(): Promise<PullRequestDiffPayload> {
    throw new Error('Unused');
  }
  async mergePullRequest(): Promise<MergePullRequestResult> {
    throw new Error('Unused');
  }
  async getCopilotPremiumUsage() {
    return { available: false };
  }
}

async function runPhase11Tests() {
  const jwtSecret = 'phase11_test_jwt_secret_1234567890';
  const encKey = '12345678901234567890123456789012';
  const userId = randomUUID();
  const repoId = randomUUID();

  const store = new InMemoryPhase11DataStore();
  const assistantStore = new InMemoryAssistantStore();
  store.seedRepo({
    id: repoId,
    userId,
    githubRepoId: '101',
    fullName: 'octocat/codie-app',
    defaultBranch: 'main',
    createdAt: new Date().toISOString(),
  });
  store.seedCredential(userId, 'gemini_antigravity', encryptSecret('agy-pro', encKey));
  store.seedPushToken(userId, 'fcm-device-token-1');

  const createdProviderTasks: Array<{ prompt: string; model?: string }> = [];
  const fakeProvider: AgentTaskProvider = {
    id: 'gemini_antigravity',
    async createTask(input) {
      createdProviderTasks.push({ prompt: input.prompt, model: input.model });
      return { providerTaskId: 'agy_from_codie_1' };
    },
    async getTaskStatus() {
      return { status: 'in_progress' };
    },
    async sendFollowup() {},
    async cancelTask() {},
  };

  const sentPushes: PushPayload[] = [];
  const mockPushSender: PushSender = {
    isEnabled: true,
    async sendMulticast(payload): Promise<PushSendResult> {
      sentPushes.push(payload);
      return { successCount: payload.tokens.length, invalidTokens: [] };
    },
  };

  const app = await buildApp({
    store,
    assistantStore,
    githubService: new UnusedGitHubService(),
    getProvider: () => fakeProvider,
    pushSender: mockPushSender,
    enablePoller: false,
    enableReminderScheduler: false,
    assistantLlmResponder: {
      async generateReply(ctx) {
        return {
          content: `Codie custom reply (${ctx.memories.length} memories loaded).`,
          provider: ctx.preferredProvider ?? 'gemini_antigravity',
          model: ctx.preferredModel ?? 'gemini-4-hydrogen-medium',
        };
      },
    },
    config: {
      jwtSecret,
      credentialEncryptionKey: encKey,
    },
  });

  const authToken = await signSessionToken(
    { userId, githubUsername: 'octocat' },
    jwtSecret
  );
  const authHeaders = { authorization: `Bearer ${authToken}` };

  // 1. Memory intent via /assistant/chat + GET/DELETE /memories
  const memoryRes = await app.inject({
    method: 'POST',
    url: '/assistant/chat',
    headers: authHeaders,
    payload: { message: 'Remember that I prefer concise Flutter PR summaries' },
  });
  assert.equal(memoryRes.statusCode, 201);
  const memoryBody = memoryRes.json() as AssistantChatResponse;
  assert.equal(memoryBody.assistantMessage.intent, 'memory');
  assert.ok(memoryBody.createdMemory?.id);
  assert.ok(memoryBody.createdMemory.content.includes('concise Flutter PR summaries'));

  const listMemoriesRes = await app.inject({
    method: 'GET',
    url: '/memories',
    headers: authHeaders,
  });
  assert.equal(listMemoriesRes.statusCode, 200);
  const memoriesPayload = listMemoriesRes.json() as { memories: Memory[] };
  assert.equal(memoriesPayload.memories.length, 1);

  // 2. Reminder intent via /assistant/chat + CRUD /reminders
  const remChatRes = await app.inject({
    method: 'POST',
    url: '/assistant/chat',
    headers: authHeaders,
    payload: { message: 'Remind me in 15 minutes to push sprint demo daily' },
  });
  assert.equal(remChatRes.statusCode, 201);
  const remChatBody = remChatRes.json() as AssistantChatResponse;
  assert.equal(remChatBody.assistantMessage.intent, 'reminder');
  assert.ok(remChatBody.createdReminder?.id);
  assert.equal(remChatBody.createdReminder.recurrenceRule, 'daily');

  const patchRemRes = await app.inject({
    method: 'PATCH',
    url: `/reminders/${remChatBody.createdReminder.id}`,
    headers: authHeaders,
    payload: { snoozeMinutes: 30 },
  });
  assert.equal(patchRemRes.statusCode, 200);
  const snoozed = patchRemRes.json() as Reminder;
  assert.equal(snoozed.status, 'snoozed');

  // 3. Coding intent routes to AgentTaskProvider + creates Task (with optional model override)
  const codeChatRes = await app.inject({
    method: 'POST',
    url: '/assistant/chat',
    headers: authHeaders,
    payload: {
      message: 'Fix login screen dark contrast in codie-app',
      repoId,
      model: 'gemini-4-hydrogen-high',
    },
  });
  assert.equal(codeChatRes.statusCode, 201);
  const codeChatBody = codeChatRes.json() as AssistantChatResponse;
  assert.equal(codeChatBody.assistantMessage.intent, 'coding');
  assert.equal(codeChatBody.createdTask?.providerTaskId, 'agy_from_codie_1');
  assert.equal(createdProviderTasks.length, 1);
  assert.equal(createdProviderTasks[0].model, 'gemini-4-hydrogen-high');

  // 3b. Direct POST /tasks forwards explicit model override
  const directTaskRes = await app.inject({
    method: 'POST',
    url: '/tasks',
    headers: authHeaders,
    payload: {
      repoId,
      prompt: 'Refactor theme tokens',
      provider: 'gemini_antigravity',
      model: 'gemini-4-hydrogen-xhigh',
    },
  });
  assert.equal(directTaskRes.statusCode, 201);
  assert.equal(createdProviderTasks[1].model, 'gemini-4-hydrogen-xhigh');

  // 4. Briefing query returns summary grounded in saved reminder + active task
  const briefingRes = await app.inject({
    method: 'POST',
    url: '/assistant/chat',
    headers: authHeaders,
    payload: { message: 'Give me my briefing' },
  });
  assert.equal(briefingRes.statusCode, 201);
  const briefingBody = briefingRes.json() as AssistantChatResponse;
  assert.equal(briefingBody.assistantMessage.intent, 'chat');
  assert.ok(briefingBody.assistantMessage.content.includes('Codie briefing'));
  assert.ok(briefingBody.assistantMessage.content.includes('octocat/codie-app'));

  // 5. General chat invokes LLM responder with requested provider/model & stamps metadata
  const customChatRes = await app.inject({
    method: 'POST',
    url: '/assistant/chat',
    headers: authHeaders,
    payload: {
      message: 'How are things looking today?',
      provider: 'gemini_antigravity',
      model: 'gemini-4-hydrogen-high',
    },
  });
  assert.equal(customChatRes.statusCode, 201);
  const customChatBody = customChatRes.json() as AssistantChatResponse;
  assert.ok(customChatBody.assistantMessage.content.includes('1 memories loaded'));
  assert.equal(customChatBody.assistantMessage.metadata.provider, 'gemini_antigravity');
  assert.equal(customChatBody.assistantMessage.metadata.model, 'gemini-4-hydrogen-high');

  const historyRes = await app.inject({
    method: 'GET',
    url: '/assistant/messages',
    headers: authHeaders,
  });
  assert.equal(historyRes.statusCode, 200);
  assert.equal((historyRes.json() as { messages: unknown[] }).messages.length, 10);

  // 6. ReminderScheduler dispatches FCM notification for due reminders
  const pastDueReminder = await assistantStore.createReminder(userId, {
    title: 'Join standup call',
    dueAt: new Date(Date.now() - 60_000).toISOString(),
    recurrenceRule: null,
    source: 'manual',
  });
  const pushService = new PushNotificationService(store, mockPushSender);
  const scheduler = new ReminderScheduler({
    assistantStore,
    pushService,
  });
  const dispatched = await scheduler.tick(new Date());
  assert.equal(dispatched, 1);
  assert.equal(sentPushes.length, 1);
  assert.ok(sentPushes[0].title.includes('Join standup call'));

  const notifiedReminder = await assistantStore.findReminderForUser(
    pastDueReminder.id,
    userId
  );
  assert.equal(notifiedReminder?.status, 'notified');

  await app.close();
  console.log('All Phase 11 Codie assistant, memory, and reminder tests passed!');
}

runPhase11Tests().catch((err) => {
  console.error('Phase 11 tests failed:', err);
  process.exit(1);
});
