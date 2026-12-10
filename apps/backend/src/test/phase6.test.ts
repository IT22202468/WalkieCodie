import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AgentTaskProvider } from '@walkie-codie/providers';
import type {
  ConnectRepoInput,
  DevicePushToken,
  ProviderId,
  RegisterPushTokenInput,
  Repo,
  Task,
  TaskEvent,
  TaskStreamMessage,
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
import { signSessionToken } from '../services/jwt.service.js';
import { encryptSecret } from '../utils/crypto.js';

class InMemoryPhase6Store implements DataStore {
  private credentials = new Map<string, string>();
  private tasks = new Map<string, Task>();
  private events = new Map<string, TaskEvent[]>();

  seedCredential(userId: string, provider: ProviderId, encrypted: string): void {
    this.credentials.set(`${userId}:${provider}`, encrypted);
  }

  seedTask(task: Task, initialEvents: TaskEvent[]): void {
    this.tasks.set(task.id, task);
    this.events.set(task.id, initialEvents);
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
  async listUserTasks(): Promise<Task[]> {
    return Array.from(this.tasks.values());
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
    const list = this.events.get(updated.id) ?? [];
    list.push(...newEvents);
    this.events.set(updated.id, list);

    return { task: updated, newEvents };
  }

  async applyTaskAction(input: ApplyTaskActionInput): Promise<TaskDetailRecord | null> {
    const existing = this.tasks.get(input.taskId);
    if (!existing || existing.userId !== input.userId) return null;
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

class MockPhase6Provider implements AgentTaskProvider {
  readonly id = 'github_copilot' as const;
  private calls = 0;

  async createTask(): Promise<{ providerTaskId: string }> {
    return { providerTaskId: '1' };
  }
  async getTaskStatus() {
    this.calls += 1;
    if (this.calls === 1) {
      return { status: 'in_progress' as const };
    }
    return {
      status: 'awaiting_review' as const,
      prUrl: 'https://github.com/octocat/walkie-codie/pull/88',
    };
  }
  async sendFollowup(): Promise<void> {}
  async cancelTask(): Promise<void> {}
}

function createMessageQueue(ws: WebSocket): () => Promise<TaskStreamMessage> {
  const buffered: TaskStreamMessage[] = [];
  const waiters: Array<(msg: TaskStreamMessage) => void> = [];

  ws.addEventListener('message', (evt) => {
    const parsed = JSON.parse(String(evt.data)) as TaskStreamMessage;
    const waiter = waiters.shift();
    if (waiter) {
      waiter(parsed);
    } else {
      buffered.push(parsed);
    }
  });

  return () => {
    const queued = buffered.shift();
    if (queued) {
      return Promise.resolve(queued);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Timed out waiting for WS message')),
        5000
      );
      waiters.push((msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
    });
  };
}

async function runPhase6Tests() {
  const jwtSecret = 'phase6_test_jwt_secret';
  const encryptionKey = 'phase6_test_encryption_key_32_ch';
  const store = new InMemoryPhase6Store();
  const userId = randomUUID();
  const taskId = randomUUID();

  store.seedCredential(
    userId,
    'github_copilot',
    encryptSecret('github_pat_phase6', encryptionKey)
  );
  store.seedTask(
    {
      id: taskId,
      repoId: randomUUID(),
      userId,
      provider: 'github_copilot',
      providerTaskId: 'copilot-ws-1',
      status: 'queued',
      prompt: 'Stream live updates',
      prUrl: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    [
      {
        id: randomUUID(),
        taskId,
        type: 'prompt_submitted',
        payload: { baseBranch: 'main' },
        createdAt: new Date().toISOString(),
      },
    ]
  );

  const mockProvider = new MockPhase6Provider();
  const app = await buildApp({
    store,
    getProvider: () => mockProvider,
    enablePoller: false,
    config: { jwtSecret, credentialEncryptionKey: encryptionKey },
  });

  const address = await app.listen({ port: 0, host: '127.0.0.1' });
  const wsBase = address.replace(/^http/, 'ws');
  const token = await signSessionToken(
    { userId, githubUsername: 'octocat' },
    jwtSecret
  );

  // 1. Unauthenticated WebSocket connection closes with 1008
  const closedCode = await new Promise<number>((resolve, reject) => {
    const badWs = new WebSocket(`${wsBase}/tasks/${taskId}/stream`);
    badWs.addEventListener('close', (evt) => resolve(evt.code), { once: true });
    badWs.addEventListener('error', () => {
      // Wait for close
    });
    setTimeout(() => reject(new Error('Expected unauth WS to close')), 4000);
  });
  assert.equal(closedCode, 1008);

  // 2. Authenticated WebSocket (via auth frame, without query param JWT) receives snapshot + live updates
  const ws = new WebSocket(`${wsBase}/tasks/${taskId}/stream`);
  const nextMessage = createMessageQueue(ws);
  ws.addEventListener(
    'open',
    () => {
      ws.send(JSON.stringify({ type: 'auth', token }));
    },
    { once: true }
  );

  const msg1 = await nextMessage();
  assert.equal(msg1.type, 'snapshot');
  assert.equal(msg1.task.status, 'queued');
  assert.equal(msg1.events.length, 1);

  // Trigger first sync -> poller transitions queued -> in_progress & broadcasts
  await app.inject({
    method: 'POST',
    url: `/tasks/${taskId}/sync`,
    headers: { Authorization: `Bearer ${token}` },
  });

  const msg2 = await nextMessage();
  assert.equal(msg2.type, 'task_update');
  assert.equal(msg2.task.status, 'in_progress');
  assert.equal(msg2.newEvents.length, 1);

  // Trigger second sync -> poller transitions in_progress -> awaiting_review + prUrl
  await app.inject({
    method: 'POST',
    url: `/tasks/${taskId}/sync`,
    headers: { Authorization: `Bearer ${token}` },
  });

  const msg3 = await nextMessage();
  assert.equal(msg3.type, 'task_update');
  assert.equal(msg3.task.status, 'awaiting_review');
  assert.equal(msg3.task.prUrl, 'https://github.com/octocat/walkie-codie/pull/88');
  assert.ok(msg3.newEvents.some((e) => e.type === 'pr_opened'));

  // Trigger follow-up action -> broadcasts live followup event
  await app.inject({
    method: 'POST',
    url: `/tasks/${taskId}/followup`,
    headers: { Authorization: `Bearer ${token}` },
    payload: { prompt: 'Add tests' },
  });

  const msg4 = await nextMessage();
  assert.equal(msg4.type, 'task_update');
  assert.equal(msg4.task.status, 'in_progress');
  assert.equal(msg4.newEvents[0].type, 'followup');

  ws.close();
  await app.close();
  console.log('All Phase 6 WebSocket streaming tests passed!');
}

runPhase6Tests().catch((err) => {
  console.error('Phase 6 tests failed:', err);
  process.exit(1);
});
