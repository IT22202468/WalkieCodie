import type {
  ProviderId,
  ProviderCredentials,
  TaskEffort,
  TaskMode,
  TaskStatus,
  TaskActivityEvent,
  TaskTokenUsage,
} from '@walkie-codie/shared-types';

export interface CreateTaskInput {
  userId?: string;
  repoFullName: string;
  baseBranch: string;
  prompt: string;
  userCredentials: ProviderCredentials;
  repoAccessToken?: string;
  mode?: TaskMode;
  effort?: TaskEffort;
  model?: string;
}

export interface TaskStatusResult {
  status: TaskStatus;
  prUrl?: string;
  activityLog?: TaskActivityEvent[];
  tokenUsage?: TaskTokenUsage;
}

export interface AgentTaskProvider {
  readonly id: ProviderId;

  createTask(input: CreateTaskInput): Promise<{ providerTaskId: string }>;

  getTaskStatus(
    providerTaskId: string,
    creds: ProviderCredentials,
    options?: { expectedRepoFullName?: string }
  ): Promise<TaskStatusResult>;

  sendFollowup(
    providerTaskId: string,
    prompt: string,
    creds: ProviderCredentials,
    repoAccessToken?: string
  ): Promise<void>;

  cancelTask(providerTaskId: string, creds: ProviderCredentials): Promise<void>;
}
