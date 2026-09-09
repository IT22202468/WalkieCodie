import type {
  AgentTaskProvider,
  CreateTaskInput,
  TaskStatusResult,
} from './provider.interface.js';
import type { ProviderCredentials } from '@walkie-codie/shared-types';

export class GithubCopilotProvider implements AgentTaskProvider {
  readonly id = 'github_copilot' as const;

  async createTask(_input: CreateTaskInput): Promise<{ providerTaskId: string }> {
    // Phase 2 will implement Copilot Tasks API task submission
    return {
      providerTaskId: `copilot_task_stub_${Date.now()}`,
    };
  }

  async getTaskStatus(
    _providerTaskId: string,
    _creds: ProviderCredentials
  ): Promise<TaskStatusResult> {
    // Phase 2 will implement polling against GitHub Copilot Tasks API
    return {
      status: 'queued',
      activityLog: [
        {
          id: '1',
          type: 'status_change',
          message: 'Task created and queued on GitHub Copilot',
          timestamp: new Date().toISOString(),
        },
      ],
    };
  }

  async sendFollowup(
    _providerTaskId: string,
    _prompt: string,
    _creds: ProviderCredentials
  ): Promise<void> {
    // Phase 5 will implement posting iteration comments
  }

  async cancelTask(
    _providerTaskId: string,
    _creds: ProviderCredentials
  ): Promise<void> {
    // Phase 2/5 will implement cancellation
  }
}
