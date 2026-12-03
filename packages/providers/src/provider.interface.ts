import type {
  ProviderId,
  ProviderCredentials,
  TaskStatus,
  TaskActivityEvent,
} from '@walkie-codie/shared-types';

export interface CreateTaskInput {
  repoFullName: string;
  baseBranch: string;
  prompt: string;
  userCredentials: ProviderCredentials;
  repoAccessToken?: string;
}

export interface TaskStatusResult {
  status: TaskStatus;
  prUrl?: string;
  activityLog?: TaskActivityEvent[];
}

export interface AgentTaskProvider {
  readonly id: ProviderId;

  createTask(input: CreateTaskInput): Promise<{ providerTaskId: string }>;

  getTaskStatus(providerTaskId: string, creds: ProviderCredentials): Promise<TaskStatusResult>;

  sendFollowup(providerTaskId: string, prompt: string, creds: ProviderCredentials): Promise<void>;

  cancelTask(providerTaskId: string, creds: ProviderCredentials): Promise<void>;
}
