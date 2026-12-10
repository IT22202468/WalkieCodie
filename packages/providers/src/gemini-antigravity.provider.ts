import os from 'node:os';
import path from 'node:path';
import type {
  GeminiQuotaStatus,
  ProviderCredentials,
  QuotaBucket,
} from '@walkie-codie/shared-types';
import {
  LocalGitCliOrchestrator,
  defaultCommandRunner,
  parseRepoFullName,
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

export type {
  CommandRunResult,
  CommandRunner,
  SpawnedCommandHandle,
} from './local-git-cli.runner.js';

export interface GeminiAntigravityProviderOptions {
  agyBin?: string;
  workspaceBaseDir?: string;
  apiBaseUrl?: string;
  sandboxImage?: string;
  fetchFn?: typeof fetch;
  runner?: CommandRunner;
  cliRunStore?: CliRunStore;
  workspaceManager?: GitWorkspaceManager;
}

export interface ParsedAntigravityConfig {
  model?: string;
  remoteAgent?: boolean;
}

interface AgyUsageJson {
  input_tokens?: number;
  output_tokens?: number;
  thinking_tokens?: number;
  cache_read_tokens?: number;
  total_tokens?: number;
}

interface AgyStreamJsonEvent {
  event?: string;
  conversation_id?: string;
  usage?: AgyUsageJson;
  result?: {
    conversation_id?: string;
    status?: string;
    response?: string;
    usage?: AgyUsageJson;
  };
}

interface AgyUsageCommandOutput {
  command?: {
    data?: {
      description?: string;
      groups?: Array<{
        name?: string;
        description?: string;
        buckets?: Array<{
          id?: string;
          name?: string;
          description?: string;
          window?: string;
          remaining_fraction?: number;
          reset_time?: string;
        }>;
      }>;
    };
  };
}

let cachedGeminiQuota: { data: GeminiQuotaStatus; expiresAt: number } | null = null;
const QUOTA_CACHE_TTL_MS = 60_000;

/**
 * Fetches live Gemini Antigravity account quota buckets via `agy usage --json`.
 */
export async function getGeminiAgyQuotaStatus(options: {
  agyBin?: string;
  runner?: CommandRunner;
  bypassCache?: boolean;
} = {}): Promise<GeminiQuotaStatus> {
  if (!options.runner && !options.bypassCache && cachedGeminiQuota && Date.now() < cachedGeminiQuota.expiresAt) {
    return cachedGeminiQuota.data;
  }

  try {
    const bin = await resolveAgyBinary(options.agyBin);
    const runner = options.runner ?? defaultCommandRunner();
    const handle = runner.run(bin, ['usage', '--json'], {});
    const timer = setTimeout(() => handle.cancel(), 20_000);
    const res = await handle.result.finally(() => clearTimeout(timer));

    if (res.exitCode !== 0 || !res.stdout.trim()) {
      return {
        available: false,
        buckets: [],
        reason: (res.stderr || `agy usage exited with ${res.exitCode}`).trim(),
      };
    }

    const parsed = JSON.parse(res.stdout.trim()) as AgyUsageCommandOutput;
    const data = parsed.command?.data;
    const primaryGroup = data?.groups?.[0];
    const buckets: QuotaBucket[] = (primaryGroup?.buckets ?? []).map((b, idx) => {
      const frac =
        typeof b.remaining_fraction === 'number'
          ? Math.max(0, Math.min(1, b.remaining_fraction))
          : 0;
      return {
        id: b.id ?? `bucket-${idx}`,
        name: b.name ?? b.window ?? 'Quota',
        window: b.window ?? 'unknown',
        remainingPercent: Math.round(frac * 1000) / 10,
        resetAt: b.reset_time ?? null,
        description: b.description ?? null,
      };
    });

    const result: GeminiQuotaStatus = {
      available: true,
      planLabel: primaryGroup?.name ?? 'Gemini Models',
      description: primaryGroup?.description ?? data?.description,
      buckets,
    };

    if (!options.runner) {
      cachedGeminiQuota = { data: result, expiresAt: Date.now() + QUOTA_CACHE_TTL_MS };
    }
    return result;
  } catch (err) {
    return {
      available: false,
      buckets: [],
      reason: err instanceof Error ? err.message : 'Unable to query agy usage',
    };
  }
}

const DEFAULT_AGY_MODEL = 'gemini-4-hydrogen-medium';
const DEFAULT_AGY_LIGHT_MODEL = 'gemini-4-hydrogen-low';
const DEFAULT_AGY_HIGH_MODEL = 'gemini-4-hydrogen-high';
const ALLOWED_MODEL_REGEX = /^[a-z0-9][a-z0-9._-]{1,64}$/i;

/**
 * Resolves the local Antigravity CLI (`agy`) binary path cleanly.
 */
export function resolveAgyBinary(explicitPath?: string): Promise<string> {
  return resolveCliBinary('agy', 'AGY_PATH', explicitPath);
}

/**
 * Parses credential configuration for the local Google AI Pro `agy` runner.
 * Accepts plain mode identifiers (`agy`, `pro`, `default`) or JSON `{ model?, remoteAgent? }`.
 */
export function parseAntigravityConfig(rawSecret: string): ParsedAntigravityConfig {
  const trimmed = rawSecret.trim();
  if (!trimmed) {
    throw new Error('Antigravity provider configuration cannot be empty');
  }

  if (!trimmed.startsWith('{')) {
    return {
      model:
        ALLOWED_MODEL_REGEX.test(trimmed) && trimmed.startsWith('gemini-')
          ? trimmed
          : DEFAULT_AGY_MODEL,
      remoteAgent: false,
    };
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    throw new Error('Invalid JSON in Gemini (Antigravity) credential configuration');
  }

  const rawModel = typeof parsed.model === 'string' ? parsed.model.trim() : '';
  if (rawModel && !ALLOWED_MODEL_REGEX.test(rawModel)) {
    throw new Error(`Invalid Antigravity model name "${rawModel}"`);
  }

  return {
    model: rawModel || DEFAULT_AGY_MODEL,
    remoteAgent: Boolean(parsed.remoteAgent),
  };
}

/**
 * Coding agent provider powered by the local Antigravity CLI (`agy`) and Google AI Pro account.
 */
export class GeminiAntigravityProvider implements AgentTaskProvider {
  readonly id = 'gemini_antigravity' as const;
  private readonly orchestrator: LocalGitCliOrchestrator;

  constructor(options: GeminiAntigravityProviderOptions = {}) {
    const explicitAgyBin = options.agyBin;
    this.orchestrator = new LocalGitCliOrchestrator({
      workspaceBaseDir:
        options.workspaceBaseDir ?? path.join(os.tmpdir(), 'walkiecodie-agy'),
      apiBaseUrl: options.apiBaseUrl,
      sandboxImage: options.sandboxImage,
      fetchFn: options.fetchFn,
      runner: options.runner,
      cliRunStore: options.cliRunStore,
      workspaceManager: options.workspaceManager,
      adapter: {
        providerId: 'gemini_antigravity',
        label: 'Antigravity CLI',
        idPrefix: 'agy_',
        gitAuthorName: 'WalkieCodie (Antigravity)',
        commitPrefix: 'WalkieCodie (Gemini)',
        prBodyHeader:
          'Generated via **WalkieCodie** using **Google Antigravity (Google AI Pro)**.',
        resolveBinary: () =>
          explicitAgyBin ? Promise.resolve(explicitAgyBin) : resolveAgyBinary(),
        buildArgs: ({ prompt, model, mode, effort, sessionId }) => [
          '-p',
          prompt,
          '--output-format',
          'stream-json',
          '--mode',
          mode === 'ask' ? 'plan' : 'auto',
          ...(mode === 'ask' ? [] : ['--dangerously-skip-permissions']),
          '--disable-slash-commands',
          '--effort',
          mode === 'ask' && effort === 'high' ? 'medium' : effort,
          ...(model ? ['--model', model] : []),
          ...(sessionId && mode !== 'ask' ? ['--conversation', sessionId] : []),
        ],
        parseOutputLine: (line, state) => {
          try {
            const parsed = JSON.parse(line) as AgyStreamJsonEvent;
            if (parsed.conversation_id && !state.sessionId) {
              state.sessionId = parsed.conversation_id;
            }
            if (parsed.event === 'result' && parsed.result) {
              if (parsed.result.conversation_id) {
                state.sessionId = parsed.result.conversation_id;
              }
              if (typeof parsed.result.response === 'string') {
                state.finalResponse = parsed.result.response.trim();
              }
              const rawUsage = parsed.result.usage ?? parsed.usage;
              if (rawUsage) {
                const inputTokens = rawUsage.input_tokens ?? 0;
                const outputTokens = rawUsage.output_tokens ?? 0;
                const thinkingTokens = rawUsage.thinking_tokens ?? 0;
                const cacheReadTokens = rawUsage.cache_read_tokens ?? 0;
                const totalTokens =
                  rawUsage.total_tokens ??
                  inputTokens + outputTokens + thinkingTokens + cacheReadTokens;
                state.tokenUsage = {
                  inputTokens,
                  outputTokens,
                  thinkingTokens,
                  cacheReadTokens,
                  totalTokens,
                  costUsd: 0,
                };
              }
            }
          } catch {
            // ignore non-JSON diagnostic lines
          }
        },
      },
    });
  }

  async createTask(input: CreateTaskInput): Promise<{ providerTaskId: string }> {
    parseRepoFullName(input.repoFullName);
    const config = parseAntigravityConfig(input.userCredentials.token);
    const mode = input.mode ?? 'edit';
    const effort = input.effort ?? (mode === 'ask' ? 'low' : 'medium');
    const resolvedModel =
      input.model?.trim() ||
      (mode === 'ask' || effort === 'low'
        ? DEFAULT_AGY_LIGHT_MODEL
        : effort === 'high'
          ? DEFAULT_AGY_HIGH_MODEL
          : config.model);
    return this.orchestrator.startTask({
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

  async reconcileInterruptedRuns(): Promise<number> {
    return this.orchestrator.reconcileInterruptedRuns();
  }

  async getTaskStatus(
    providerTaskId: string,
    _creds: ProviderCredentials
  ): Promise<TaskStatusResult> {
    return this.orchestrator.getStatus(providerTaskId);
  }

  async sendFollowup(
    providerTaskId: string,
    prompt: string,
    _creds: ProviderCredentials,
    repoAccessToken?: string
  ): Promise<void> {
    await this.orchestrator.sendFollowup(providerTaskId, prompt, repoAccessToken);
  }

  async cancelTask(
    providerTaskId: string,
    _creds: ProviderCredentials
  ): Promise<void> {
    await this.orchestrator.cancel(providerTaskId);
  }
}
