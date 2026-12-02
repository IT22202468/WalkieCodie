import type { Task, TaskEvent, TaskStreamMessage } from '@walkie-codie/shared-types';

export interface TaskSocket {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export class TaskStreamHub {
  private readonly subscriptions = new Map<string, Set<TaskSocket>>();

  subscribe(taskId: string, socket: TaskSocket): void {
    let set = this.subscriptions.get(taskId);
    if (!set) {
      set = new Set<TaskSocket>();
      this.subscriptions.set(taskId, set);
    }
    set.add(socket);
  }

  unsubscribe(taskId: string, socket: TaskSocket): void {
    const set = this.subscriptions.get(taskId);
    if (!set) {
      return;
    }
    set.delete(socket);
    if (set.size === 0) {
      this.subscriptions.delete(taskId);
    }
  }

  sendSnapshot(socket: TaskSocket, task: Task, events: TaskEvent[]): void {
    if (socket.readyState !== 1) {
      return;
    }
    const msg: TaskStreamMessage = {
      type: 'snapshot',
      task,
      events,
    };
    socket.send(JSON.stringify(msg));
  }

  publishTaskUpdate(task: Task, newEvents: TaskEvent[]): void {
    const set = this.subscriptions.get(task.id);
    if (!set || set.size === 0) {
      return;
    }

    const payload = JSON.stringify({
      type: 'task_update',
      task,
      newEvents,
    } satisfies TaskStreamMessage);

    for (const socket of set) {
      if (socket.readyState === 1) {
        socket.send(payload);
      } else {
        set.delete(socket);
      }
    }

    if (set.size === 0) {
      this.subscriptions.delete(task.id);
    }
  }

  closeAll(): void {
    for (const set of this.subscriptions.values()) {
      for (const socket of set) {
        try {
          socket.close(1001, 'Server shutting down');
        } catch {
          // Ignore already-closed sockets
        }
      }
    }
    this.subscriptions.clear();
  }
}
