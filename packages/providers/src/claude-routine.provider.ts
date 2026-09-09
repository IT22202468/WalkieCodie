import type {
  AgentTaskProvider,
  CreateTaskInput,
  TaskStatusResult,
} from './provider.interface.js';
import type { ProviderCredentials } from '@walkie-codie/shared-types';

export class ClaudeRoutineProvider implements AgentTaskProvider {
  readonly id = 'claude_routine' as const;

  async createTask(_input: CreateTaskInput): Promise<{ providerTaskId: string }> {
    // Stubbed for Phase 8: Claude Code Routines / Managed Agents API
    throw new Error('ClaudeRoutineProvider is not yet implemented (scheduled for Phase 8)');
  }

  async getTaskStatus(
    _providerTaskId: string,
    _creds: ProviderCredentials
  ): Promise<TaskStatusResult> {
    throw new Error('ClaudeRoutineProvider is not yet implemented (scheduled for Phase 8)');
  }

  async sendFollowup(
    _providerTaskId: string,
    _prompt: string,
    _creds: ProviderCredentials
  ): Promise<void> {
    throw new Error('ClaudeRoutineProvider is not yet implemented (scheduled for Phase 8)');
  }

  async cancelTask(
    _providerTaskId: string,
    _creds: ProviderCredentials
  ): Promise<void> {
    throw new Error('ClaudeRoutineProvider is not yet implemented (scheduled for Phase 8)');
  }
}
