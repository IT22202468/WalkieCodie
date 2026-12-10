import os from 'node:os';
import path from 'node:path';
import type {
  ClaudeQuotaStatus,
  ProviderCredentials,
  TaskActivityEvent,
  TaskStatus,
} from '@walkie-codie/shared-types';
import {
  LocalGitCliOrchestrator,
  defaultCommandRunner,
  resolveCliBinary,
  type CliRunStore,
  type CommandRunner,
} from './local-git-cli.runner.js';
import type { GitWorkspaceManager } from './git-workspace.manager.js';
import type {
  AgentTaskProvider,
  CreateTaskInput,
  TaskStatusResult,
} from './provider.interface.js';

export interface ClaudeRoutineProviderOptions {
  apiBaseUrl?: string;
  apiVersion?: string;
  managedAgentsBeta?: string;
  routineBeta?: string;
  defaultModel?: string;
  claudeBin?: string;
  workspaceBaseDir?: string;
  githubApiBaseUrl?: string;
  sandboxImage?: string;
  runner?: CommandRunner;
  fetchFn?: typeof fetch;
  cliRunStore?: CliRunStore;
  workspaceManager?: GitWorkspaceManager;
}

export type ParsedClaudeCredential =
  | {
      mode: 'managed_agents';
      apiKey: string;
      agentId?: string;
      environmentId?: string;
    }
  | {
      mode: 'routine_trigger';
      routineId: string;
      token: string;
    }
  | {
      mode: 'claude_cli';
      model?: string;
    };

interface ManagedAgentsEntityListItem {
  id: string;
  name?: string;
  version?: number;
}

interface ManagedAgentsSession {
  id: string;
  status?: string;
  stop_reason?: string | { type?: string } | null;
  created_at?: string;
  updated_at?: string;
  usage?: Record<string, unknown>;
}

interface ManagedAgentsSessionEvent {
  id?: string;
  type: string;
  timestamp?: string;
  content?: Array<{ type?: string; text?: string; [key: string]: unknown }>;
  message?: string;
  name?: string;
  [key: string]: unknown;
}

interface RoutineFireResponse {
  type?: string;
  claude_code_session_id?: string;
  claude_code_session_url?: string;
  session_id?: string;
}

const DEFAULT_API_BASE_URL = 'https://api.anthropic.com';
const DEFAULT_API_VERSION = '2023-06-01';
const DEFAULT_MANAGED_AGENTS_BETA = 'managed-agents-2026-04-01';
const DEFAULT_ROUTINE_BETA = 'experimental-cc-routine-2026-04-01';
const DEFAULT_CLAUDE_MODEL = 'claude-sonnet-4-6';
const DEFAULT_CLAUDE_CLI_MODEL = 'sonnet';
const WALKIE_CODIE_AGENT_NAME = 'walkie-codie-coding-agent';
const WALKIE_CODIE_ENV_NAME = 'walkie-codie-cloud-env';
const ROUTINE_ID_PREFIX = 'routine:';
const CLAUDE_CLI_ID_PREFIX = 'ccli_';
const ALLOWED_MODEL_REGEX = /^[a-z0-9][a-z0-9._-]{1,64}$/i;
const PR_URL_REGEX = /https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/\d+/g;

/**
 * Resolves the local Claude Code CLI (`claude`) binary path cleanly.
 */
export function resolveClaudeBinary(explicitPath?: string): Promise<string> {
  return resolveCliBinary('claude', 'CLAUDE_PATH', explicitPath);
}

/**
 * Parses a stored Claude credential secret.
 * Supports:
 * - Anthropic API key (`sk-ant-...`) or JSON (`{ apiKey, agentId?, environmentId? }`)
 * - Claude Code Routine webhook (`{ routineId, token }`)
 * - Local Claude Max CLI (`claude_cli` or `{ mode: 'claude_cli', model? }`)
 */
export function parseClaudeCredential(rawSecret: string): ParsedClaudeCredential {
  const trimmed = rawSecret.trim();
  if (!trimmed) {
    throw new Error('Claude API key, routine credential, or Max CLI config cannot be empty');
  }

  if (trimmed === 'claude_cli' || trimmed === 'claude-cli' || trimmed === 'claude-max') {
    return {
      mode: 'claude_cli',
      model: DEFAULT_CLAUDE_CLI_MODEL,
    };
  }

  if (trimmed.startsWith('{')) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      throw new Error('Invalid JSON in Claude credential payload');
    }

    if (parsed.mode === 'claude_cli') {
      const rawModel = typeof parsed.model === 'string' ? parsed.model.trim() : '';
      if (rawModel && !ALLOWED_MODEL_REGEX.test(rawModel)) {
        throw new Error(`Invalid Claude model name "${rawModel}"`);
      }
      return {
        mode: 'claude_cli',
        model: rawModel || DEFAULT_CLAUDE_CLI_MODEL,
      };
    }

    const routineId =
      typeof parsed.routineId === 'string' ? parsed.routineId.trim() : '';
    const routineToken =
      typeof parsed.token === 'string'
        ? parsed.token.trim()
        : typeof parsed.apiKey === 'string'
          ? parsed.apiKey.trim()
          : '';

    if (routineId && routineToken) {
      return {
        mode: 'routine_trigger',
        routineId,
        token: routineToken,
      };
    }

    const apiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '';
    if (!apiKey) {
      throw new Error(
        'Claude JSON credential must include "apiKey", "routineId"+"token", or mode "claude_cli"'
      );
    }

    return {
      mode: 'managed_agents',
      apiKey,
      agentId:
        typeof parsed.agentId === 'string' && parsed.agentId.trim()
          ? parsed.agentId.trim()
          : undefined,
      environmentId:
        typeof parsed.environmentId === 'string' && parsed.environmentId.trim()
          ? parsed.environmentId.trim()
          : undefined,
    };
  }

  return {
    mode: 'managed_agents',
    apiKey: trimmed,
  };
}

function parseRepoFullName(repoFullName: string): { owner: string; repo: string } {
  const parts = repoFullName
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length !== 2) {
    throw new Error(`Invalid repository fullName "${repoFullName}". Expected "owner/repo".`);
  }
  return { owner: parts[0], repo: parts[1] };
}

function buildTaskPrompt(input: CreateTaskInput): string {
  return [
    `Target GitHub repository: ${input.repoFullName}`,
    `Base branch: ${input.baseBranch}`,
    'Instructions: Make the requested changes cleanly on a new branch off the base branch, run relevant tests if available, and open a GitHub Pull Request linking the PR URL in your final response.',
    '',
    `Task:\n${input.prompt.trim()}`,
  ].join('\n');
}

function extractTextFromEvent(event: ManagedAgentsSessionEvent): string {
  if (typeof event.message === 'string' && event.message.trim()) {
    return event.message.trim();
  }
  if (!Array.isArray(event.content)) {
    return '';
  }
  const parts: string[] = [];
  for (const block of event.content) {
    if (block && typeof block.text === 'string' && block.text.trim()) {
      parts.push(block.text.trim());
    }
  }
  return parts.join('\n').trim();
}

function extractLatestPrUrl(
  events: ManagedAgentsSessionEvent[],
  expectedRepoFullName?: string
): string | undefined {
  const expectedLower = expectedRepoFullName?.trim().toLowerCase();
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const serialized = JSON.stringify(events[i]);
    const matches = serialized.match(PR_URL_REGEX);
    if (matches && matches.length > 0) {
      for (let j = matches.length - 1; j >= 0; j -= 1) {
        const url = matches[j];
        if (!expectedLower) {
          return url;
        }
        try {
          const parts = new URL(url).pathname.split('/').filter(Boolean);
          const urlRepo = parts.length >= 2 ? `${parts[0]}/${parts[1]}`.toLowerCase() : '';
          if (urlRepo === expectedLower) {
            return url;
          }
        } catch {
          // ignore malformed match
        }
      }
    }
  }
  return undefined;
}

function mapSessionStatus(
  session: ManagedAgentsSession,
  events: ManagedAgentsSessionEvent[]
): TaskStatus {
  const raw = session.status?.toLowerCase();
  if (raw === 'running' || raw === 'rescheduling') {
    return 'in_progress';
  }
  if (raw === 'idle') {
    return 'awaiting_review';
  }
  if (raw === 'terminated') {
    const hasErrorEvent = events.some((event) => event.type === 'session.error');
    if (hasErrorEvent) {
      return 'failed';
    }
    const stopReason =
      typeof session.stop_reason === 'string'
        ? session.stop_reason
        : session.stop_reason?.type;
    if (stopReason === 'error') {
      return 'failed';
    }
    if (stopReason === 'interrupted' || stopReason === 'cancelled') {
      return 'cancelled';
    }
    return 'completed';
  }
  return 'in_progress';
}

function mapEventsToActivityLog(
  sessionId: string,
  session: ManagedAgentsSession,
  events: ManagedAgentsSessionEvent[],
  status: TaskStatus,
  prUrl?: string
): TaskActivityEvent[] {
  const mapped: TaskActivityEvent[] = [];

  for (let idx = 0; idx < events.length; idx += 1) {
    const event = events[idx];
    const timestamp = event.timestamp ?? session.updated_at ?? new Date().toISOString();
    const text = extractTextFromEvent(event);
    const eventId = event.id ?? `${sessionId}:evt:${idx}`;

    if (event.type === 'session.error') {
      mapped.push({
        id: eventId,
        type: 'error',
        message: text || 'Claude session encountered an error',
        timestamp,
        data: { rawType: event.type },
      });
      continue;
    }

    if (event.type === 'assistant.message' && text) {
      mapped.push({
        id: eventId,
        type: 'activity',
        message: text.length > 240 ? `${text.slice(0, 237)}...` : text,
        timestamp,
        data: { rawType: event.type },
      });
      continue;
    }

    if (event.type === 'tool.call' || event.type === 'agent.tool_use') {
      const toolName = typeof event.name === 'string' ? event.name : 'tool';
      mapped.push({
        id: eventId,
        type: 'activity',
        message: `Claude invoked ${toolName}`,
        timestamp,
        data: { rawType: event.type, toolName },
      });
    }
  }

  const fallbackTimestamp =
    session.updated_at ?? session.created_at ?? new Date().toISOString();
  const stateMessage =
    session.status === 'idle'
      ? 'Claude session is idle and ready for review or follow-up.'
      : session.status === 'running' || session.status === 'rescheduling'
        ? 'Claude Managed Agents session is running in cloud sandbox.'
        : `Claude session state: ${session.status ?? status}`;
  mapped.push({
    id: `${session.id ?? sessionId}:${session.status ?? status}:${fallbackTimestamp}`,
    type: 'status_change',
    message: stateMessage,
    timestamp: fallbackTimestamp,
    data: {
      rawState: session.status,
      ...(prUrl ? { prUrl } : {}),
    },
  });

  return mapped;
}

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      error?: { message?: string; type?: string } | string;
      message?: string;
    };
    if (typeof body.error === 'object' && body.error?.message) {
      return body.error.message;
    }
    if (typeof body.error === 'string') {
      return body.error;
    }
    return body.message || `HTTP ${response.status}`;
  } catch {
    return `HTTP ${response.status} ${response.statusText}`.trim();
  }
}

interface ClaudeCliStreamEvent {
  type?: string;
  session_id?: string;
  result?: string;
  total_cost_usd?: number;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
    cache_creation_input_tokens?: number;
  };
  message?: {
    content?: Array<{ type?: string; text?: string }>;
  };
}

let cachedClaudeAuth: {
  data: Omit<ClaudeQuotaStatus, 'tokensLast5Hours' | 'tokensLast7Days' | 'costLast7DaysUsd'>;
  expiresAt: number;
} | null = null;

/**
 * Inspects local Claude Code CLI auth/plan status or credential mode for Usage & Alerts.
 */
export async function getClaudeQuotaAccountStatus(options: {
  claudeBin?: string;
  credentialSecret?: string;
  runner?: CommandRunner;
  bypassCache?: boolean;
} = {}): Promise<
  Omit<ClaudeQuotaStatus, 'tokensLast5Hours' | 'tokensLast7Days' | 'costLast7DaysUsd'>
> {
  if (options.credentialSecret) {
    try {
      const parsedCred = parseClaudeCredential(options.credentialSecret);
      if (parsedCred.mode === 'managed_agents') {
        return {
          available: true,
          authMethod: 'Anthropic API Key',
          subscriptionType: 'api',
          reason:
            'Pay-per-token API key (no 5h/weekly cap). Showing WalkieCodie 5h & 7d token spend.',
        };
      }
      if (parsedCred.mode === 'routine_trigger') {
        return {
          available: true,
          authMethod: 'Claude Routine Webhook',
          subscriptionType: 'routine',
          reason:
            'Remote Routine trigger; detailed usage appears in claude.ai/settings/usage.',
        };
      }
    } catch {
      // fall through to CLI status check
    }
  }

  if (!options.runner && !options.bypassCache && cachedClaudeAuth && Date.now() < cachedClaudeAuth.expiresAt) {
    return cachedClaudeAuth.data;
  }

  try {
    const bin = options.claudeBin ?? (await resolveClaudeBinary());
    const runner = options.runner ?? defaultCommandRunner();
    const handle = runner.run(bin, ['auth', 'status'], {});
    const timer = setTimeout(() => handle.cancel(), 5_000);
    const res = await handle.result.finally(() => clearTimeout(timer));

    if (res.exitCode !== 0 || !res.stdout.trim()) {
      return {
        available: false,
        reason: (res.stderr || `claude auth status exited with ${res.exitCode}`).trim(),
      };
    }

    const authJson = JSON.parse(res.stdout.trim()) as {
      loggedIn?: boolean;
      authMethod?: string;
      subscriptionType?: string;
      email?: string;
      orgName?: string;
    };

    const result = {
      available: Boolean(authJson.loggedIn),
      authMethod: authJson.authMethod,
      subscriptionType: authJson.subscriptionType,
      email: authJson.email,
      orgName: authJson.orgName,
      reason: authJson.loggedIn
        ? 'Anthropic CLI limits (5h rolling & weekly caps) cannot be queried non-interactively; showing subscription tier and WalkieCodie token spend.'
        : 'Claude Code CLI is not logged in on the backend.',
    };

    if (!options.runner) {
      cachedClaudeAuth = { data: result, expiresAt: Date.now() + 60_000 };
    }
    return result;
  } catch (err) {
    return {
      available: false,
      reason: err instanceof Error ? err.message : 'Unable to check Claude CLI auth status',
    };
  }
}

/**
 * Provider implementation backed by Anthropic Managed Agents (`/v1/sessions`),
 * Claude Code Routines (`/v1/claude_code/routines/{id}/fire`), or the local Claude Code CLI (`claude` Max).
 */
export class ClaudeRoutineProvider implements AgentTaskProvider {
  readonly id = 'claude_routine' as const;
  private readonly apiBaseUrl: string;
  private readonly apiVersion: string;
  private readonly managedAgentsBeta: string;
  private readonly routineBeta: string;
  private readonly defaultModel: string;
  private readonly fetchFn: typeof fetch;
  private readonly cliOrchestrator: LocalGitCliOrchestrator;

  constructor(options: ClaudeRoutineProviderOptions = {}) {
    this.apiBaseUrl = (options.apiBaseUrl ?? DEFAULT_API_BASE_URL).replace(/\/+$/, '');
    this.apiVersion = options.apiVersion ?? DEFAULT_API_VERSION;
    this.managedAgentsBeta =
      options.managedAgentsBeta ?? DEFAULT_MANAGED_AGENTS_BETA;
    this.routineBeta = options.routineBeta ?? DEFAULT_ROUTINE_BETA;
    this.defaultModel = options.defaultModel ?? DEFAULT_CLAUDE_MODEL;
    this.fetchFn = options.fetchFn ?? fetch;

    const explicitClaudeBin = options.claudeBin;
    this.cliOrchestrator = new LocalGitCliOrchestrator({
      workspaceBaseDir:
        options.workspaceBaseDir ?? path.join(os.tmpdir(), 'walkiecodie-claude'),
      apiBaseUrl: options.githubApiBaseUrl,
      sandboxImage: options.sandboxImage,
      fetchFn: options.fetchFn,
      runner: options.runner,
      cliRunStore: options.cliRunStore,
      workspaceManager: options.workspaceManager,
      adapter: {
        providerId: 'claude_routine',
        label: 'Claude Code CLI',
        idPrefix: CLAUDE_CLI_ID_PREFIX,
        gitAuthorName: 'WalkieCodie (Claude)',
        commitPrefix: 'WalkieCodie (Claude)',
        prBodyHeader:
          'Generated via **WalkieCodie** using **Claude Code CLI (Claude Max)**.',
        resolveBinary: () =>
          explicitClaudeBin ? Promise.resolve(explicitClaudeBin) : resolveClaudeBinary(),
        buildArgs: ({ prompt, model, mode, sessionId }) => [
          '-p',
          prompt,
          '--output-format',
          'stream-json',
          '--verbose',
          ...(mode === 'ask'
            ? [
                '--permission-mode',
                'plan',
                '--tools',
                'Read,Glob,Grep',
                '--no-session-persistence',
              ]
            : ['--dangerously-skip-permissions']),
          '--disable-slash-commands',
          ...(model ? ['--model', model] : []),
          ...(sessionId && mode !== 'ask' ? ['--resume', sessionId] : []),
        ],
        parseOutputLine: (line, state) => {
          try {
            const parsed = JSON.parse(line) as ClaudeCliStreamEvent;
            if (parsed.session_id && !state.sessionId) {
              state.sessionId = parsed.session_id;
            }
            if (parsed.type === 'result') {
              if (typeof parsed.result === 'string') {
                state.finalResponse = parsed.result.trim();
              }
              if (parsed.usage || parsed.total_cost_usd !== undefined) {
                const inputTokens = parsed.usage?.input_tokens ?? 0;
                const outputTokens = parsed.usage?.output_tokens ?? 0;
                const cacheReadTokens = parsed.usage?.cache_read_input_tokens ?? 0;
                const cacheCreationTokens =
                  parsed.usage?.cache_creation_input_tokens ?? 0;
                const totalInput = inputTokens + cacheCreationTokens;
                state.tokenUsage = {
                  inputTokens: totalInput,
                  outputTokens,
                  cacheReadTokens,
                  thinkingTokens: 0,
                  totalTokens: totalInput + outputTokens + cacheReadTokens,
                  costUsd: parsed.total_cost_usd ?? 0,
                };
              }
            } else if (parsed.type === 'assistant' && Array.isArray(parsed.message?.content)) {
              const texts = parsed.message.content
                .map((b) => (typeof b.text === 'string' ? b.text.trim() : ''))
                .filter(Boolean);
              if (texts.length > 0) {
                state.finalResponse = texts.join('\n');
              }
            }
          } catch {
            // ignore non-JSON diagnostic lines
          }
        },
      },
    });
  }

  private buildManagedAgentsHeaders(apiKey: string): Record<string, string> {
    return {
      'x-api-key': apiKey,
      'anthropic-version': this.apiVersion,
      'anthropic-beta': this.managedAgentsBeta,
      'Content-Type': 'application/json',
    };
  }

  private async requestJson<T>(
    path: string,
    init: RequestInit,
    errorContext: string
  ): Promise<T> {
    const response = await this.fetchFn(`${this.apiBaseUrl}${path}`, init);
    if (!response.ok) {
      const reason = await parseErrorMessage(response);
      throw new Error(`${errorContext} (${response.status}): ${reason}`);
    }
    return (await response.json()) as T;
  }

  private async ensureAgentId(apiKey: string, configuredAgentId?: string): Promise<string> {
    if (configuredAgentId) {
      return configuredAgentId;
    }

    const headers = this.buildManagedAgentsHeaders(apiKey);
    const listResp = await this.fetchFn(`${this.apiBaseUrl}/v1/agents?limit=50`, {
      method: 'GET',
      headers,
    });

    if (listResp.ok) {
      const listData = (await listResp.json()) as {
        data?: ManagedAgentsEntityListItem[];
      };
      const existing = listData.data?.find(
        (agent) => agent.name === WALKIE_CODIE_AGENT_NAME
      );
      if (existing?.id) {
        return existing.id;
      }
    }

    const created = await this.requestJson<ManagedAgentsEntityListItem>(
      '/v1/agents',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: WALKIE_CODIE_AGENT_NAME,
          model: this.defaultModel,
          system:
            'You are an autonomous software engineering agent for WalkieCodie. Inspect the target repository cleanly, implement changes on a dedicated feature branch, run relevant tests, and open a GitHub Pull Request when ready.',
          tools: [{ type: 'agent_toolset_20260401' }],
        }),
      },
      'Claude Managed Agent creation failed'
    );

    if (!created.id) {
      throw new Error('Claude Managed Agents API returned an agent without an id');
    }
    return created.id;
  }

  private async ensureEnvironmentId(
    apiKey: string,
    configuredEnvironmentId?: string
  ): Promise<string> {
    if (configuredEnvironmentId) {
      return configuredEnvironmentId;
    }

    const headers = this.buildManagedAgentsHeaders(apiKey);
    const listResp = await this.fetchFn(
      `${this.apiBaseUrl}/v1/environments?limit=50`,
      {
        method: 'GET',
        headers,
      }
    );

    if (listResp.ok) {
      const listData = (await listResp.json()) as {
        data?: ManagedAgentsEntityListItem[];
      };
      const existing = listData.data?.find(
        (envItem) => envItem.name === WALKIE_CODIE_ENV_NAME
      );
      if (existing?.id) {
        return existing.id;
      }
    }

    const created = await this.requestJson<ManagedAgentsEntityListItem>(
      '/v1/environments',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: WALKIE_CODIE_ENV_NAME,
          config: {
            type: 'cloud',
            networking: { type: 'unrestricted' },
          },
        }),
      },
      'Claude cloud environment creation failed'
    );

    if (!created.id) {
      throw new Error('Claude Managed Agents API returned an environment without an id');
    }
    return created.id;
  }

  async createTask(input: CreateTaskInput): Promise<{ providerTaskId: string }> {
    const credential = parseClaudeCredential(input.userCredentials.token);
    const mode = input.mode ?? 'edit';
    const effort = input.effort ?? (mode === 'ask' ? 'low' : 'medium');

    if (credential.mode === 'claude_cli') {
      const resolvedModel =
        input.model?.trim() ||
        (mode === 'ask' || effort === 'low'
          ? 'haiku'
          : effort === 'high'
            ? 'opus'
            : credential.model);
      return this.cliOrchestrator.startTask({
        userId: input.userId,
        repoFullName: input.repoFullName,
        baseBranch: input.baseBranch,
        prompt: input.prompt,
        repoAccessToken: input.repoAccessToken,
        model: resolvedModel,
        mode,
        effort,
      });
    }

    if (mode === 'ask') {
      throw new Error('Ask Repo mode requires local Claude Code CLI mode.');
    }

    const { owner, repo } = parseRepoFullName(input.repoFullName);
    const fullPrompt = buildTaskPrompt(input);

    if (credential.mode === 'routine_trigger') {
      const fireUrl = `${this.apiBaseUrl}/v1/claude_code/routines/${encodeURIComponent(
        credential.routineId
      )}/fire`;
      const response = await this.fetchFn(fireUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${credential.token}`,
          'anthropic-version': this.apiVersion,
          'anthropic-beta': this.routineBeta,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ text: fullPrompt }),
      });

      if (!response.ok) {
        const reason = await parseErrorMessage(response);
        throw new Error(`Claude Routine trigger failed (${response.status}): ${reason}`);
      }

      const data = (await response.json()) as RoutineFireResponse;
      const sessionId =
        data.claude_code_session_id ||
        data.session_id ||
        `${ROUTINE_ID_PREFIX}${credential.routineId}:${Date.now()}`;
      return { providerTaskId: sessionId };
    }

    const [agentId, environmentId] = await Promise.all([
      this.ensureAgentId(credential.apiKey, credential.agentId),
      this.ensureEnvironmentId(credential.apiKey, credential.environmentId),
    ]);

    const resources: Array<Record<string, unknown>> = [
      {
        type: 'github_repository',
        url: `https://github.com/${owner}/${repo}`,
        ...(input.repoAccessToken
          ? { authorization_token: input.repoAccessToken }
          : {}),
        checkout: {
          type: 'branch',
          name: input.baseBranch,
        },
      },
    ];

    const session = await this.requestJson<ManagedAgentsSession>(
      '/v1/sessions',
      {
        method: 'POST',
        headers: this.buildManagedAgentsHeaders(credential.apiKey),
        body: JSON.stringify({
          agent: agentId,
          environment_id: environmentId,
          title: `WalkieCodie: ${owner}/${repo}`,
          resources,
          initial_events: [
            {
              type: 'user.message',
              content: [{ type: 'text', text: fullPrompt }],
            },
          ],
        }),
      },
      'Claude Managed Agents session creation failed'
    );

    if (!session.id) {
      throw new Error('Claude Managed Agents API returned a session without an id');
    }

    return {
      providerTaskId: session.id,
    };
  }

  async reconcileInterruptedRuns(): Promise<number> {
    return this.cliOrchestrator.reconcileInterruptedRuns();
  }

  async getTaskStatus(
    providerTaskId: string,
    creds: ProviderCredentials,
    options?: { expectedRepoFullName?: string }
  ): Promise<TaskStatusResult> {
    if (providerTaskId.startsWith(CLAUDE_CLI_ID_PREFIX)) {
      return this.cliOrchestrator.getStatus(providerTaskId);
    }

    const credential = parseClaudeCredential(creds.token);
    if (credential.mode === 'claude_cli') {
      return this.cliOrchestrator.getStatus(providerTaskId);
    }
    if (
      credential.mode === 'routine_trigger' ||
      providerTaskId.startsWith(ROUTINE_ID_PREFIX)
    ) {
      const now = new Date().toISOString();
      return {
        status: 'in_progress',
        activityLog: [
          {
            id: `${providerTaskId}:routine:${now}`,
            type: 'status_change',
            message:
              'Claude Code Routine triggered; check GitHub pull requests or Claude web session for completion.',
            timestamp: now,
          },
        ],
      };
    }

    const headers = this.buildManagedAgentsHeaders(credential.apiKey);
    const session = await this.requestJson<ManagedAgentsSession>(
      `/v1/sessions/${encodeURIComponent(providerTaskId)}`,
      { method: 'GET', headers },
      'Claude Managed Agents session status check failed'
    );

    let events: ManagedAgentsSessionEvent[] = [];
    const eventsResp = await this.fetchFn(
      `${this.apiBaseUrl}/v1/sessions/${encodeURIComponent(providerTaskId)}/events?limit=50`,
      { method: 'GET', headers }
    );
    if (eventsResp.ok) {
      const eventsPayload = (await eventsResp.json()) as {
        data?: ManagedAgentsSessionEvent[];
      };
      events = Array.isArray(eventsPayload.data) ? eventsPayload.data : [];
    }

    const prUrl = extractLatestPrUrl(events, options?.expectedRepoFullName);
    const status = mapSessionStatus(session, events);
    const activityLog = mapEventsToActivityLog(
      providerTaskId,
      session,
      events,
      status,
      prUrl
    );

    return {
      status,
      prUrl,
      activityLog,
    };
  }

  async sendFollowup(
    providerTaskId: string,
    prompt: string,
    creds: ProviderCredentials,
    repoAccessToken?: string
  ): Promise<void> {
    if (providerTaskId.startsWith(CLAUDE_CLI_ID_PREFIX)) {
      await this.cliOrchestrator.sendFollowup(
        providerTaskId,
        prompt,
        repoAccessToken
      );
      return;
    }

    const credential = parseClaudeCredential(creds.token);
    if (credential.mode === 'claude_cli') {
      await this.cliOrchestrator.sendFollowup(
        providerTaskId,
        prompt,
        repoAccessToken
      );
      return;
    }
    if (credential.mode === 'routine_trigger') {
      throw new Error(
        'Webhook-only Claude Code Routines do not support mid-session follow-up events; configure an Anthropic API key instead.'
      );
    }

    await this.requestJson<unknown>(
      `/v1/sessions/${encodeURIComponent(providerTaskId)}/events`,
      {
        method: 'POST',
        headers: this.buildManagedAgentsHeaders(credential.apiKey),
        body: JSON.stringify({
          events: [
            {
              type: 'user.message',
              content: [{ type: 'text', text: prompt.trim() }],
            },
          ],
        }),
      },
      'Failed to send follow-up message to Claude session'
    );
  }

  async cancelTask(
    providerTaskId: string,
    creds: ProviderCredentials
  ): Promise<void> {
    if (providerTaskId.startsWith(CLAUDE_CLI_ID_PREFIX)) {
      this.cliOrchestrator.cancel(providerTaskId);
      return;
    }

    const credential = parseClaudeCredential(creds.token);
    if (credential.mode === 'claude_cli') {
      this.cliOrchestrator.cancel(providerTaskId);
      return;
    }
    if (credential.mode === 'routine_trigger') {
      throw new Error(
        'Webhook-only Claude Code Routines cannot be cancelled remotely via API.'
      );
    }

    const headers = this.buildManagedAgentsHeaders(credential.apiKey);
    await this.requestJson<unknown>(
      `/v1/sessions/${encodeURIComponent(providerTaskId)}/events`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          events: [{ type: 'user.interrupt' }],
        }),
      },
      'Failed to interrupt Claude session'
    );

    await this.fetchFn(
      `${this.apiBaseUrl}/v1/sessions/${encodeURIComponent(providerTaskId)}/archive`,
      {
        method: 'POST',
        headers,
      }
    );
  }
}
