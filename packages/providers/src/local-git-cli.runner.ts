import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { access, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { TaskActivityEvent, TaskStatus } from '@walkie-codie/shared-types';
import type { TaskStatusResult } from './provider.interface.js';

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

export interface LocalCliRunContext {
  id: string;
  repoFullName: string;
  baseBranch: string;
  branchName: string;
  repoDir: string;
  repoAccessToken?: string;
  model?: string;
  status: TaskStatus;
  sessionId?: string;
  prUrl?: string;
  activityLog: TaskActivityEvent[];
  activeHandle?: SpawnedCommandHandle;
  cancelled: boolean;
}

export interface LocalCliTurnAdapter {
  label: string;
  idPrefix: string;
  gitAuthorName: string;
  commitPrefix: string;
  prBodyHeader: string;
  resolveBinary: () => Promise<string>;
  buildArgs: (params: {
    prompt: string;
    model?: string;
    sessionId?: string;
  }) => string[];
  parseOutputLine: (
    line: string,
    state: { sessionId?: string; finalResponse: string }
  ) => void;
}

const DEFAULT_GITHUB_API_BASE_URL = 'https://api.github.com';

export function defaultCommandRunner(): CommandRunner {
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
 * Resolves a local CLI executable by checking explicit override, env var, and common macOS/Linux paths.
 */
export async function resolveCliBinary(
  binaryName: string,
  envVarName?: string,
  explicitPath?: string
): Promise<string> {
  const candidates = [
    explicitPath,
    envVarName ? process.env[envVarName] : undefined,
    path.join(os.homedir(), '.local', 'bin', binaryName),
    `/opt/homebrew/bin/${binaryName}`,
    `/usr/local/bin/${binaryName}`,
  ].filter((item): item is string => Boolean(item && item.trim()));

  for (const candidate of candidates) {
    try {
      await access(candidate, fsConstants.X_OK);
      return candidate;
    } catch {
      // try next candidate
    }
  }

  return binaryName;
}

export function parseRepoFullName(repoFullName: string): { owner: string; repo: string } {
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
 * Shared runner for local subscription-backed CLIs (`agy`, `claude`) that clones a GitHub repo
 * into a temp directory, runs the agent CLI non-interactively, commits/pushes changes, and opens a PR.
 */
export class LocalGitCliOrchestrator {
  private readonly workspaceBaseDir: string;
  private readonly apiBaseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly runner: CommandRunner;
  private readonly adapter: LocalCliTurnAdapter;
  private readonly runs = new Map<string, LocalCliRunContext>();

  constructor(options: {
    workspaceBaseDir: string;
    apiBaseUrl?: string;
    fetchFn?: typeof fetch;
    runner?: CommandRunner;
    adapter: LocalCliTurnAdapter;
  }) {
    this.workspaceBaseDir = options.workspaceBaseDir;
    this.apiBaseUrl = (options.apiBaseUrl ?? DEFAULT_GITHUB_API_BASE_URL).replace(/\/+$/, '');
    this.fetchFn = options.fetchFn ?? fetch;
    this.runner = options.runner ?? defaultCommandRunner();
    this.adapter = options.adapter;
  }

  private pushActivity(
    run: LocalCliRunContext,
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
    run: LocalCliRunContext,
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

  private async invokeTurn(
    run: LocalCliRunContext,
    prompt: string,
    sessionId?: string
  ): Promise<string> {
    const bin = await this.adapter.resolveBinary();
    const args = this.adapter.buildArgs({ prompt, model: run.model, sessionId });

    const parseState: { sessionId?: string; finalResponse: string } = {
      sessionId: run.sessionId,
      finalResponse: '',
    };

    const handle = this.runner.run(bin, args, {
      cwd: run.repoDir,
      onStdoutLine: (line) => {
        this.adapter.parseOutputLine(line, parseState);
        if (parseState.sessionId && !run.sessionId) {
          run.sessionId = parseState.sessionId;
        }
      },
    });
    run.activeHandle = handle;
    const res = await handle.result;
    run.activeHandle = undefined;

    if (parseState.sessionId) {
      run.sessionId = parseState.sessionId;
    }

    if (run.cancelled) {
      return '';
    }

    if (res.exitCode !== 0) {
      const detail = scrubToken(
        (res.stderr || res.stdout || `exit code ${res.exitCode}`).trim(),
        run.repoAccessToken
      );
      throw new Error(`${this.adapter.label} exited with ${res.exitCode}: ${detail}`);
    }

    return parseState.finalResponse;
  }

  private async commitPushAndEnsurePr(
    run: LocalCliRunContext,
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
      ['commit', '-m', `${this.adapter.commitPrefix}: ${summarizePromptTitle(promptSummary)}`],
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
              this.adapter.prBodyHeader,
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
    run: LocalCliRunContext,
    prompt: string
  ): Promise<void> {
    try {
      run.status = 'in_progress';
      await mkdir(path.dirname(run.repoDir), { recursive: true });
      this.pushActivity(
        run,
        'activity',
        `Cloning ${run.repoFullName} (${run.baseBranch}) into isolated ${this.adapter.label} workspace...`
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
        ['config', 'user.name', this.adapter.gitAuthorName],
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
        `Running ${this.adapter.label}${run.model ? ` (${run.model})` : ''}...`
      );

      const agentResponse = await this.invokeTurn(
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
        `${this.adapter.label} finished edits (${run.status})`,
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
    run: LocalCliRunContext,
    prompt: string
  ): Promise<void> {
    try {
      run.status = 'in_progress';
      this.pushActivity(run, 'activity', `Running ${this.adapter.label} follow-up turn...`);
      const agentResponse = await this.invokeTurn(run, prompt.trim(), run.sessionId);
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
        `${this.adapter.label} follow-up finished (${run.status})`
      );
    } catch (err) {
      if (run.cancelled) return;
      run.status = 'failed';
      const msg = err instanceof Error ? err.message : String(err);
      this.pushActivity(run, 'error', msg);
    }
  }

  async startTask(params: {
    repoFullName: string;
    baseBranch: string;
    prompt: string;
    repoAccessToken?: string;
    model?: string;
  }): Promise<{ providerTaskId: string }> {
    parseRepoFullName(params.repoFullName);
    const runId = `${this.adapter.idPrefix}${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const run: LocalCliRunContext = {
      id: runId,
      repoFullName: params.repoFullName,
      baseBranch: params.baseBranch,
      branchName: `walkiecodie/${runId}`,
      repoDir: path.join(this.workspaceBaseDir, runId, 'repo'),
      repoAccessToken: params.repoAccessToken,
      model: params.model,
      status: 'queued',
      activityLog: [],
      cancelled: false,
    };
    this.runs.set(runId, run);

    void this.executeInitialRun(run, params.prompt);
    return { providerTaskId: runId };
  }

  getStatus(providerTaskId: string): TaskStatusResult {
    const run = this.runs.get(providerTaskId);
    if (!run) {
      return {
        status: 'failed',
        activityLog: [
          {
            id: `${providerTaskId}:missing:${Date.now()}`,
            type: 'error',
            message: `${this.adapter.label} worker session no longer exists in backend memory (backend may have restarted).`,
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

  sendFollowup(providerTaskId: string, prompt: string): void {
    const run = this.runs.get(providerTaskId);
    if (!run) {
      throw new Error(
        `Cannot send follow-up: ${this.adapter.label} workspace is not active in memory.`
      );
    }
    if (run.status === 'in_progress' || run.status === 'queued') {
      throw new Error(
        `Wait for the current ${this.adapter.label} turn to finish before sending a follow-up.`
      );
    }

    run.cancelled = false;
    void this.executeFollowupTurn(run, prompt);
  }

  cancel(providerTaskId: string): void {
    const run = this.runs.get(providerTaskId);
    if (!run) {
      return;
    }
    run.cancelled = true;
    run.activeHandle?.cancel();
    run.status = 'cancelled';
    this.pushActivity(run, 'status_change', `${this.adapter.label} task cancelled by user.`);
  }
}
