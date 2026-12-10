import type { AgentTaskProvider } from '@walkie-codie/providers';
import type { ProviderId, Task, TaskEventType } from '@walkie-codie/shared-types';
import type { DataStore } from './data-store.js';
import type { PushNotificationService } from './push.service.js';
import type { TaskStreamHub } from './task-stream.service.js';
import { decryptSecret } from '../utils/crypto.js';

export interface TaskPollerLogger {
  info(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

export interface TaskPollerOptions {
  store: DataStore;
  getProvider: (id: ProviderId) => AgentTaskProvider;
  credentialEncryptionKey: string;
  streamHub?: TaskStreamHub;
  pushService?: PushNotificationService;
  intervalMs?: number;
  baseRetryDelayMs?: number;
  maxRetryDelayMs?: number;
  maxConsecutiveFailures?: number;
  nowFn?: () => number;
  logger?: TaskPollerLogger;
}

interface PollFailureState {
  count: number;
  nextRetryAt: number;
}

export class TaskPoller {
  private readonly store: DataStore;
  private readonly getProvider: (id: ProviderId) => AgentTaskProvider;
  private readonly credentialEncryptionKey: string;
  private readonly streamHub?: TaskStreamHub;
  private readonly pushService?: PushNotificationService;
  private readonly intervalMs: number;
  private readonly baseRetryDelayMs: number;
  private readonly maxRetryDelayMs: number;
  private readonly maxConsecutiveFailures: number;
  private readonly nowFn: () => number;
  private readonly logger?: TaskPollerLogger;
  private readonly failuresByTask = new Map<string, PollFailureState>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private isRunning = false;

  constructor(options: TaskPollerOptions) {
    this.store = options.store;
    this.getProvider = options.getProvider;
    this.credentialEncryptionKey = options.credentialEncryptionKey;
    this.streamHub = options.streamHub;
    this.pushService = options.pushService;
    this.intervalMs = options.intervalMs ?? 15_000;
    this.baseRetryDelayMs = options.baseRetryDelayMs ?? 15_000;
    this.maxRetryDelayMs = options.maxRetryDelayMs ?? 300_000;
    this.maxConsecutiveFailures = options.maxConsecutiveFailures ?? 5;
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.logger = options.logger;
  }

  start(): void {
    if (this.timer) {
      return;
    }

    this.timer = setInterval(() => {
      void this.pollOnce();
    }, this.intervalMs);
    this.timer.unref?.();
    this.logger?.info({ intervalMs: this.intervalMs }, 'Task status poller started');
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      this.logger?.info({}, 'Task status poller stopped');
    }
  }

  async pollOnce(): Promise<number> {
    if (this.isRunning) {
      return 0;
    }
    this.isRunning = true;

    let updatedCount = 0;
    try {
      const activeTasks = await this.store.listActiveTasksForPolling();
      for (const task of activeTasks) {
        const changed = await this.pollTask(task);
        if (changed) {
          updatedCount += 1;
        }
      }
      return updatedCount;
    } catch (err) {
      this.logger?.error({ err }, 'Task poller iteration failed');
      return updatedCount;
    } finally {
      this.isRunning = false;
    }
  }

  async pollTask(task: Task, options?: { force?: boolean }): Promise<boolean> {
    const now = this.nowFn();
    const existingFailure = this.failuresByTask.get(task.id);
    if (!options?.force && existingFailure && now < existingFailure.nextRetryAt) {
      return false;
    }

    const encryptedSecret = await this.store.getEncryptedUserCredential(
      task.userId,
      task.provider
    );

    if (!encryptedSecret) {
      this.failuresByTask.delete(task.id);
      const updated = await this.store.updateTaskFromPoll({
        taskId: task.id,
        status: 'failed',
        events: [
          {
            type: 'error',
            payload: {
              message: `Missing ${task.provider} credentials for status polling`,
            },
          },
        ],
      });
      this.streamHub?.publishTaskUpdate(updated.task, updated.newEvents);
      await this.pushService?.notifyTaskStateChange(updated.task, 'failed');
      return true;
    }

    try {
      const token = decryptSecret(encryptedSecret, this.credentialEncryptionKey);
      const provider = this.getProvider(task.provider);
      const result = await provider.getTaskStatus(
        task.providerTaskId,
        {
          provider: task.provider,
          token,
        },
        task.repoFullName
          ? { expectedRepoFullName: task.repoFullName }
          : undefined
      );
      this.failuresByTask.delete(task.id);

      const statusChanged = result.status !== task.status;
      const prOpened = Boolean(result.prUrl && result.prUrl !== task.prUrl);
      const tokensChanged = Boolean(
        result.tokenUsage &&
          (result.tokenUsage.totalTokens !== (task.tokenUsage?.totalTokens ?? 0) ||
            result.tokenUsage.costUsd !== (task.tokenUsage?.costUsd ?? 0))
      );

      if (!statusChanged && !prOpened && !tokensChanged) {
        return false;
      }

      const events: Array<{
        type: TaskEventType;
        payload: Record<string, unknown>;
      }> = [];

      if (prOpened && result.prUrl) {
        events.push({
          type: 'pr_opened',
          payload: {
            prUrl: result.prUrl,
          },
        });
      }

      if (statusChanged) {
        const answerEntries =
          result.activityLog?.filter((entry) => entry.type === 'answer') ?? [];
        const latestAnswer = answerEntries.at(-1);
        if (latestAnswer) {
          events.push({
            type: 'answer',
            payload: {
              answer: latestAnswer.message,
              message: latestAnswer.message,
              ...(latestAnswer.data ?? {}),
            },
          });
        }

        const errorEntries =
          result.activityLog?.filter((entry) => entry.type === 'error') ?? [];
        const latestMessage =
          errorEntries.at(-1)?.message ??
          result.activityLog?.at(-1)?.message;

        events.push({
          type: 'status_change',
          payload: {
            from: task.status,
            to: result.status,
            ...(result.prUrl ? { prUrl: result.prUrl } : {}),
            ...(latestMessage ? { message: latestMessage } : {}),
            ...(result.activityLog ? { activityLog: result.activityLog } : {}),
          },
        });

        if (result.status === 'failed' && errorEntries.length > 0) {
          events.push({
            type: 'error',
            payload: {
              message: errorEntries[errorEntries.length - 1].message,
            },
          });
        }
      }

      const updated = await this.store.updateTaskFromPoll({
        taskId: task.id,
        status: result.status,
        prUrl: result.prUrl ?? task.prUrl ?? null,
        ...(result.tokenUsage ? { tokenUsage: result.tokenUsage } : {}),
        events,
      });

      this.streamHub?.publishTaskUpdate(updated.task, updated.newEvents);
      if (statusChanged) {
        await this.pushService?.notifyTaskStateChange(updated.task, result.status);
      }
      return true;
    } catch (err) {
      const count = (existingFailure?.count ?? 0) + 1;
      const errMessage = err instanceof Error ? err.message : String(err);

      if (count >= this.maxConsecutiveFailures) {
        this.failuresByTask.delete(task.id);
        const failureMsg = `Task polling failed after ${count} consecutive attempts: ${errMessage}`;
        this.logger?.error(
          { err, taskId: task.id, provider: task.provider, count },
          failureMsg
        );
        const updated = await this.store.updateTaskFromPoll({
          taskId: task.id,
          status: 'failed',
          events: [
            {
              type: 'status_change',
              payload: {
                from: task.status,
                to: 'failed',
                message: failureMsg,
              },
            },
            {
              type: 'error',
              payload: { message: failureMsg },
            },
          ],
        });
        this.streamHub?.publishTaskUpdate(updated.task, updated.newEvents);
        await this.pushService?.notifyTaskStateChange(updated.task, 'failed');
        return true;
      }

      const backoffMs = Math.min(
        this.maxRetryDelayMs,
        this.baseRetryDelayMs * 2 ** (count - 1)
      );
      this.failuresByTask.set(task.id, {
        count,
        nextRetryAt: this.nowFn() + backoffMs,
      });
      this.logger?.warn(
        { err, taskId: task.id, provider: task.provider, attempt: count, backoffMs },
        'Failed to poll task status; backing off before retry'
      );
      return false;
    }
  }
}
