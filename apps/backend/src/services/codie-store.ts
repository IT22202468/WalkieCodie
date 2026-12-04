import { randomUUID } from 'node:crypto';
import type { CliRunStore } from '@walkie-codie/providers';
import type {
  Artifact,
  ArtifactKind,
  AssistantIntent,
  AssistantMessage,
  AssistantRole,
  CliRunRecord,
  CreateMemoryInput,
  CreateReminderInput,
  Memory,
  MemoryCategory,
  PersonalFile,
  PersonalFileCategory,
  ProviderId,
  Reminder,
  ReminderSource,
  ReminderStatus,
  UpdateReminderInput,
} from '@walkie-codie/shared-types';

export interface CreateAssistantMessageInput {
  userId: string;
  role: AssistantRole;
  intent: AssistantIntent;
  content: string;
  metadata?: Record<string, unknown>;
}

export interface CreateArtifactRecordInput {
  userId: string;
  kind: ArtifactKind;
  title: string;
  prompt: string;
  sourceContent: string;
  renderedSvg?: string | null;
  provider?: string | null;
  model?: string | null;
  linkedRepoId?: string | null;
}

export interface CreatePersonalFileRecordInput {
  userId: string;
  name: string;
  category: PersonalFileCategory;
  mimeType: string;
  textContent: string;
  updatedBy?: 'user' | 'codie';
}

export interface AssistantDataStore {
  createAssistantMessage(input: CreateAssistantMessageInput): Promise<AssistantMessage>;
  listAssistantMessages(userId: string, limit?: number): Promise<AssistantMessage[]>;
  clearAssistantMessages(userId: string): Promise<number>;
  createReminder(userId: string, input: CreateReminderInput): Promise<Reminder>;
  listRemindersForUser(userId: string, status?: ReminderStatus): Promise<Reminder[]>;
  findReminderForUser(id: string, userId: string): Promise<Reminder | null>;
  updateReminder(
    id: string,
    userId: string,
    input: UpdateReminderInput & { notifiedAt?: Date | null }
  ): Promise<Reminder | null>;
  deleteReminder(id: string, userId: string): Promise<boolean>;
  listDuePendingReminders(asOf: Date): Promise<Reminder[]>;
  createMemory(userId: string, input: CreateMemoryInput): Promise<Memory>;
  listMemoriesForUser(userId: string): Promise<Memory[]>;
  deleteMemoryForUser(id: string, userId: string): Promise<boolean>;
  createArtifact(input: CreateArtifactRecordInput): Promise<Artifact>;
  listArtifactsForUser(userId: string, kind?: ArtifactKind): Promise<Artifact[]>;
  findArtifactForUser(id: string, userId: string): Promise<Artifact | null>;
  updateArtifactExport(
    id: string,
    userId: string,
    update: { linkedRepoId: string; exportedPath: string; exportedCommitUrl?: string | null }
  ): Promise<Artifact | null>;
  deleteArtifactForUser(id: string, userId: string): Promise<boolean>;
  createPersonalFile(input: CreatePersonalFileRecordInput): Promise<PersonalFile>;
  listPersonalFilesForUser(
    userId: string,
    category?: PersonalFileCategory
  ): Promise<PersonalFile[]>;
  findPersonalFileForUser(id: string, userId: string): Promise<PersonalFile | null>;
  updatePersonalFile(
    id: string,
    userId: string,
    update: {
      name?: string;
      category?: PersonalFileCategory;
      textContent?: string;
      updatedBy?: 'user' | 'codie';
    }
  ): Promise<PersonalFile | null>;
  deletePersonalFileForUser(id: string, userId: string): Promise<boolean>;
}

export function computeSnoozedDueAt(snoozeMinutes: number, from = new Date()): Date {
  return new Date(from.getTime() + snoozeMinutes * 60_000);
}

/**
 * Computes the next occurrence timestamp for simple recurring reminders ('daily' / 'weekly').
 */
export function computeNextRecurringDueAt(
  currentDueAt: Date | string,
  recurrenceRule?: string | null
): Date | null {
  if (!recurrenceRule) return null;
  const normalized = recurrenceRule.trim().toLowerCase();
  const base = currentDueAt instanceof Date ? currentDueAt : new Date(currentDueAt);
  if (Number.isNaN(base.getTime())) return null;

  if (normalized === 'daily' || normalized === 'every day') {
    return new Date(base.getTime() + 24 * 60 * 60 * 1000);
  }
  if (normalized === 'weekly' || normalized === 'every week') {
    return new Date(base.getTime() + 7 * 24 * 60 * 60 * 1000);
  }
  return null;
}

export function isCliRunStore(candidate: unknown): candidate is CliRunStore {
  return (
    typeof candidate === 'object' &&
    candidate !== null &&
    typeof (candidate as CliRunStore).saveRun === 'function' &&
    typeof (candidate as CliRunStore).getRun === 'function'
  );
}

export function isAssistantDataStore(candidate: unknown): candidate is AssistantDataStore {
  return (
    typeof candidate === 'object' &&
    candidate !== null &&
    typeof (candidate as AssistantDataStore).createAssistantMessage === 'function' &&
    typeof (candidate as AssistantDataStore).createReminder === 'function' &&
    typeof (candidate as AssistantDataStore).createMemory === 'function'
  );
}

/**
 * In-memory CliRunStore useful for unit tests simulating backend restarts with shared DB state.
 */
export class InMemoryCliRunStore implements CliRunStore {
  private readonly runs = new Map<string, CliRunRecord>();

  async saveRun(record: CliRunRecord): Promise<void> {
    this.runs.set(record.id, {
      ...record,
      activityLog: [...(record.activityLog ?? [])],
    });
  }

  async getRun(runId: string): Promise<CliRunRecord | null> {
    const found = this.runs.get(runId);
    if (!found) return null;
    return {
      ...found,
      activityLog: [...(found.activityLog ?? [])],
    };
  }

  async markInterruptedRunsFailed(
    provider: ProviderId,
    message: string
  ): Promise<number> {
    let count = 0;
    const now = new Date().toISOString();
    for (const [id, run] of this.runs.entries()) {
      if (
        run.provider === provider &&
        (run.status === 'queued' || run.status === 'in_progress')
      ) {
        this.runs.set(id, {
          ...run,
          status: 'failed',
          activityLog: [
            ...run.activityLog,
            {
              id: `${id}:interrupted:${Date.now()}`,
              type: 'error',
              message,
              timestamp: now,
            },
          ],
          updatedAt: now,
        });
        count += 1;
      }
    }
    return count;
  }
}

/**
 * In-memory AssistantDataStore for tests and mock-store execution.
 */
export class InMemoryAssistantStore implements AssistantDataStore {
  private readonly messages = new Map<string, AssistantMessage>();
  private readonly reminders = new Map<string, Reminder>();
  private readonly memories = new Map<string, Memory>();
  private readonly artifacts = new Map<string, Artifact>();
  private readonly files = new Map<string, PersonalFile>();

  async createAssistantMessage(
    input: CreateAssistantMessageInput
  ): Promise<AssistantMessage> {
    const msg: AssistantMessage = {
      id: randomUUID(),
      userId: input.userId,
      role: input.role,
      intent: input.intent,
      content: input.content,
      metadata: input.metadata ?? {},
      createdAt: new Date().toISOString(),
    };
    this.messages.set(msg.id, msg);
    return msg;
  }

  async listAssistantMessages(
    userId: string,
    limit = 50
  ): Promise<AssistantMessage[]> {
    const list = Array.from(this.messages.values())
      .filter((m) => m.userId === userId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return limit > 0 ? list.slice(-limit) : list;
  }

  async clearAssistantMessages(userId: string): Promise<number> {
    let deleted = 0;
    for (const [id, msg] of this.messages.entries()) {
      if (msg.userId === userId) {
        this.messages.delete(id);
        deleted += 1;
      }
    }
    return deleted;
  }

  async createReminder(
    userId: string,
    input: CreateReminderInput
  ): Promise<Reminder> {
    const now = new Date().toISOString();
    const reminder: Reminder = {
      id: randomUUID(),
      userId,
      title: input.title,
      notes: input.notes ?? null,
      dueAt: new Date(input.dueAt).toISOString(),
      recurrenceRule: input.recurrenceRule ?? null,
      status: 'pending',
      source: input.source ?? 'manual',
      notifiedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.reminders.set(reminder.id, reminder);
    return reminder;
  }

  async listRemindersForUser(
    userId: string,
    status?: ReminderStatus
  ): Promise<Reminder[]> {
    return Array.from(this.reminders.values())
      .filter((r) => r.userId === userId && (!status || r.status === status))
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  }

  async findReminderForUser(id: string, userId: string): Promise<Reminder | null> {
    const found = this.reminders.get(id);
    return found && found.userId === userId ? found : null;
  }

  async updateReminder(
    id: string,
    userId: string,
    input: UpdateReminderInput & { notifiedAt?: Date | null }
  ): Promise<Reminder | null> {
    const existing = await this.findReminderForUser(id, userId);
    if (!existing) return null;

    const now = new Date();
    const snoozedDue =
      input.snoozeMinutes !== undefined
        ? computeSnoozedDueAt(input.snoozeMinutes, now).toISOString()
        : undefined;

    const updated: Reminder = {
      ...existing,
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      ...(snoozedDue !== undefined
        ? { dueAt: snoozedDue, status: input.status ?? 'snoozed', notifiedAt: null }
        : input.dueAt !== undefined
          ? { dueAt: new Date(input.dueAt).toISOString() }
          : {}),
      ...(input.recurrenceRule !== undefined
        ? { recurrenceRule: input.recurrenceRule }
        : {}),
      ...(input.status !== undefined && snoozedDue === undefined
        ? { status: input.status }
        : {}),
      ...(input.notifiedAt !== undefined
        ? { notifiedAt: input.notifiedAt ? input.notifiedAt.toISOString() : null }
        : {}),
      updatedAt: now.toISOString(),
    };
    this.reminders.set(id, updated);
    return updated;
  }

  async deleteReminder(id: string, userId: string): Promise<boolean> {
    const existing = await this.findReminderForUser(id, userId);
    if (!existing) return false;
    return this.reminders.delete(id);
  }

  async listDuePendingReminders(asOf: Date): Promise<Reminder[]> {
    const asOfMs = asOf.getTime();
    return Array.from(this.reminders.values())
      .filter(
        (r) =>
          (r.status === 'pending' || r.status === 'snoozed') &&
          new Date(r.dueAt).getTime() <= asOfMs
      )
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  }

  async createMemory(userId: string, input: CreateMemoryInput): Promise<Memory> {
    const memory: Memory = {
      id: randomUUID(),
      userId,
      category: (input.category ?? 'preference') as MemoryCategory,
      content: input.content,
      createdAt: new Date().toISOString(),
    };
    this.memories.set(memory.id, memory);
    return memory;
  }

  async listMemoriesForUser(userId: string): Promise<Memory[]> {
    return Array.from(this.memories.values())
      .filter((m) => m.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async deleteMemoryForUser(id: string, userId: string): Promise<boolean> {
    const found = this.memories.get(id);
    if (!found || found.userId !== userId) return false;
    return this.memories.delete(id);
  }

  async createArtifact(input: CreateArtifactRecordInput): Promise<Artifact> {
    const now = new Date().toISOString();
    const artifact: Artifact = {
      id: randomUUID(),
      userId: input.userId,
      kind: input.kind,
      title: input.title,
      prompt: input.prompt,
      sourceContent: input.sourceContent,
      renderedSvg: input.renderedSvg ?? null,
      provider: input.provider ?? null,
      model: input.model ?? null,
      linkedRepoId: input.linkedRepoId ?? null,
      exportedPath: null,
      exportedCommitUrl: null,
      createdAt: now,
      updatedAt: now,
    };
    this.artifacts.set(artifact.id, artifact);
    return artifact;
  }

  async listArtifactsForUser(
    userId: string,
    kind?: ArtifactKind
  ): Promise<Artifact[]> {
    return Array.from(this.artifacts.values())
      .filter((a) => a.userId === userId && (!kind || a.kind === kind))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async findArtifactForUser(id: string, userId: string): Promise<Artifact | null> {
    const found = this.artifacts.get(id);
    return found && found.userId === userId ? found : null;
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
    const existing = await this.findArtifactForUser(id, userId);
    if (!existing) return null;
    const updated: Artifact = {
      ...existing,
      linkedRepoId: update.linkedRepoId,
      exportedPath: update.exportedPath,
      exportedCommitUrl: update.exportedCommitUrl ?? null,
      updatedAt: new Date().toISOString(),
    };
    this.artifacts.set(id, updated);
    return updated;
  }

  async deleteArtifactForUser(id: string, userId: string): Promise<boolean> {
    const found = await this.findArtifactForUser(id, userId);
    if (!found) return false;
    return this.artifacts.delete(id);
  }

  async createPersonalFile(
    input: CreatePersonalFileRecordInput
  ): Promise<PersonalFile> {
    const now = new Date().toISOString();
    const file: PersonalFile = {
      id: randomUUID(),
      userId: input.userId,
      name: input.name,
      category: input.category,
      mimeType: input.mimeType,
      textContent: input.textContent,
      version: 1,
      updatedBy: input.updatedBy ?? 'user',
      createdAt: now,
      updatedAt: now,
    };
    this.files.set(file.id, file);
    return file;
  }

  async listPersonalFilesForUser(
    userId: string,
    category?: PersonalFileCategory
  ): Promise<PersonalFile[]> {
    return Array.from(this.files.values())
      .filter((f) => f.userId === userId && (!category || f.category === category))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async findPersonalFileForUser(
    id: string,
    userId: string
  ): Promise<PersonalFile | null> {
    const found = this.files.get(id);
    return found && found.userId === userId ? found : null;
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

    const updated: PersonalFile = {
      ...existing,
      ...(update.name !== undefined ? { name: update.name } : {}),
      ...(update.category !== undefined ? { category: update.category } : {}),
      ...(update.textContent !== undefined ? { textContent: update.textContent } : {}),
      updatedBy: update.updatedBy ?? 'user',
      version: existing.version + 1,
      updatedAt: new Date().toISOString(),
    };
    this.files.set(id, updated);
    return updated;
  }

  async deletePersonalFileForUser(id: string, userId: string): Promise<boolean> {
    const found = await this.findPersonalFileForUser(id, userId);
    if (!found) return false;
    return this.files.delete(id);
  }
}

export function normalizeReminderSource(raw: string): ReminderSource {
  return raw as ReminderSource;
}
