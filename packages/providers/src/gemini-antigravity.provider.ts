import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { access, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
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

export interface CommandRunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface SpawnedCommandHandle {
  cancel: () => void;
  result: Promise<CommandRunResult>;
}

export interface CommandRunner {
  run(
    command: string,
    args: string[],
    options: {
      cwd?: string;
      onStdoutLine?: (line: string) => void;
      onStderrLine?: (line: string) => void;
    }
  ): SpawnedCommandHandle;
}

export interface GeminiAntigravityProviderOptions {
  agyBin?: string;
  workspaceBaseDir?: string;
  apiBaseUrl?: string;
  fetchFn?: typeof fetch;
  runner?: CommandRunner;
}

export interface ParsedAntigravityConfig {
  model?: string;
  remoteAgent?: boolean;
}

interface AntigravityRunState {
  id: string;
  repoFullName: string;
  baseBranch: string;
  branchName: string;
  repoDir: string;
  repoAccessToken?: string;
  config: ParsedAntigravityConfig;
  status: TaskStatus;
  conversationId?: string;
  prUrl?: string;
  activityLog: TaskActivityEvent[];
  activeHandle?: SpawnedCommandHandle;
  cancelled: boolean;
}

interface StreamJsonEvent {
  event?: string;
  conversation_id?: string;
  step_update?: {
    conversation_id?: string;
    step_index?: number;
    state?: string;
    step_type?: string;
    text_delta?: string;
    tool_name?: string;
  };
  result?: {
    conversation_id?: string;
    status?: string;
    response?: string;
  };
}

const DEFAULT_GITHUB_API_BASE_URL = 'https://api.github.com';
const DEFAULT_AGY_MODEL = 'gemini-4-hydrogen-medium';
const ALLOWED_MODEL_REGEX = /^[a-z0-9][a-z0-9._-]{1,64}$/i;

function defaultCommandRunner(): CommandRunner {
  return {
    run(command, args, options) {
      const child = spawn(command, args, {
        cwd: options.cwd,
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';
      let stdoutBuf = '';
      let stderrBuf = '';

      const flushLines = (
        chunk: string,
        currentBuf: string,
        handler?: (line: string) => void
      ): string => {
        const combined = currentBuf + chunk;
        const lines = combined.split(/\r?\n/);
        const remainder = lines.pop() ?? '';
        if (handler) {
          for (const line of lines) {
            if (line.trim()) handler(line);
          }
        }
        return remainder;
      };

      child.stdout?.on('data', (buf: Buffer) => {
        const str = buf.toString('utf8');
        stdout += str;
        stdoutBuf = flushLines(str, stdoutBuf, options.onStdoutLine);
      });

      child.stderr?.on('data', (buf: Buffer) => {
        const str = buf.toString('utf8');
        stderr += str;
        stderrBuf = flushLines(str, stderrBuf, options.onStderrLine);
      });

      const result = new Promise<CommandRunResult>((resolve, reject) => {
        child.on('error', reject);
        child.on('close', (code) => {
          if (stdoutBuf.trim() && options.onStdoutLine) {
            options.onStdoutLine(stdoutBuf.trim());
          }
          if (stderrBuf.trim() && options.onStderrLine) {
            options.onStderrLine(stderrBuf.trim());
          }
          resolve({
            exitCode: code ?? 1,
            stdout,
            stderr,
          });
        });
      });

      return {
        cancel: () => {
          if (!child.killed) {
            child.kill('SIGTERM');
          }
        },
        result,
      };
    },
  };
}

/**
 * Resolves the local Antigravity CLI (`agy`) binary path cleanly.
 */
export async function resolveAgyBinary(explicitPath?: string): Promise<string> {
  const candidates = [
    explicitPath,
    process.env.AGY_PATH,
    path.join(os.homedir(), '.local', 'bin', 'agy'),
    '/opt/homebrew/bin/agy',
    '/usr/local/bin/agy',
  ].filter((item): item is string => Boolean(item && item.trim()));

  for (const candidate of candidates) {
    try {
      await access(candidate, fsConstants.X_OK);
      return candidate;
    } catch {
      // try next candidate
    }
  }

  return 'agy';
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
      model: ALLOWED_MODEL_REGEX.test(trimmed) && trimmed.startsWith('gemini-')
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

function buildGitAuthHeaderArg(token: string): string {
  const encoded = Buffer.from(`x-access-token:${token}`, 'utf8').toString('base64');
  return `http.https://github.com/.extraheader=AUTHORIZATION: basic ${encoded}`;
}

function scrubToken(text: string, token?: string): string {
  if (!token) return text;
  const encoded = Buffer.from(`x-access-token:${token}`, 'utf8').toString('base64');
  return text.split(token).join('[REDACTED]').split(encoded).join('[REDACTED]');
}

function summarizePromptTitle(prompt: string): string {
  const singleLine = prompt.trim().replace(/\s+/g, ' ');
  return singleLine.length > 68 ? `${singleLine.slice(0, 65)}...` : singleLine;
}

/**
 * Coding agent provider powered by the local Antigravity CLI (`agy`) and Google AI Pro account.
 * Clones the GitHub repo into an isolated temp directory, executes `agy` non-interactively,
 * commits/pushes changes, and opens a GitHub Pull Request for mobile review.
 */
export class GeminiAntigravityProvider implements AgentTaskProvider {
  readonly id = 'gemini_antigravity' as const;
  private readonly explicitAgyBin?: string;
  private readonly workspaceBaseDir: string;
  private readonly apiBaseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly runner: CommandRunner;
  private readonly runs = new Map<string, AntigravityRunState>();

  constructor(options: GeminiAntigravityProviderOptions = {}) {
    this.explicitAgyBin = options.agyBin;
    this.workspaceBaseDir =
      options.workspaceBaseDir ?? path.join(os.tmpdir(), 'walkiecodie-agy');
    this.apiBaseUrl = (options.apiBaseUrl ?? DEFAULT_GITHUB_API_BASE_URL).replace(/\/+$/, '');
    this.fetchFn = options.fetchFn ?? fetch;
    this.runner = options.runner ?? defaultCommandRunner();
  }

  private pushActivity(
    run: AntigravityRunState,
    type: string,
    message: string,
    data?: Record<string, unknown>
  ): void {
    run.activityLog.push({
      id: `${run.id}:evt:${run.activityLog.length}:${Date.now()}`,
      type,
      message: scrubToken(message, run.repoAccessToken),
      timestamp: new Date().toISOString(),
      ...(data ? { data } : {}),
    });
  }

  private async runChecked(
    run: AntigravityRunState,
    command: string,
    args: string[],
    cwd?: string
  ): Promise<CommandRunResult> {
    const handle = this.runner.run(command, args, { cwd });
    run.activeHandle = handle;
    const res = await handle.result;
    run.activeHandle = undefined;
    if (res.exitCode !== 0) {
      const detail = scrubToken(
        (res.stderr || res.stdout || `exit code ${res.exitCode}`).trim(),
        run.repoAccessToken
      );
      throw new Error(`${path.basename(command)} failed (${res.exitCode}): ${detail}`);
    }
    return res;
  }

  private async invokeAgyTurn(
    run: AntigravityRunState,
    prompt: string,
    conversationId?: string
  ): Promise<string> {
    const agyBin = this.explicitAgyBin ?? (await resolveAgyBinary());
    const args = [
      '-p',
      prompt,
      '--output-format',
      'stream-json',
      '--mode',
      'auto',
      '--dangerously-skip-permissions',
      '--disable-slash-commands',
      ...(run.config.model ? ['--model', run.config.model] : []),
      ...(conversationId ? ['--conversation', conversationId] : []),
    ];

    let finalResponse = '';
    const handle = this.runner.run(agyBin, args, {
      cwd: run.repoDir,
      onStdoutLine: (line) => {
        try {
          const parsed = JSON.parse(line) as StreamJsonEvent;
          if (parsed.conversation_id && !run.conversationId) {
            run.conversationId = parsed.conversation_id;
          }
          if (parsed.event === 'result' && parsed.result) {
            if (parsed.result.conversation_id) {
              run.conversationId = parsed.result.conversation_id;
            }
            if (typeof parsed.result.response === 'string') {
              finalResponse = parsed.result.response.trim();
            }
          }
        } catch {
          // ignore non-JSON diagnostic lines (e.g. CLI startup warning)
        }
      },
    });
    run.activeHandle = handle;
    const res = await handle.result;
    run.activeHandle = undefined;

    if (run.cancelled) {
      return '';
    }

    if (res.exitCode !== 0) {
      const detail = scrubToken(
        (res.stderr || res.stdout || `exit code ${res.exitCode}`).trim(),
        run.repoAccessToken
      );
      throw new Error(`Antigravity CLI exited with ${res.exitCode}: ${detail}`);
    }

    return finalResponse;
  }

  private async commitPushAndEnsurePr(
    run: AntigravityRunState,
    promptSummary: string,
    agentSummary: string
  ): Promise<boolean> {
    const statusRes = await this.runChecked(
      run,
      'git',
      ['status', '--porcelain'],
      run.repoDir
    );

    if (!statusRes.stdout.trim()) {
      return false;
    }

    await this.runChecked(run, 'git', ['add', '-A'], run.repoDir);
    await this.runChecked(
      run,
      'git',
      ['commit', '-m', `WalkieCodie (Gemini): ${summarizePromptTitle(promptSummary)}`],
      run.repoDir
    );

    const token = run.repoAccessToken;
    const pushArgs = token
      ? ['-c', buildGitAuthHeaderArg(token), 'push', '-u', 'origin', run.branchName]
      : ['push', '-u', 'origin', run.branchName];
    await this.runChecked(run, 'git', pushArgs, run.repoDir);

    if (!run.prUrl && token) {
      const { owner, repo } = parseRepoFullName(run.repoFullName);
      const prResponse = await this.fetchFn(
        `${this.apiBaseUrl}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls`,
        {
          method: 'POST',
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${token}`,
            'X-GitHub-Api-Version': '2026-03-10',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            title: summarizePromptTitle(promptSummary),
            head: run.branchName,
            base: run.baseBranch,
            body: [
              'Generated via **WalkieCodie** using **Google Antigravity (Google AI Pro)**.',
              '',
              agentSummary ? `### Agent Summary\n${agentSummary.slice(0, 2000)}` : '',
            ]
              .filter(Boolean)
              .join('\n'),
          }),
        }
      );

      if (!prResponse.ok) {
        const bodyText = await prResponse.text();
        throw new Error(
          `Failed to open GitHub PR (${prResponse.status}): ${scrubToken(bodyText, token)}`
        );
      }

      const prJson = (await prResponse.json()) as { html_url?: string };
      if (prJson.html_url) {
        run.prUrl = prJson.html_url;
        this.pushActivity(run, 'pr_opened', `Opened PR: ${prJson.html_url}`, {
          prUrl: prJson.html_url,
        });
      }
    }

    return true;
  }

  private async executeInitialRun(
    run: AntigravityRunState,
    prompt: string
  ): Promise<void> {
    try {
      run.status = 'in_progress';
      await mkdir(path.dirname(run.repoDir), { recursive: true });
      this.pushActivity(
        run,
        'activity',
        `Cloning ${run.repoFullName} (${run.baseBranch}) into isolated Antigravity workspace...`
      );

      const { owner, repo } = parseRepoFullName(run.repoFullName);
      const cloneUrl = `https://github.com/${owner}/${repo}.git`;
      const cloneArgs = [
        ...(run.repoAccessToken
          ? ['-c', buildGitAuthHeaderArg(run.repoAccessToken)]
          : []),
        'clone',
        '--depth=1',
        '--branch',
        run.baseBranch,
        cloneUrl,
        run.repoDir,
      ];

      await this.runChecked(run, 'git', cloneArgs);
      if (run.cancelled) return;

      await this.runChecked(
        run,
        'git',
        ['checkout', '-b', run.branchName],
        run.repoDir
      );
      await this.runChecked(
        run,
        'git',
        ['config', 'user.name', 'WalkieCodie (Antigravity)'],
        run.repoDir
      );
      await this.runChecked(
        run,
        'git',
        ['config', 'user.email', 'walkiecodie-bot@users.noreply.github.com'],
        run.repoDir
      );

      this.pushActivity(
        run,
        'activity',
        `Running Antigravity CLI (${run.config.model ?? DEFAULT_AGY_MODEL})...`
      );

      const agentResponse = await this.invokeAgyTurn(
        run,
        [
          `Repository: ${run.repoFullName} (branch ${run.branchName}, forked from ${run.baseBranch}).`,
          'Make the requested code changes directly in this workspace and run relevant verification checks if practical. Do not push or create PRs yourself—WalkieCodie handles commit/push/PR.',
          '',
          `Task:\n${prompt.trim()}`,
        ].join('\n')
      );

      if (run.cancelled) return;

      if (agentResponse) {
        this.pushActivity(
          run,
          'activity',
          agentResponse.length > 240
            ? `${agentResponse.slice(0, 237)}...`
            : agentResponse
        );
      }

      const pushed = await this.commitPushAndEnsurePr(run, prompt, agentResponse);
      if (run.cancelled) return;

      run.status = pushed || run.prUrl ? 'awaiting_review' : 'completed';
      this.pushActivity(
        run,
        'status_change',
        `Antigravity run finished (${run.status})`,
        run.prUrl ? { prUrl: run.prUrl } : undefined
      );
    } catch (err) {
      if (run.cancelled) return;
      run.status = 'failed';
      const msg = err instanceof Error ? err.message : String(err);
      this.pushActivity(run, 'error', msg);
    }
  }

  private async executeFollowupTurn(
    run: AntigravityRunState,
    prompt: string
  ): Promise<void> {
    try {
      run.status = 'in_progress';
      this.pushActivity(run, 'activity', 'Running Antigravity follow-up turn...');
      const agentResponse = await this.invokeAgyTurn(
        run,
        prompt.trim(),
        run.conversationId
      );
      if (run.cancelled) return;

      if (agentResponse) {
        this.pushActivity(
          run,
          'activity',
          agentResponse.length > 240
            ? `${agentResponse.slice(0, 237)}...`
            : agentResponse
        );
      }

      const pushed = await this.commitPushAndEnsurePr(run, prompt, agentResponse);
      if (run.cancelled) return;

      run.status = pushed || run.prUrl ? 'awaiting_review' : 'completed';
      this.pushActivity(run, 'status_change', `Antigravity follow-up finished (${run.status})`);
    } catch (err) {
      if (run.cancelled) return;
      run.status = 'failed';
      const msg = err instanceof Error ? err.message : String(err);
      this.pushActivity(run, 'error', msg);
    }
  }

  async createTask(input: CreateTaskInput): Promise<{ providerTaskId: string }> {
    parseRepoFullName(input.repoFullName);
    const config = parseAntigravityConfig(input.userCredentials.token);

    const runId = `agy_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const run: AntigravityRunState = {
      id: runId,
      repoFullName: input.repoFullName,
      baseBranch: input.baseBranch,
      branchName: `walkiecodie/${runId}`,
      repoDir: path.join(this.workspaceBaseDir, runId, 'repo'),
      repoAccessToken: input.repoAccessToken,
      config,
      status: 'queued',
      activityLog: [],
      cancelled: false,
    };
    this.runs.set(runId, run);

    void this.executeInitialRun(run, input.prompt);

    return { providerTaskId: runId };
  }

  async getTaskStatus(
    providerTaskId: string,
    _creds: ProviderCredentials
  ): Promise<TaskStatusResult> {
    const run = this.runs.get(providerTaskId);
    if (!run) {
      return {
        status: 'failed',
        activityLog: [
          {
            id: `${providerTaskId}:missing:${Date.now()}`,
            type: 'error',
            message:
              'Antigravity worker session no longer exists in backend memory (backend may have restarted).',
            timestamp: new Date().toISOString(),
          },
        ],
      };
    }

    return {
      status: run.status,
      prUrl: run.prUrl,
      activityLog: [...run.activityLog],
    };
  }

  async sendFollowup(
    providerTaskId: string,
    prompt: string,
    _creds: ProviderCredentials
  ): Promise<void> {
    const run = this.runs.get(providerTaskId);
    if (!run) {
      throw new Error(
        'Cannot send follow-up: Antigravity session workspace is not active in memory.'
      );
    }
    if (run.status === 'in_progress' || run.status === 'queued') {
      throw new Error('Wait for the current Antigravity turn to finish before sending a follow-up.');
    }

    run.cancelled = false;
    void this.executeFollowupTurn(run, prompt);
  }

  async cancelTask(
    providerTaskId: string,
    _creds: ProviderCredentials
  ): Promise<void> {
    const run = this.runs.get(providerTaskId);
    if (!run) {
      return;
    }
    run.cancelled = true;
    run.activeHandle?.cancel();
    run.status = 'cancelled';
    this.pushActivity(run, 'status_change', 'Antigravity task cancelled by user.');
  }
}
