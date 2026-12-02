import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type {
  AgentTaskProvider,
  CreateTaskInput as ProviderCreateTaskInput,
  TaskStatusResult,
} from '@walkie-codie/providers';
import type {
  ConnectRepoInput,
  DevicePushToken,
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
  CreateTaskRecordInput,
  DataStore,
  LocalUsageMetrics,
  TaskDetailRecord,
  UpdateTaskFromPollInput,
  UpdateTaskFromPollResult,
  UpsertGitHubUserInput,
} from '../services/data-store.js';
import { signSessionToken } from '../services/jwt.service.js';
import { TaskPoller } from '../services/task-poller.service.js';
import { encryptSecret } from '../utils/crypto.js';

class InMemoryPhase3Store implements DataStore {
  private repos = new Map<string, Repo>();
  private credentials = new Map<string, string>();
  private tasks = new Map<string, Task>();
  private events = new Map<string, TaskEvent[]>();

  seedRepo(repo: Repo): void {
    this.repos.set(repo.id, repo);
  }

  seedCredential(userId: string, provider: ProviderId, encrypted: string): void {
    this.credentials.set(`${userId}:${provider}`, encrypted);
  }

  async upsertGitHubUser(_input: UpsertGitHubUserInput): Promise<User> {
    throw new Error('Not used');
  }
  async findUserById(_userId: string): Promise<User | null> {
    return null;
  }
  async getEncryptedGithubToken(_userId: string): Promise<string | null> {
    return null;
  }
  async listConnectedRepos(userId: string): Promise<Repo[]> {
    return Array.from(this.repos.values()).filter((r) => r.userId === userId);
  }
  async findRepoByIdForUser(repoId: string, userId: string): Promise<Repo | null> {
    const repo = this.repos.get(repoId);
    return repo && repo.userId === userId ? repo : null;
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
    this.tasks.set(task.id, task);
    this.events.set(task.id, [
      {
        id: randomUUID(),
        taskId: task.id,
        type: 'prompt_submitted',
        payload: {
          prompt: input.prompt,
          provider: input.provider,
          baseBranch: input.baseBranch,
          providerTaskId: input.providerTaskId,
        },
        createdAt: now,
      },
    ]);
    return task;
  }

  async listUserTasks(userId: string): Promise<Task[]> {
    return Array.from(this.tasks.values()).filter((t) => t.userId === userId);
  }

  async findTaskDetailForUser(
    taskId: string,
    userId: string
  ): Promise<TaskDetailRecord | null> {
    const task = this.tasks.get(taskId);
    if (!task || task.userId !== userId) {
      return null;
    }
    return {
      task,
      events: this.events.get(taskId) ?? [],
    };
  }

  async listActiveTasksForPolling(): Promise<Task[]> {
    return Array.from(this.tasks.values()).filter(
      (t) => t.status === 'queued' || t.status === 'in_progress'
    );
  }

  async updateTaskFromPoll(
    input: UpdateTaskFromPollInput
  ): Promise<UpdateTaskFromPollResult> {
    const existing = this.tasks.get(input.taskId);
    if (!existing) {
      throw new Error('Task not found');
    }
    const updated: Task = {
      ...existing,
      status: input.status,
      prUrl: input.prUrl !== undefined ? input.prUrl : existing.prUrl,
      updatedAt: new Date().toISOString(),
    };
    this.tasks.set(updated.id, updated);

    const insertedEvents: TaskEvent[] = [];
    if (input.events && input.events.length > 0) {
      const list = this.events.get(updated.id) ?? [];
      for (const evt of input.events) {
        const created: TaskEvent = {
          id: randomUUID(),
          taskId: updated.id,
          type: evt.type,
          payload: evt.payload,
          createdAt: new Date().toISOString(),
        };
        list.push(created);
        insertedEvents.push(created);
      }
      this.events.set(updated.id, list);
    }

    return { task: updated, newEvents: insertedEvents };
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

class MockAgentTaskProvider implements AgentTaskProvider {
  readonly id = 'github_copilot' as const;
  private pollStage = 0;
  public lastCreatedInput: ProviderCreateTaskInput | null = null;

  async createTask(input: ProviderCreateTaskInput): Promise<{ providerTaskId: string }> {
    this.lastCreatedInput = input;
    return { providerTaskId: 'copilot-task-999' };
  }

  async getTaskStatus(
    _providerTaskId: string,
    _creds: ProviderCredentials
  ): Promise<TaskStatusResult> {
    this.pollStage += 1;
    if (this.pollStage === 1) {
      return {
        status: 'in_progress',
        activityLog: [
          {
            id: '1',
            type: 'status_change',
            message: 'Working on repository',
            timestamp: new Date().toISOString(),
          },
        ],
      };
    }
    return {
      status: 'awaiting_review',
      prUrl: 'https://github.com/octocat/walkie-codie/pull/77',
      activityLog: [
        {
          id: '2',
          type: 'status_change',
          message: 'Opened PR for review',
          timestamp: new Date().toISOString(),
        },
      ],
    };
  }

  async sendFollowup(): Promise<void> {}
  async cancelTask(): Promise<void> {}
}

async function runPhase3Tests() {
  const jwtSecret = 'phase3_test_jwt_secret';
  const encryptionKey = 'phase3_test_encryption_key_32_ch';
  const store = new InMemoryPhase3Store();
  const mockProvider = new MockAgentTaskProvider();

  const userId = randomUUID();
  const otherUserId = randomUUID();
  const repoId = randomUUID();

  store.seedRepo({
    id: repoId,
    userId,
    githubRepoId: '991',
    fullName: 'octocat/walkie-codie',
    defaultBranch: 'main',
    createdAt: new Date().toISOString(),
  });

  const app = await buildApp({
    store,
    getProvider: () => mockProvider,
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

  // 1. Unauthenticated /tasks rejected
  const unauthTasks = await app.inject({ method: 'GET', url: '/tasks' });
  assert.equal(unauthTasks.statusCode, 401);

  // 2. Reject task creation when repo not connected
  const missingRepo = await app.inject({
    method: 'POST',
    url: '/tasks',
    headers: { Authorization: `Bearer ${token}` },
    payload: {
      repoId: randomUUID(),
      prompt: 'Fix tests',
      provider: 'github_copilot',
    },
  });
  assert.equal(missingRepo.statusCode, 404);

  // 3. Reject task creation when provider PAT is not connected yet
  const missingCred = await app.inject({
    method: 'POST',
    url: '/tasks',
    headers: { Authorization: `Bearer ${token}` },
    payload: {
      repoId,
      prompt: 'Fix tests',
      provider: 'github_copilot',
    },
  });
  assert.equal(missingCred.statusCode, 400);

  // Seed encrypted Copilot PAT
  store.seedCredential(
    userId,
    'github_copilot',
    encryptSecret('github_pat_secret_for_phase3', encryptionKey)
  );

  // 4. Create task happy path
  const createResp = await app.inject({
    method: 'POST',
    url: '/tasks',
    headers: { Authorization: `Bearer ${token}` },
    payload: {
      repoId,
      prompt: 'Add unit tests for auth middleware',
      provider: 'github_copilot',
    },
  });
  assert.equal(createResp.statusCode, 201);
  const createdTask = createResp.json() as Task;
  assert.equal(createdTask.status, 'queued');
  assert.equal(createdTask.providerTaskId, 'copilot-task-999');
  assert.equal(createdTask.repoFullName, 'octocat/walkie-codie');
  assert.equal(mockProvider.lastCreatedInput?.baseBranch, 'main');
  assert.equal(
    mockProvider.lastCreatedInput?.userCredentials.token,
    'github_pat_secret_for_phase3'
  );

  // 5. List tasks
  const listResp = await app.inject({
    method: 'GET',
    url: '/tasks',
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(listResp.statusCode, 200);
  assert.equal(listResp.json().tasks.length, 1);

  // 6. Enforce user ownership on GET /tasks/:id
  const otherDetailResp = await app.inject({
    method: 'GET',
    url: `/tasks/${createdTask.id}`,
    headers: { Authorization: `Bearer ${otherToken}` },
  });
  assert.equal(otherDetailResp.statusCode, 404);

  // 7. TaskPoller detects status changes & PR opening
  const poller = new TaskPoller({
    store,
    getProvider: () => mockProvider,
    credentialEncryptionKey: encryptionKey,
  });

  const updated1 = await poller.pollOnce();
  assert.equal(updated1, 1);

  const detail1 = await app.inject({
    method: 'GET',
    url: `/tasks/${createdTask.id}`,
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(detail1.json().task.status, 'in_progress');
  assert.equal(detail1.json().events.length, 2); // prompt_submitted + status_change

  // 8. Manual sync / second poll transitions to awaiting_review + pr_opened
  const syncResp = await app.inject({
    method: 'POST',
    url: `/tasks/${createdTask.id}/sync`,
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(syncResp.statusCode, 200);
  const syncBody = syncResp.json() as TaskDetailRecord;
  assert.equal(syncBody.task.status, 'awaiting_review');
  assert.equal(syncBody.task.prUrl, 'https://github.com/octocat/walkie-codie/pull/77');
  assert.equal(syncBody.events.length, 4); // + pr_opened + status_change
  assert.equal(syncBody.events[2].type, 'pr_opened');

  // 9. Active tasks list no longer includes awaiting_review task
  const updated3 = await poller.pollOnce();
  assert.equal(updated3, 0);

  await app.close();
  console.log('All Phase 3 backend & poller tests passed!');
}

runPhase3Tests().catch((err) => {
  console.error('Phase 3 tests failed:', err);
  process.exit(1);
});
