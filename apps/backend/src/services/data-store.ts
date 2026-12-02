import {
  and,
  asc,
  desc,
  devicePushTokens,
  eq,
  inArray,
  repos,
  taskEvents,
  tasks,
  userCredentials,
  users,
  type DbClient,
} from '@walkie-codie/db';
import type {
  ConnectRepoInput,
  DevicePushToken,
  ProviderId,
  ProviderUsageCount,
  RegisterPushTokenInput,
  Repo,
  StatusUsageCount,
  Task,
  TaskEvent,
  TaskEventType,
  TaskStatus,
  User,
  UserCredentialSummary,
} from '@walkie-codie/shared-types';

export interface UpsertGitHubUserInput {
  githubUserId: bigint;
  githubUsername: string;
  avatarUrl: string | null;
  encryptedGithubToken: string;
}

export interface CreateTaskRecordInput {
  repoId: string;
  userId: string;
  provider: ProviderId;
  providerTaskId: string;
  status: TaskStatus;
  prompt: string;
  baseBranch: string;
  repoFullName?: string;
}

export interface UpdateTaskFromPollInput {
  taskId: string;
  status: TaskStatus;
  prUrl?: string | null;
  events?: Array<{
    type: TaskEventType;
    payload: Record<string, unknown>;
  }>;
}

export interface TaskDetailRecord {
  task: Task;
  events: TaskEvent[];
}

export interface ApplyTaskActionInput {
  taskId: string;
  userId: string;
  status: TaskStatus;
  prompt?: string;
  eventType: TaskEventType;
  eventPayload: Record<string, unknown>;
}

export interface UpdateTaskFromPollResult {
  task: Task;
  newEvents: TaskEvent[];
}

export interface LocalUsageMetrics {
  totalTasks: number;
  tasksThisMonth: number;
  tasksLast30Days: number;
  byStatus: StatusUsageCount[];
  byProvider: ProviderUsageCount[];
}

export interface DataStore {
  upsertGitHubUser(input: UpsertGitHubUserInput): Promise<User>;
  findUserById(userId: string): Promise<User | null>;
  getEncryptedGithubToken(userId: string): Promise<string | null>;
  listConnectedRepos(userId: string): Promise<Repo[]>;
  findRepoByIdForUser(repoId: string, userId: string): Promise<Repo | null>;
  upsertConnectedRepo(userId: string, input: ConnectRepoInput): Promise<Repo>;
  listUserCredentials(userId: string): Promise<UserCredentialSummary[]>;
  upsertUserCredential(
    userId: string,
    provider: ProviderId,
    encryptedSecret: string
  ): Promise<UserCredentialSummary>;
  getEncryptedUserCredential(userId: string, provider: ProviderId): Promise<string | null>;
  deleteUserCredential(userId: string, provider: ProviderId): Promise<boolean>;
  createTaskWithEvent(input: CreateTaskRecordInput): Promise<Task>;
  listUserTasks(userId: string): Promise<Task[]>;
  findTaskDetailForUser(taskId: string, userId: string): Promise<TaskDetailRecord | null>;
  listActiveTasksForPolling(): Promise<Task[]>;
  updateTaskFromPoll(input: UpdateTaskFromPollInput): Promise<UpdateTaskFromPollResult>;
  applyTaskAction(input: ApplyTaskActionInput): Promise<TaskDetailRecord | null>;
  upsertDevicePushToken(
    userId: string,
    input: RegisterPushTokenInput
  ): Promise<DevicePushToken>;
  deleteDevicePushToken(userId: string, token: string): Promise<boolean>;
  deletePushTokensByValues(tokens: string[]): Promise<void>;
  listUserPushTokens(userId: string): Promise<string[]>;
  getUserUsageMetrics(userId: string): Promise<LocalUsageMetrics>;
}

function toUserDto(row: typeof users.$inferSelect): User {
  return {
    id: row.id,
    githubUserId: row.githubUserId.toString(),
    githubUsername: row.githubUsername,
    avatarUrl: row.avatarUrl,
    createdAt: row.createdAt.toISOString(),
  };
}

function toRepoDto(row: typeof repos.$inferSelect): Repo {
  return {
    id: row.id,
    userId: row.userId,
    githubRepoId: row.githubRepoId.toString(),
    fullName: row.fullName,
    defaultBranch: row.defaultBranch,
    createdAt: row.createdAt.toISOString(),
  };
}

function toTaskDto(row: typeof tasks.$inferSelect, repoFullName?: string): Task {
  return {
    id: row.id,
    repoId: row.repoId,
    userId: row.userId,
    provider: row.provider as ProviderId,
    providerTaskId: row.providerTaskId,
    status: row.status as TaskStatus,
    prompt: row.prompt,
    prUrl: row.prUrl,
    ...(repoFullName ? { repoFullName } : {}),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toTaskEventDto(row: typeof taskEvents.$inferSelect): TaskEvent {
  return {
    id: row.id,
    taskId: row.taskId,
    type: row.type as TaskEventType,
    payload: (row.payload as Record<string, unknown>) ?? {},
    createdAt: row.createdAt.toISOString(),
  };
}

export class DrizzleDataStore implements DataStore {
  constructor(private readonly db: DbClient) {}

  async upsertGitHubUser(input: UpsertGitHubUserInput): Promise<User> {
    const [row] = await this.db
      .insert(users)
      .values({
        githubUserId: input.githubUserId,
        githubUsername: input.githubUsername,
        avatarUrl: input.avatarUrl,
        encryptedGithubToken: input.encryptedGithubToken,
      })
      .onConflictDoUpdate({
        target: users.githubUserId,
        set: {
          githubUsername: input.githubUsername,
          avatarUrl: input.avatarUrl,
          encryptedGithubToken: input.encryptedGithubToken,
        },
      })
      .returning();

    return toUserDto(row);
  }

  async findUserById(userId: string): Promise<User | null> {
    const [row] = await this.db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    return row ? toUserDto(row) : null;
  }

  async getEncryptedGithubToken(userId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ encryptedGithubToken: users.encryptedGithubToken })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    return row?.encryptedGithubToken ?? null;
  }

  async listConnectedRepos(userId: string): Promise<Repo[]> {
    const rows = await this.db
      .select()
      .from(repos)
      .where(eq(repos.userId, userId))
      .orderBy(desc(repos.createdAt));

    return rows.map(toRepoDto);
  }

  async upsertConnectedRepo(userId: string, input: ConnectRepoInput): Promise<Repo> {
    const githubRepoId = BigInt(input.githubRepoId);
    const [existing] = await this.db
      .select()
      .from(repos)
      .where(and(eq(repos.githubRepoId, githubRepoId), eq(repos.userId, userId)))
      .limit(1);

    if (existing) {
      const [updated] = await this.db
        .update(repos)
        .set({
          fullName: input.fullName,
          defaultBranch: input.defaultBranch,
        })
        .where(eq(repos.id, existing.id))
        .returning();
      return toRepoDto(updated);
    }

    const [inserted] = await this.db
      .insert(repos)
      .values({
        userId,
        githubRepoId,
        fullName: input.fullName,
        defaultBranch: input.defaultBranch,
      })
      .onConflictDoUpdate({
        target: repos.githubRepoId,
        set: {
          userId,
          fullName: input.fullName,
          defaultBranch: input.defaultBranch,
        },
      })
      .returning();

    return toRepoDto(inserted);
  }

  async listUserCredentials(userId: string): Promise<UserCredentialSummary[]> {
    const rows = await this.db
      .select({
        id: userCredentials.id,
        provider: userCredentials.provider,
        createdAt: userCredentials.createdAt,
      })
      .from(userCredentials)
      .where(eq(userCredentials.userId, userId))
      .orderBy(desc(userCredentials.createdAt));

    return rows.map((row) => ({
      id: row.id,
      provider: row.provider as ProviderId,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async upsertUserCredential(
    userId: string,
    provider: ProviderId,
    encryptedSecret: string
  ): Promise<UserCredentialSummary> {
    const [existing] = await this.db
      .select({ id: userCredentials.id })
      .from(userCredentials)
      .where(and(eq(userCredentials.userId, userId), eq(userCredentials.provider, provider)))
      .limit(1);

    if (existing) {
      const [updated] = await this.db
        .update(userCredentials)
        .set({ encryptedSecret })
        .where(eq(userCredentials.id, existing.id))
        .returning({
          id: userCredentials.id,
          provider: userCredentials.provider,
          createdAt: userCredentials.createdAt,
        });

      return {
        id: updated.id,
        provider: updated.provider as ProviderId,
        createdAt: updated.createdAt.toISOString(),
      };
    }

    const [inserted] = await this.db
      .insert(userCredentials)
      .values({
        userId,
        provider,
        encryptedSecret,
      })
      .returning({
        id: userCredentials.id,
        provider: userCredentials.provider,
        createdAt: userCredentials.createdAt,
      });

    return {
      id: inserted.id,
      provider: inserted.provider as ProviderId,
      createdAt: inserted.createdAt.toISOString(),
    };
  }

  async getEncryptedUserCredential(
    userId: string,
    provider: ProviderId
  ): Promise<string | null> {
    const [row] = await this.db
      .select({ encryptedSecret: userCredentials.encryptedSecret })
      .from(userCredentials)
      .where(and(eq(userCredentials.userId, userId), eq(userCredentials.provider, provider)))
      .limit(1);

    return row?.encryptedSecret ?? null;
  }

  async deleteUserCredential(userId: string, provider: ProviderId): Promise<boolean> {
    const deleted = await this.db
      .delete(userCredentials)
      .where(and(eq(userCredentials.userId, userId), eq(userCredentials.provider, provider)))
      .returning({ id: userCredentials.id });

    return deleted.length > 0;
  }

  async findRepoByIdForUser(repoId: string, userId: string): Promise<Repo | null> {
    const [row] = await this.db
      .select()
      .from(repos)
      .where(and(eq(repos.id, repoId), eq(repos.userId, userId)))
      .limit(1);

    return row ? toRepoDto(row) : null;
  }

  async createTaskWithEvent(input: CreateTaskRecordInput): Promise<Task> {
    const [created] = await this.db
      .insert(tasks)
      .values({
        repoId: input.repoId,
        userId: input.userId,
        provider: input.provider,
        providerTaskId: input.providerTaskId,
        status: input.status,
        prompt: input.prompt,
      })
      .returning();

    await this.db.insert(taskEvents).values({
      taskId: created.id,
      type: 'prompt_submitted',
      payload: {
        prompt: input.prompt,
        provider: input.provider,
        baseBranch: input.baseBranch,
        providerTaskId: input.providerTaskId,
      },
    });

    return toTaskDto(created, input.repoFullName);
  }

  async listUserTasks(userId: string): Promise<Task[]> {
    const rows = await this.db
      .select({
        task: tasks,
        repoFullName: repos.fullName,
      })
      .from(tasks)
      .leftJoin(repos, eq(tasks.repoId, repos.id))
      .where(eq(tasks.userId, userId))
      .orderBy(desc(tasks.updatedAt));

    return rows.map((row) => toTaskDto(row.task, row.repoFullName ?? undefined));
  }

  async findTaskDetailForUser(
    taskId: string,
    userId: string
  ): Promise<TaskDetailRecord | null> {
    const [row] = await this.db
      .select({
        task: tasks,
        repoFullName: repos.fullName,
      })
      .from(tasks)
      .leftJoin(repos, eq(tasks.repoId, repos.id))
      .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
      .limit(1);

    if (!row) {
      return null;
    }

    const eventRows = await this.db
      .select()
      .from(taskEvents)
      .where(eq(taskEvents.taskId, taskId))
      .orderBy(asc(taskEvents.createdAt));

    return {
      task: toTaskDto(row.task, row.repoFullName ?? undefined),
      events: eventRows.map(toTaskEventDto),
    };
  }

  async listActiveTasksForPolling(): Promise<Task[]> {
    const rows = await this.db
      .select()
      .from(tasks)
      .where(inArray(tasks.status, ['queued', 'in_progress']))
      .orderBy(asc(tasks.updatedAt));

    return rows.map((row) => toTaskDto(row));
  }

  async updateTaskFromPoll(
    input: UpdateTaskFromPollInput
  ): Promise<UpdateTaskFromPollResult> {
    const [updated] = await this.db
      .update(tasks)
      .set({
        status: input.status,
        ...(input.prUrl !== undefined ? { prUrl: input.prUrl } : {}),
        updatedAt: new Date(),
      })
      .where(eq(tasks.id, input.taskId))
      .returning();

    let insertedEvents: TaskEvent[] = [];
    if (input.events && input.events.length > 0) {
      const eventRows = await this.db
        .insert(taskEvents)
        .values(
          input.events.map((evt) => ({
            taskId: input.taskId,
            type: evt.type,
            payload: evt.payload,
          }))
        )
        .returning();
      insertedEvents = eventRows.map(toTaskEventDto);
    }

    const [repoRow] = await this.db
      .select({ fullName: repos.fullName })
      .from(repos)
      .where(eq(repos.id, updated.repoId))
      .limit(1);

    return {
      task: toTaskDto(updated, repoRow?.fullName),
      newEvents: insertedEvents,
    };
  }

  async applyTaskAction(input: ApplyTaskActionInput): Promise<TaskDetailRecord | null> {
    const existing = await this.findTaskDetailForUser(input.taskId, input.userId);
    if (!existing) {
      return null;
    }

    await this.db
      .update(tasks)
      .set({
        status: input.status,
        ...(input.prompt !== undefined ? { prompt: input.prompt } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(tasks.id, input.taskId), eq(tasks.userId, input.userId)));

    await this.db.insert(taskEvents).values({
      taskId: input.taskId,
      type: input.eventType,
      payload: input.eventPayload,
    });

    return this.findTaskDetailForUser(input.taskId, input.userId);
  }

  async upsertDevicePushToken(
    userId: string,
    input: RegisterPushTokenInput
  ): Promise<DevicePushToken> {
    const now = new Date();
    const [row] = await this.db
      .insert(devicePushTokens)
      .values({
        userId,
        token: input.token,
        platform: input.platform,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: devicePushTokens.token,
        set: {
          userId,
          platform: input.platform,
          updatedAt: now,
        },
      })
      .returning();

    return {
      id: row.id,
      userId: row.userId,
      token: row.token,
      platform: row.platform as DevicePushToken['platform'],
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async deleteDevicePushToken(userId: string, token: string): Promise<boolean> {
    const deleted = await this.db
      .delete(devicePushTokens)
      .where(
        and(eq(devicePushTokens.userId, userId), eq(devicePushTokens.token, token))
      )
      .returning({ id: devicePushTokens.id });

    return deleted.length > 0;
  }

  async deletePushTokensByValues(tokens: string[]): Promise<void> {
    if (tokens.length === 0) return;
    await this.db
      .delete(devicePushTokens)
      .where(inArray(devicePushTokens.token, tokens));
  }

  async listUserPushTokens(userId: string): Promise<string[]> {
    const rows = await this.db
      .select({ token: devicePushTokens.token })
      .from(devicePushTokens)
      .where(eq(devicePushTokens.userId, userId));

    return rows.map((r) => r.token);
  }

  async getUserUsageMetrics(userId: string): Promise<LocalUsageMetrics> {
    const rows = await this.db
      .select({
        status: tasks.status,
        provider: tasks.provider,
        createdAt: tasks.createdAt,
      })
      .from(tasks)
      .where(eq(tasks.userId, userId));

    return summarizeUsageRows(rows);
  }
}

export function summarizeUsageRows(
  rows: Array<{ status: string; provider: string; createdAt: Date | string }>
): LocalUsageMetrics {
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  let tasksThisMonth = 0;
  let tasksLast30Days = 0;
  const statusMap = new Map<TaskStatus, number>();
  const providerMap = new Map<ProviderId, number>();

  for (const row of rows) {
    const created =
      row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt);
    if (created >= monthStart) {
      tasksThisMonth += 1;
    }
    if (created >= thirtyDaysAgo) {
      tasksLast30Days += 1;
    }

    const st = row.status as TaskStatus;
    statusMap.set(st, (statusMap.get(st) ?? 0) + 1);

    const prov = row.provider as ProviderId;
    providerMap.set(prov, (providerMap.get(prov) ?? 0) + 1);
  }

  return {
    totalTasks: rows.length,
    tasksThisMonth,
    tasksLast30Days,
    byStatus: Array.from(statusMap.entries()).map(([status, count]) => ({
      status,
      count,
    })),
    byProvider: Array.from(providerMap.entries()).map(([provider, count]) => ({
      provider,
      count,
    })),
  };
}
