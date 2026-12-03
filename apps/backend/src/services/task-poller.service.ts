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
  logger?: TaskPollerLogger;
}

export class TaskPoller {
  private readonly store: DataStore;
  private readonly getProvider: (id: ProviderId) => AgentTaskProvider;
  private readonly credentialEncryptionKey: string;
  private readonly streamHub?: TaskStreamHub;
  private readonly pushService?: PushNotificationService;
  private readonly intervalMs: number;
  private readonly logger?: TaskPollerLogger;
  private timer: ReturnType<typeof setInterval> | null = null;
  private isRunning = false;

  constructor(options: TaskPollerOptions) {
    this.store = options.store;
    this.getProvider = options.getProvider;
    this.credentialEncryptionKey = options.credentialEncryptionKey;
    this.streamHub = options.streamHub;
    this.pushService = options.pushService;
    this.intervalMs = options.intervalMs ?? 15_000;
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

  async pollTask(task: Task): Promise<boolean> {
    const encryptedSecret = await this.store.getEncryptedUserCredential(
      task.userId,
      task.provider
    );

    if (!encryptedSecret) {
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
      const result = await provider.getTaskStatus(task.providerTaskId, {
        provider: task.provider,
        token,
      });

      const statusChanged = result.status !== task.status;
      const prOpened = Boolean(result.prUrl && result.prUrl !== task.prUrl);

      if (!statusChanged && !prOpened) {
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
        events,
      });

      this.streamHub?.publishTaskUpdate(updated.task, updated.newEvents);
      if (statusChanged) {
        await this.pushService?.notifyTaskStateChange(updated.task, result.status);
      }
      return true;
    } catch (err) {
      this.logger?.warn(
        { err, taskId: task.id, provider: task.provider },
        'Failed to poll task status'
      );
      return false;
    }
  }
}
