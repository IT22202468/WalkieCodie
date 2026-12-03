import { readFileSync } from 'node:fs';
import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';
import type { Task, TaskStatus } from '@walkie-codie/shared-types';
import type { DataStore } from './data-store.js';

export interface PushPayload {
  tokens: string[];
  title: string;
  body: string;
  data: Record<string, string>;
}

export interface PushSendResult {
  successCount: number;
  invalidTokens: string[];
}

export interface PushSender {
  readonly isEnabled: boolean;
  sendMulticast(payload: PushPayload): Promise<PushSendResult>;
}

export interface PushLogger {
  info(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

const NOTIFIABLE_STATUSES: ReadonlySet<TaskStatus> = new Set([
  'awaiting_review',
  'failed',
  'completed',
]);

function parseServiceAccount(raw: string): ServiceAccount | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const jsonText = trimmed.startsWith('{') ? trimmed : readFileSync(trimmed, 'utf8');
    return JSON.parse(jsonText) as ServiceAccount;
  } catch {
    return null;
  }
}

export class FirebasePushSender implements PushSender {
  private messaging: Messaging | null = null;
  readonly isEnabled: boolean;

  constructor(serviceAccountKey?: string, logger?: PushLogger) {
    if (!serviceAccountKey || !serviceAccountKey.trim()) {
      this.isEnabled = false;
      return;
    }

    const account = parseServiceAccount(serviceAccountKey);
    if (!account) {
      logger?.warn({}, 'FIREBASE_SERVICE_ACCOUNT_KEY could not be parsed; push disabled');
      this.isEnabled = false;
      return;
    }

    try {
      const app =
        getApps()[0] ??
        initializeApp({
          credential: cert(account),
        });
      this.messaging = getMessaging(app);
      this.isEnabled = true;
    } catch (err) {
      logger?.warn({ err }, 'Failed to initialize Firebase Admin SDK; push disabled');
      this.isEnabled = false;
    }
  }

  async sendMulticast(payload: PushPayload): Promise<PushSendResult> {
    if (!this.messaging || payload.tokens.length === 0) {
      return { successCount: 0, invalidTokens: [] };
    }

    const response = await this.messaging.sendEachForMulticast({
      fids: payload.tokens,
      notification: {
        title: payload.title,
        body: payload.body,
      },
      data: payload.data,
    });

    const invalidTokens: string[] = [];
    response.responses.forEach((res, idx) => {
      const code = res.error?.code;
      if (
        !res.success &&
        (code === 'messaging/installation-id-not-registered' ||
          code === 'messaging/registration-token-not-registered' ||
          code === 'messaging/invalid-registration-token')
      ) {
        invalidTokens.push(payload.tokens[idx]);
      }
    });

    return {
      successCount: response.successCount,
      invalidTokens,
    };
  }
}

function buildNotificationCopy(
  task: Task,
  status: TaskStatus
): { title: string; body: string } {
  const repoPrefix = task.repoFullName ? `${task.repoFullName}: ` : '';
  const summary =
    task.prompt.length > 80 ? `${task.prompt.slice(0, 77)}...` : task.prompt;

  switch (status) {
    case 'awaiting_review':
      return {
        title: 'PR Ready for Review',
        body: `${repoPrefix}${summary}`,
      };
    case 'completed':
      return {
        title: 'Agent Task Completed',
        body: `${repoPrefix}${summary}`,
      };
    case 'failed':
      return {
        title: 'Agent Task Failed',
        body: `${repoPrefix}${summary}`,
      };
    default:
      return {
        title: `Task Updated (${status})`,
        body: `${repoPrefix}${summary}`,
      };
  }
}

export class PushNotificationService {
  constructor(
    private readonly store: DataStore,
    private readonly sender: PushSender,
    private readonly logger?: PushLogger
  ) {}

  async notifyTaskStateChange(task: Task, newStatus: TaskStatus): Promise<boolean> {
    if (!NOTIFIABLE_STATUSES.has(newStatus) || !this.sender.isEnabled) {
      return false;
    }

    const tokens = await this.store.listUserPushTokens(task.userId);
    if (tokens.length === 0) {
      return false;
    }

    const { title, body } = buildNotificationCopy(task, newStatus);
    try {
      const result = await this.sender.sendMulticast({
        tokens,
        title,
        body,
        data: {
          taskId: task.id,
          status: newStatus,
          ...(task.prUrl ? { prUrl: task.prUrl } : {}),
        },
      });

      if (result.invalidTokens.length > 0) {
        await this.store.deletePushTokensByValues(result.invalidTokens);
      }
      return result.successCount > 0;
    } catch (err) {
      this.logger?.warn({ err, taskId: task.id }, 'Failed to send push notification');
      return false;
    }
  }
}
