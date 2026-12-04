import type {
  ProviderCredentials,
  TaskActivityEvent,
  TaskStatus,
} from '@walkie-codie/shared-types';
import type {
  AgentTaskProvider,
  CreateTaskInput,
  TaskStatusResult,
} from './provider.interface.js';

export interface GithubCopilotProviderOptions {
  apiBaseUrl?: string;
  apiVersion?: string;
  fetchFn?: typeof fetch;
}

interface GitHubAgentTaskResponse {
  id: string;
  html_url?: string;
  name?: string;
  state?: string;
  created_at?: string;
  updated_at?: string;
  pull_request?: {
    html_url?: string;
  } | null;
}

const DEFAULT_API_BASE_URL = 'https://api.github.com';
const DEFAULT_API_VERSION = '2026-03-10';

function parseRepoFullName(repoFullName: string): { owner: string; repo: string } {
  const parts = repoFullName.split('/').map((part) => part.trim()).filter(Boolean);
  if (parts.length !== 2) {
    throw new Error(`Invalid repository fullName "${repoFullName}". Expected "owner/repo".`);
  }
  return { owner: parts[0], repo: parts[1] };
}

function parsePullRequestUrl(
  prUrl: string
): { owner: string; repo: string; pullNumber: number } | null {
  try {
    const parsed = new URL(prUrl);
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length < 4 || parts[2] !== 'pull') {
      return null;
    }
    const pullNumber = Number.parseInt(parts[3], 10);
    if (!Number.isInteger(pullNumber) || pullNumber <= 0) {
      return null;
    }
    return { owner: parts[0], repo: parts[1], pullNumber };
  } catch {
    return null;
  }
}

function mapGitHubTaskState(state?: string): TaskStatus {
  switch (state) {
    case 'queued':
      return 'queued';
    case 'in_progress':
      return 'in_progress';
    case 'waiting_for_user':
    case 'idle':
      return 'awaiting_review';
    case 'completed':
      return 'completed';
    case 'failed':
      return 'failed';
    case 'timed_out':
      return 'timed_out';
    case 'cancelled':
      return 'cancelled';
    default:
      return 'in_progress';
  }
}

function describeCopilotState(rawState: string | undefined, mapped: TaskStatus): string {
  switch (rawState) {
    case 'waiting_for_user':
    case 'idle':
      return 'GitHub Copilot is waiting for your review or @copilot follow-up comment.';
    case 'queued':
      return 'GitHub Copilot task is queued for an available runner.';
    case 'in_progress':
      return 'GitHub Copilot is actively editing files and running checks.';
    case 'completed':
      return 'GitHub Copilot task completed.';
    case 'failed':
      return 'GitHub Copilot task failed.';
    case 'timed_out':
      return 'GitHub Copilot task timed out.';
    case 'cancelled':
      return 'GitHub Copilot task was cancelled.';
    default:
      return `GitHub Copilot task state: ${rawState ?? mapped}`;
  }
}

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { message?: string; error?: string };
    return body.message || body.error || `HTTP ${response.status}`;
  } catch {
    return `HTTP ${response.status} ${response.statusText}`.trim();
  }
}

export class GithubCopilotProvider implements AgentTaskProvider {
  readonly id = 'github_copilot' as const;
  private readonly apiBaseUrl: string;
  private readonly apiVersion: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: GithubCopilotProviderOptions = {}) {
    this.apiBaseUrl = (options.apiBaseUrl ?? DEFAULT_API_BASE_URL).replace(/\/+$/, '');
    this.apiVersion = options.apiVersion ?? DEFAULT_API_VERSION;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  private buildHeaders(token: string): Record<string, string> {
    return {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': this.apiVersion,
      'Content-Type': 'application/json',
    };
  }

  async createTask(input: CreateTaskInput): Promise<{ providerTaskId: string }> {
    const { owner, repo } = parseRepoFullName(input.repoFullName);
    const url = `${this.apiBaseUrl}/agents/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/tasks`;

    const response = await this.fetchFn(url, {
      method: 'POST',
      headers: this.buildHeaders(input.userCredentials.token),
      body: JSON.stringify({
        prompt: input.prompt,
        base_ref: input.baseBranch,
        create_pull_request: true,
        ...(input.model?.trim() ? { model: input.model.trim() } : {}),
      }),
    });

    if (!response.ok) {
      const reason = await parseErrorMessage(response);
      throw new Error(`GitHub Copilot task creation failed (${response.status}): ${reason}`);
    }

    const data = (await response.json()) as GitHubAgentTaskResponse;
    if (!data.id) {
      throw new Error('GitHub Copilot API returned a task response without an id');
    }

    return {
      providerTaskId: data.id,
    };
  }

  async getTaskStatus(
    providerTaskId: string,
    creds: ProviderCredentials
  ): Promise<TaskStatusResult> {
    const url = `${this.apiBaseUrl}/agents/tasks/${encodeURIComponent(providerTaskId)}`;

    const response = await this.fetchFn(url, {
      method: 'GET',
      headers: this.buildHeaders(creds.token),
    });

    if (!response.ok) {
      const reason = await parseErrorMessage(response);
      throw new Error(`GitHub Copilot task status check failed (${response.status}): ${reason}`);
    }

    const data = (await response.json()) as GitHubAgentTaskResponse;
    const status = mapGitHubTaskState(data.state);
    const prUrl = data.pull_request?.html_url ?? undefined;
    const timestamp = data.updated_at ?? data.created_at ?? new Date().toISOString();

    const activityLog: TaskActivityEvent[] = [
      {
        id: `${data.id ?? providerTaskId}:${data.state ?? status}:${timestamp}`,
        type: 'status_change',
        message: describeCopilotState(data.state, status),
        timestamp,
        data: {
          rawState: data.state,
          htmlUrl: data.html_url,
          prUrl,
        },
      },
    ];

    return {
      status,
      prUrl,
      activityLog,
    };
  }

  async sendFollowup(
    providerTaskId: string,
    prompt: string,
    creds: ProviderCredentials
  ): Promise<void> {
    const taskUrl = `${this.apiBaseUrl}/agents/tasks/${encodeURIComponent(providerTaskId)}`;
    const taskResp = await this.fetchFn(taskUrl, {
      method: 'GET',
      headers: this.buildHeaders(creds.token),
    });

    if (!taskResp.ok) {
      const reason = await parseErrorMessage(taskResp);
      throw new Error(`Failed to look up Copilot task (${taskResp.status}): ${reason}`);
    }

    const taskData = (await taskResp.json()) as GitHubAgentTaskResponse;
    const prUrl = taskData.pull_request?.html_url;
    if (!prUrl) {
      throw new Error(
        'This Copilot task does not have an open pull request yet to receive follow-up comments.'
      );
    }

    const prRef = parsePullRequestUrl(prUrl);
    if (!prRef) {
      throw new Error(`Invalid pull request URL on task: ${prUrl}`);
    }

    const trimmed = prompt.trim();
    const commentBody = trimmed.toLowerCase().startsWith('@copilot')
      ? trimmed
      : `@copilot ${trimmed}`;

    const commentUrl = `${this.apiBaseUrl}/repos/${encodeURIComponent(prRef.owner)}/${encodeURIComponent(prRef.repo)}/issues/${prRef.pullNumber}/comments`;
    const commentResp = await this.fetchFn(commentUrl, {
      method: 'POST',
      headers: this.buildHeaders(creds.token),
      body: JSON.stringify({ body: commentBody }),
    });

    if (!commentResp.ok) {
      const reason = await parseErrorMessage(commentResp);
      throw new Error(
        `Failed to post Copilot follow-up comment (${commentResp.status}): ${reason}`
      );
    }
  }

  async cancelTask(
    _providerTaskId: string,
    _creds: ProviderCredentials
  ): Promise<void> {
    throw new Error(
      'GitHub Agent Tasks REST API does not currently support programmatic task cancellation; please stop the session from the GitHub Agents tab.'
    );
  }
}
