import os from 'node:os';
import path from 'node:path';
import type { ProviderCredentials } from '@walkie-codie/shared-types';
import {
  LocalGitCliOrchestrator,
  parseRepoFullName,
  resolveCliBinary,
  type CliRunStore,
  type CommandRunner,
} from './local-git-cli.runner.js';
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
  fetchFn?: typeof fetch;
  runner?: CommandRunner;
  cliRunStore?: CliRunStore;
}

export interface ParsedAntigravityConfig {
  model?: string;
  remoteAgent?: boolean;
}

interface AgyStreamJsonEvent {
  event?: string;
  conversation_id?: string;
  result?: {
    conversation_id?: string;
    status?: string;
    response?: string;
  };
}

const DEFAULT_AGY_MODEL = 'gemini-4-hydrogen-medium';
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
      fetchFn: options.fetchFn,
      runner: options.runner,
      cliRunStore: options.cliRunStore,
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
        buildArgs: ({ prompt, model, sessionId }) => [
          '-p',
          prompt,
          '--output-format',
          'stream-json',
          '--mode',
          'auto',
          '--dangerously-skip-permissions',
          '--disable-slash-commands',
          ...(model ? ['--model', model] : []),
          ...(sessionId ? ['--conversation', sessionId] : []),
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
    return this.orchestrator.startTask({
      userId: input.userId,
      repoFullName: input.repoFullName,
      baseBranch: input.baseBranch,
      prompt: input.prompt,
      repoAccessToken: input.repoAccessToken,
      model: input.model?.trim() || config.model,
    });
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

  async reconcileInterruptedRuns(): Promise<number> {
    return this.orchestrator.reconcileInterruptedRuns();
  }
}
