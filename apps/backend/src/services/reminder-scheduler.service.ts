import {
  computeNextRecurringDueAt,
  type AssistantDataStore,
} from './codie-store.js';
import type { PushNotificationService } from './push.service.js';

export interface SchedulerLogger {
  info(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

export interface ReminderSchedulerOptions {
  assistantStore: AssistantDataStore;
  pushService?: PushNotificationService;
  intervalMs?: number;
  logger?: SchedulerLogger;
}

/**
 * Periodically dispatches due personal reminders via FCM and advances recurring schedules.
 */
export class ReminderScheduler {
  private readonly assistantStore: AssistantDataStore;
  private readonly pushService?: PushNotificationService;
  private readonly intervalMs: number;
  private readonly logger?: SchedulerLogger;
  private timer: NodeJS.Timeout | null = null;
  private isTicking = false;

  constructor(options: ReminderSchedulerOptions) {
    this.assistantStore = options.assistantStore;
    this.pushService = options.pushService;
    this.intervalMs = options.intervalMs ?? 30_000;
    this.logger = options.logger;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.intervalMs);
    this.logger?.info({ intervalMs: this.intervalMs }, 'Codie reminder scheduler started');
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      this.logger?.info({}, 'Codie reminder scheduler stopped');
    }
  }

  async tick(now = new Date()): Promise<number> {
    if (this.isTicking) return 0;
    this.isTicking = true;

    let processed = 0;
    try {
      const dueReminders = await this.assistantStore.listDuePendingReminders(now);
      for (const reminder of dueReminders) {
        try {
          await this.pushService?.notifyReminderDue(reminder);
          const nextDue = computeNextRecurringDueAt(
            reminder.dueAt,
            reminder.recurrenceRule
          );

          if (nextDue) {
            await this.assistantStore.updateReminder(reminder.id, reminder.userId, {
              dueAt: nextDue.toISOString(),
              status: 'pending',
              notifiedAt: now,
            });
          } else {
            await this.assistantStore.updateReminder(reminder.id, reminder.userId, {
              status: 'notified',
              notifiedAt: now,
            });
          }
          processed += 1;
        } catch (err) {
          this.logger?.warn(
            { err, reminderId: reminder.id },
            'Failed processing due reminder'
          );
        }
      }
    } catch (err) {
      this.logger?.error({ err }, 'Error in reminder scheduler tick');
    } finally {
      this.isTicking = false;
    }

    return processed;
  }
}
