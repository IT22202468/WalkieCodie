import {
  and,
  artifacts,
  asc,
  assistantMessages,
  calendarEvents,
  cliRuns,
  desc,
  devicePushTokens,
  eq,
  gte,
  inArray,
  inboxItems,
  lte,
  memories,
  personalFiles,
  reminders,
  repos,
  taskEvents,
  tasks,
  userCredentials,
  users,
  type DbClient,
} from '@walkie-codie/db';
import type { CliRunStore } from '@walkie-codie/providers';
import type {
  Artifact,
  ArtifactKind,
  AssistantIntent,
  AssistantMessage,
  AssistantRole,
  CalendarEvent,
  CliRunRecord,
  ConnectRepoInput,
  CreateMemoryInput,
  CreateReminderInput,
  DevicePushToken,
  InboxChannel,
  InboxItem,
  InboxPriority,
  InboxStatus,
  Memory,
  MemoryCategory,
  PersonalFile,
  PersonalFileCategory,
  ProviderId,
  ProviderUsageCount,
  RegisterPushTokenInput,
  Reminder,
  ReminderSource,
  ReminderStatus,
  Repo,
  StatusUsageCount,
  Task,
  TaskActivityEvent,
  TaskEvent,
  TaskEventType,
  TaskStatus,
  UpdateReminderInput,
  User,
  UserCredentialSummary,
} from '@walkie-codie/shared-types';
import {
  computeSnoozedDueAt,
  type AssistantDataStore,
  type ConnectorProvider,
  type CreateArtifactRecordInput,
  type CreateAssistantMessageInput,
  type CreatePersonalFileRecordInput,
  type UpsertCalendarEventInput,
  type UpsertInboxItemInput,
} from './codie-store.js';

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
  model?: string;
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

function toCliRunDto(row: typeof cliRuns.$inferSelect): CliRunRecord {
  return {
    id: row.id,
    userId: row.userId ?? null,
    provider: row.provider as ProviderId,
    repoFullName: row.repoFullName,
    baseBranch: row.baseBranch,
    branchName: row.branchName,
    repoDir: row.repoDir,
    sessionId: row.sessionId ?? null,
    model: row.model ?? null,
    status: row.status as TaskStatus,
    prUrl: row.prUrl ?? null,
    activityLog: Array.isArray(row.activityLog)
      ? (row.activityLog as TaskActivityEvent[])
      : [],
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toAssistantMessageDto(
  row: typeof assistantMessages.$inferSelect
): AssistantMessage {
  return {
    id: row.id,
    userId: row.userId,
    role: row.role as AssistantRole,
    intent: row.intent as AssistantIntent,
    content: row.content,
    metadata: (row.metadata as Record<string, unknown>) ?? {},
    createdAt: row.createdAt.toISOString(),
  };
}

function toReminderDto(row: typeof reminders.$inferSelect): Reminder {
  return {
    id: row.id,
    userId: row.userId,
    title: row.title,
    notes: row.notes ?? null,
    dueAt: row.dueAt.toISOString(),
    recurrenceRule: row.recurrenceRule ?? null,
    status: row.status as ReminderStatus,
    source: row.source as ReminderSource,
    notifiedAt: row.notifiedAt ? row.notifiedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toMemoryDto(row: typeof memories.$inferSelect): Memory {
  return {
    id: row.id,
    userId: row.userId,
    category: row.category as MemoryCategory,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
  };
}

function toArtifactDto(row: typeof artifacts.$inferSelect): Artifact {
  return {
    id: row.id,
    userId: row.userId,
    kind: row.kind as ArtifactKind,
    title: row.title,
    prompt: row.prompt,
    sourceContent: row.sourceContent,
    renderedSvg: row.renderedSvg ?? null,
    provider: row.provider ?? null,
    model: row.model ?? null,
    linkedRepoId: row.linkedRepoId ?? null,
    exportedPath: row.exportedPath ?? null,
    exportedCommitUrl: row.exportedCommitUrl ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toPersonalFileDto(
  row: typeof personalFiles.$inferSelect
): PersonalFile {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    category: row.category as PersonalFileCategory,
    mimeType: row.mimeType,
    textContent: row.textContent,
    version: row.version,
    updatedBy: (row.updatedBy as 'user' | 'codie') ?? 'user',
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toInboxItemDto(row: typeof inboxItems.$inferSelect): InboxItem {
  return {
    id: row.id,
    userId: row.userId,
    channel: row.channel as InboxChannel,
    externalId: row.externalId,
    sender: row.sender,
    senderEmail: row.senderEmail ?? null,
    subjectOrChat: row.subjectOrChat ?? null,
    snippet: row.snippet ?? null,
    summary: row.summary,
    priority: row.priority as InboxPriority,
    draftSubject: row.draftSubject ?? null,
    draftReply: row.draftReply ?? null,
    status: row.status as InboxStatus,
    receivedAt: row.receivedAt.toISOString(),
    sentAt: row.sentAt ? row.sentAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toCalendarEventDto(row: typeof calendarEvents.$inferSelect): CalendarEvent {
  return {
    id: row.id,
    userId: row.userId,
    externalId: row.externalId,
    title: row.title,
    description: row.description ?? null,
    location: row.location ?? null,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt ? row.endsAt.toISOString() : null,
    allDay: row.allDay,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class DrizzleDataStore
  implements DataStore, CliRunStore, AssistantDataStore
{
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
      .where(
        and(
          eq(userCredentials.userId, userId),
          inArray(userCredentials.provider, [
            'github_copilot',
            'claude_routine',
            'gemini_antigravity',
          ])
        )
      )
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
        ...(input.model ? { model: input.model } : {}),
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

  async saveRun(record: CliRunRecord): Promise<void> {
    const now = new Date();
    await this.db
      .insert(cliRuns)
      .values({
        id: record.id,
        userId: record.userId ?? null,
        provider: record.provider,
        repoFullName: record.repoFullName,
        baseBranch: record.baseBranch,
        branchName: record.branchName,
        repoDir: record.repoDir,
        sessionId: record.sessionId ?? null,
        model: record.model ?? null,
        status: record.status,
        prUrl: record.prUrl ?? null,
        activityLog: record.activityLog ?? [],
        createdAt: record.createdAt ? new Date(record.createdAt) : now,
        updatedAt: record.updatedAt ? new Date(record.updatedAt) : now,
      })
      .onConflictDoUpdate({
        target: cliRuns.id,
        set: {
          userId: record.userId ?? null,
          sessionId: record.sessionId ?? null,
          model: record.model ?? null,
          status: record.status,
          prUrl: record.prUrl ?? null,
          activityLog: record.activityLog ?? [],
          updatedAt: now,
        },
      });
  }

  async getRun(runId: string): Promise<CliRunRecord | null> {
    const [row] = await this.db
      .select()
      .from(cliRuns)
      .where(eq(cliRuns.id, runId))
      .limit(1);

    return row ? toCliRunDto(row) : null;
  }

  async markInterruptedRunsFailed(
    provider: ProviderId,
    message: string
  ): Promise<number> {
    const interrupted = await this.db
      .select()
      .from(cliRuns)
      .where(
        and(
          eq(cliRuns.provider, provider),
          inArray(cliRuns.status, ['queued', 'in_progress'])
        )
      );

    if (interrupted.length === 0) return 0;

    const now = new Date();
    const nowIso = now.toISOString();
    for (const row of interrupted) {
      const prevEvents = Array.isArray(row.activityLog)
        ? (row.activityLog as TaskActivityEvent[])
        : [];
      await this.db
        .update(cliRuns)
        .set({
          status: 'failed',
          activityLog: [
            ...prevEvents,
            {
              id: `${row.id}:reconcile:${Date.now()}`,
              type: 'error',
              message,
              timestamp: nowIso,
            },
          ],
          updatedAt: now,
        })
        .where(eq(cliRuns.id, row.id));
    }

    return interrupted.length;
  }

  async createAssistantMessage(
    input: CreateAssistantMessageInput
  ): Promise<AssistantMessage> {
    const [row] = await this.db
      .insert(assistantMessages)
      .values({
        userId: input.userId,
        role: input.role,
        intent: input.intent,
        content: input.content,
        metadata: input.metadata ?? {},
      })
      .returning();

    return toAssistantMessageDto(row);
  }

  async listAssistantMessages(
    userId: string,
    limit = 50
  ): Promise<AssistantMessage[]> {
    const rows = await this.db
      .select()
      .from(assistantMessages)
      .where(eq(assistantMessages.userId, userId))
      .orderBy(desc(assistantMessages.createdAt))
      .limit(Math.max(1, limit));

    return rows.reverse().map(toAssistantMessageDto);
  }

  async clearAssistantMessages(userId: string): Promise<number> {
    const deleted = await this.db
      .delete(assistantMessages)
      .where(eq(assistantMessages.userId, userId))
      .returning({ id: assistantMessages.id });

    return deleted.length;
  }

  async createReminder(
    userId: string,
    input: CreateReminderInput
  ): Promise<Reminder> {
    const [row] = await this.db
      .insert(reminders)
      .values({
        userId,
        title: input.title,
        notes: input.notes ?? null,
        dueAt: new Date(input.dueAt),
        recurrenceRule: input.recurrenceRule ?? null,
        status: 'pending',
        source: input.source ?? 'manual',
      })
      .returning();

    return toReminderDto(row);
  }

  async listRemindersForUser(
    userId: string,
    status?: ReminderStatus
  ): Promise<Reminder[]> {
    const condition = status
      ? and(eq(reminders.userId, userId), eq(reminders.status, status))
      : eq(reminders.userId, userId);

    const rows = await this.db
      .select()
      .from(reminders)
      .where(condition)
      .orderBy(asc(reminders.dueAt));

    return rows.map(toReminderDto);
  }

  async findReminderForUser(id: string, userId: string): Promise<Reminder | null> {
    const [row] = await this.db
      .select()
      .from(reminders)
      .where(and(eq(reminders.id, id), eq(reminders.userId, userId)))
      .limit(1);

    return row ? toReminderDto(row) : null;
  }

  async updateReminder(
    id: string,
    userId: string,
    input: UpdateReminderInput & { notifiedAt?: Date | null }
  ): Promise<Reminder | null> {
    const now = new Date();
    const snoozedDue =
      input.snoozeMinutes !== undefined
        ? computeSnoozedDueAt(input.snoozeMinutes, now)
        : undefined;

    const [updated] = await this.db
      .update(reminders)
      .set({
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(snoozedDue !== undefined
          ? { dueAt: snoozedDue, status: input.status ?? 'snoozed', notifiedAt: null }
          : input.dueAt !== undefined
            ? { dueAt: new Date(input.dueAt) }
            : {}),
        ...(input.recurrenceRule !== undefined
          ? { recurrenceRule: input.recurrenceRule }
          : {}),
        ...(input.status !== undefined && snoozedDue === undefined
          ? { status: input.status }
          : {}),
        ...(input.notifiedAt !== undefined ? { notifiedAt: input.notifiedAt } : {}),
        updatedAt: now,
      })
      .where(and(eq(reminders.id, id), eq(reminders.userId, userId)))
      .returning();

    return updated ? toReminderDto(updated) : null;
  }

  async deleteReminder(id: string, userId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(reminders)
      .where(and(eq(reminders.id, id), eq(reminders.userId, userId)))
      .returning({ id: reminders.id });

    return deleted.length > 0;
  }

  async listDuePendingReminders(asOf: Date): Promise<Reminder[]> {
    const rows = await this.db
      .select()
      .from(reminders)
      .where(
        and(
          inArray(reminders.status, ['pending', 'snoozed']),
          lte(reminders.dueAt, asOf)
        )
      )
      .orderBy(asc(reminders.dueAt));

    return rows.map(toReminderDto);
  }

  async createMemory(userId: string, input: CreateMemoryInput): Promise<Memory> {
    const [row] = await this.db
      .insert(memories)
      .values({
        userId,
        category: input.category ?? 'preference',
        content: input.content,
      })
      .returning();

    return toMemoryDto(row);
  }

  async listMemoriesForUser(userId: string): Promise<Memory[]> {
    const rows = await this.db
      .select()
      .from(memories)
      .where(eq(memories.userId, userId))
      .orderBy(desc(memories.createdAt));

    return rows.map(toMemoryDto);
  }

  async deleteMemoryForUser(id: string, userId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(memories)
      .where(and(eq(memories.id, id), eq(memories.userId, userId)))
      .returning({ id: memories.id });

    return deleted.length > 0;
  }

  async createArtifact(input: CreateArtifactRecordInput): Promise<Artifact> {
    const [row] = await this.db
      .insert(artifacts)
      .values({
        userId: input.userId,
        kind: input.kind,
        title: input.title,
        prompt: input.prompt,
        sourceContent: input.sourceContent,
        renderedSvg: input.renderedSvg ?? null,
        provider: input.provider ?? null,
        model: input.model ?? null,
        linkedRepoId: input.linkedRepoId ?? null,
      })
      .returning();

    return toArtifactDto(row);
  }

  async listArtifactsForUser(
    userId: string,
    kind?: ArtifactKind
  ): Promise<Artifact[]> {
    const condition = kind
      ? and(eq(artifacts.userId, userId), eq(artifacts.kind, kind))
      : eq(artifacts.userId, userId);

    const rows = await this.db
      .select()
      .from(artifacts)
      .where(condition)
      .orderBy(desc(artifacts.createdAt));

    return rows.map(toArtifactDto);
  }

  async findArtifactForUser(id: string, userId: string): Promise<Artifact | null> {
    const [row] = await this.db
      .select()
      .from(artifacts)
      .where(and(eq(artifacts.id, id), eq(artifacts.userId, userId)))
      .limit(1);

    return row ? toArtifactDto(row) : null;
  }

  async updateArtifactExport(
    id: string,
    userId: string,
    update: {
      linkedRepoId: string;
      exportedPath: string;
      exportedCommitUrl?: string | null;
    }
  ): Promise<Artifact | null> {
    const [updated] = await this.db
      .update(artifacts)
      .set({
        linkedRepoId: update.linkedRepoId,
        exportedPath: update.exportedPath,
        exportedCommitUrl: update.exportedCommitUrl ?? null,
        updatedAt: new Date(),
      })
      .where(and(eq(artifacts.id, id), eq(artifacts.userId, userId)))
      .returning();

    return updated ? toArtifactDto(updated) : null;
  }

  async deleteArtifactForUser(id: string, userId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(artifacts)
      .where(and(eq(artifacts.id, id), eq(artifacts.userId, userId)))
      .returning({ id: artifacts.id });

    return deleted.length > 0;
  }

  async createPersonalFile(
    input: CreatePersonalFileRecordInput
  ): Promise<PersonalFile> {
    const [row] = await this.db
      .insert(personalFiles)
      .values({
        userId: input.userId,
        name: input.name,
        category: input.category,
        mimeType: input.mimeType,
        textContent: input.textContent,
        version: 1,
        updatedBy: input.updatedBy ?? 'user',
      })
      .returning();

    return toPersonalFileDto(row);
  }

  async listPersonalFilesForUser(
    userId: string,
    category?: PersonalFileCategory
  ): Promise<PersonalFile[]> {
    const condition = category
      ? and(eq(personalFiles.userId, userId), eq(personalFiles.category, category))
      : eq(personalFiles.userId, userId);

    const rows = await this.db
      .select()
      .from(personalFiles)
      .where(condition)
      .orderBy(desc(personalFiles.updatedAt));

    return rows.map(toPersonalFileDto);
  }

  async findPersonalFileForUser(
    id: string,
    userId: string
  ): Promise<PersonalFile | null> {
    const [row] = await this.db
      .select()
      .from(personalFiles)
      .where(and(eq(personalFiles.id, id), eq(personalFiles.userId, userId)))
      .limit(1);

    return row ? toPersonalFileDto(row) : null;
  }

  async updatePersonalFile(
    id: string,
    userId: string,
    update: {
      name?: string;
      category?: PersonalFileCategory;
      textContent?: string;
      updatedBy?: 'user' | 'codie';
    }
  ): Promise<PersonalFile | null> {
    const existing = await this.findPersonalFileForUser(id, userId);
    if (!existing) return null;

    const [updated] = await this.db
      .update(personalFiles)
      .set({
        ...(update.name !== undefined ? { name: update.name } : {}),
        ...(update.category !== undefined ? { category: update.category } : {}),
        ...(update.textContent !== undefined ? { textContent: update.textContent } : {}),
        updatedBy: update.updatedBy ?? 'user',
        version: existing.version + 1,
        updatedAt: new Date(),
      })
      .where(and(eq(personalFiles.id, id), eq(personalFiles.userId, userId)))
      .returning();

    return updated ? toPersonalFileDto(updated) : null;
  }

  async deletePersonalFileForUser(id: string, userId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(personalFiles)
      .where(and(eq(personalFiles.id, id), eq(personalFiles.userId, userId)))
      .returning({ id: personalFiles.id });

    return deleted.length > 0;
  }

  async upsertConnectorSecret(
    userId: string,
    provider: ConnectorProvider,
    encryptedSecret: string
  ): Promise<void> {
    const [existing] = await this.db
      .select({ id: userCredentials.id })
      .from(userCredentials)
      .where(and(eq(userCredentials.userId, userId), eq(userCredentials.provider, provider)))
      .limit(1);

    if (existing) {
      await this.db
        .update(userCredentials)
        .set({ encryptedSecret })
        .where(eq(userCredentials.id, existing.id));
      return;
    }

    await this.db.insert(userCredentials).values({
      userId,
      provider,
      encryptedSecret,
    });
  }

  async getEncryptedConnectorSecret(
    userId: string,
    provider: ConnectorProvider
  ): Promise<string | null> {
    const [row] = await this.db
      .select({ encryptedSecret: userCredentials.encryptedSecret })
      .from(userCredentials)
      .where(and(eq(userCredentials.userId, userId), eq(userCredentials.provider, provider)))
      .limit(1);

    return row?.encryptedSecret ?? null;
  }

  async deleteConnectorSecret(
    userId: string,
    provider: ConnectorProvider
  ): Promise<boolean> {
    const deleted = await this.db
      .delete(userCredentials)
      .where(and(eq(userCredentials.userId, userId), eq(userCredentials.provider, provider)))
      .returning({ id: userCredentials.id });

    return deleted.length > 0;
  }

  async upsertInboxItem(input: UpsertInboxItemInput): Promise<InboxItem> {
    const [existing] = await this.db
      .select()
      .from(inboxItems)
      .where(
        and(
          eq(inboxItems.userId, input.userId),
          eq(inboxItems.channel, input.channel),
          eq(inboxItems.externalId, input.externalId)
        )
      )
      .limit(1);

    if (existing) {
      const [updated] = await this.db
        .update(inboxItems)
        .set({
          sender: input.sender,
          senderEmail: input.senderEmail ?? existing.senderEmail,
          subjectOrChat: input.subjectOrChat ?? existing.subjectOrChat,
          snippet: input.snippet ?? existing.snippet,
          summary: input.summary,
          priority: input.priority,
          ...(input.draftSubject !== undefined ? { draftSubject: input.draftSubject } : {}),
          ...(input.draftReply !== undefined ? { draftReply: input.draftReply } : {}),
          ...(input.status !== undefined && existing.status !== 'sent'
            ? { status: input.status }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(inboxItems.id, existing.id))
        .returning();

      return toInboxItemDto(updated);
    }

    const [created] = await this.db
      .insert(inboxItems)
      .values({
        userId: input.userId,
        channel: input.channel,
        externalId: input.externalId,
        sender: input.sender,
        senderEmail: input.senderEmail ?? null,
        subjectOrChat: input.subjectOrChat ?? null,
        snippet: input.snippet ?? null,
        summary: input.summary,
        priority: input.priority,
        draftSubject: input.draftSubject ?? null,
        draftReply: input.draftReply ?? null,
        status: input.status ?? (input.draftReply ? 'drafted' : 'unread'),
        receivedAt: input.receivedAt ?? new Date(),
      })
      .returning();

    return toInboxItemDto(created);
  }

  async listInboxItemsForUser(userId: string, limit = 50): Promise<InboxItem[]> {
    const rows = await this.db
      .select()
      .from(inboxItems)
      .where(eq(inboxItems.userId, userId))
      .orderBy(desc(inboxItems.receivedAt))
      .limit(limit);

    return rows.map(toInboxItemDto);
  }

  async findInboxItemForUser(id: string, userId: string): Promise<InboxItem | null> {
    const [row] = await this.db
      .select()
      .from(inboxItems)
      .where(and(eq(inboxItems.id, id), eq(inboxItems.userId, userId)))
      .limit(1);

    return row ? toInboxItemDto(row) : null;
  }

  async updateInboxItem(
    id: string,
    userId: string,
    update: {
      draftSubject?: string | null;
      draftReply?: string | null;
      status?: InboxStatus;
      sentAt?: Date | null;
    }
  ): Promise<InboxItem | null> {
    const [updated] = await this.db
      .update(inboxItems)
      .set({
        ...(update.draftSubject !== undefined ? { draftSubject: update.draftSubject } : {}),
        ...(update.draftReply !== undefined ? { draftReply: update.draftReply } : {}),
        ...(update.status !== undefined ? { status: update.status } : {}),
        ...(update.sentAt !== undefined ? { sentAt: update.sentAt } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(inboxItems.id, id), eq(inboxItems.userId, userId)))
      .returning();

    return updated ? toInboxItemDto(updated) : null;
  }

  async upsertCalendarEvents(
    userId: string,
    events: UpsertCalendarEventInput[]
  ): Promise<CalendarEvent[]> {
    const results: CalendarEvent[] = [];
    for (const ev of events) {
      const [existing] = await this.db
        .select({ id: calendarEvents.id })
        .from(calendarEvents)
        .where(
          and(
            eq(calendarEvents.userId, userId),
            eq(calendarEvents.externalId, ev.externalId)
          )
        )
        .limit(1);

      if (existing) {
        const [updated] = await this.db
          .update(calendarEvents)
          .set({
            title: ev.title,
            description: ev.description ?? null,
            location: ev.location ?? null,
            startsAt: ev.startsAt,
            endsAt: ev.endsAt ?? null,
            allDay: ev.allDay ?? false,
            updatedAt: new Date(),
          })
          .where(eq(calendarEvents.id, existing.id))
          .returning();
        results.push(toCalendarEventDto(updated));
      } else {
        const [inserted] = await this.db
          .insert(calendarEvents)
          .values({
            userId,
            externalId: ev.externalId,
            title: ev.title,
            description: ev.description ?? null,
            location: ev.location ?? null,
            startsAt: ev.startsAt,
            endsAt: ev.endsAt ?? null,
            allDay: ev.allDay ?? false,
          })
          .returning();
        results.push(toCalendarEventDto(inserted));
      }
    }

    return results.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }

  async listCalendarEventsForUser(
    userId: string,
    fromDate?: Date
  ): Promise<CalendarEvent[]> {
    const rows = await this.db
      .select()
      .from(calendarEvents)
      .where(
        fromDate
          ? and(
              eq(calendarEvents.userId, userId),
              gte(calendarEvents.startsAt, fromDate)
            )
          : eq(calendarEvents.userId, userId)
      )
      .orderBy(asc(calendarEvents.startsAt));

    return rows.map(toCalendarEventDto);
  }

  async deleteCalendarEventsForUser(userId: string): Promise<number> {
    const deleted = await this.db
      .delete(calendarEvents)
      .where(eq(calendarEvents.userId, userId))
      .returning({ id: calendarEvents.id });
    return deleted.length;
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
