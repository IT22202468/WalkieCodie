import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  CliRunRecord,
  ProviderId,
  TaskActivityEvent,
  TaskEffort,
  TaskMode,
  TaskStatus,
  TaskTokenUsage,
} from '@walkie-codie/shared-types';
import { GitWorkspaceManager, withGitAskpassEnv } from './git-workspace.manager.js';
import type { TaskStatusResult } from './provider.interface.js';
import { buildCompactRepoMap } from './repo-map.builder.js';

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
      env?: NodeJS.ProcessEnv;
      onStdoutLine?: (line: string) => void;
      onStderrLine?: (line: string) => void;
    }
  ): SpawnedCommandHandle;
}

const SAFE_CHILD_ENV_KEYS = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TERM',
  'TMPDIR',
  'SHELL',
  'XDG_CONFIG_HOME',
  'XDG_DATA_HOME',
  'XDG_CACHE_HOME',
] as const;

/**
 * Constructs a stripped child-process environment so spawned CLI agents and git commands
 * never inherit backend secrets (`DATABASE_URL`, `JWT_SECRET`, OAuth/Firebase keys, etc.).
 */
export function buildSafeChildEnv(
  extraEnv?: NodeJS.ProcessEnv,
  sourceEnv: NodeJS.ProcessEnv = process.env
): NodeJS.ProcessEnv {
  const safe: NodeJS.ProcessEnv = {};
  for (const key of SAFE_CHILD_ENV_KEYS) {
    const val = sourceEnv[key];
    if (val !== undefined) {
      safe[key] = val;
    }
  }
  if (extraEnv) {
    for (const [key, val] of Object.entries(extraEnv)) {
      if (val !== undefined) {
        safe[key] = val;
      }
    }
  }
  return safe;
}

export interface CliRunStore {
  saveRun(record: CliRunRecord): Promise<void>;
  getRun(runId: string): Promise<CliRunRecord | null>;
  markInterruptedRunsFailed?(provider: ProviderId, message: string): Promise<number>;
}

export interface LocalCliRunContext {
  id: string;
  userId?: string | null;
  provider: ProviderId;
  repoFullName: string;
  baseBranch: string;
  branchName: string;
  mirrorDir: string;
  repoDir: string;
  repoAccessToken?: string;
  model?: string;
  mode: TaskMode;
  effort: TaskEffort;
  status: TaskStatus;
  sessionId?: string;
  prUrl?: string;
  activityLog: TaskActivityEvent[];
  tokenUsage?: TaskTokenUsage;
  activeHandle?: SpawnedCommandHandle;
  cancelled: boolean;
  hydratedFromStore?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LocalCliTurnAdapter {
  providerId: ProviderId;
  label: string;
  idPrefix: string;
  gitAuthorName: string;
  commitPrefix: string;
  prBodyHeader: string;
  resolveBinary: () => Promise<string>;
  buildArgs: (params: {
    prompt: string;
    model?: string;
    mode: TaskMode;
    effort: TaskEffort;
    sessionId?: string;
  }) => string[];
  parseOutputLine: (
    line: string,
    state: {
      sessionId?: string;
      finalResponse: string;
      tokenUsage?: TaskTokenUsage;
    }
  ) => void;
}

const DEFAULT_GITHUB_API_BASE_URL = 'https://api.github.com';

export function defaultCommandRunner(): CommandRunner {
  return {
    run(command, args, options) {
      const child = spawn(command, args, {
        cwd: options.cwd,
        env: buildSafeChildEnv(options.env),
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
 * Shared runner for local subscription-backed CLIs (`agy`, `claude`) that uses a cached git mirror +
 * isolated `git worktree` checkouts, injects a zero-LLM compact repo map on initial turns, and
 * supports both edit/PR workflows and read-only `ask` mode.
 */
export class LocalGitCliOrchestrator {
  private readonly workspaceBaseDir: string;
  private readonly apiBaseUrl: string;
  private readonly sandboxImage?: string;
  private readonly fetchFn: typeof fetch;
  private readonly runner: CommandRunner;
  private readonly adapter: LocalCliTurnAdapter;
  private readonly cliRunStore?: CliRunStore;
  private readonly workspaceManager: GitWorkspaceManager;
  private readonly runs = new Map<string, LocalCliRunContext>();
  private readonly persistQueue = new Map<string, Promise<void>>();

  constructor(options: {
    workspaceBaseDir: string;
    apiBaseUrl?: string;
    sandboxImage?: string;
    fetchFn?: typeof fetch;
    runner?: CommandRunner;
    cliRunStore?: CliRunStore;
    workspaceManager?: GitWorkspaceManager;
    adapter: LocalCliTurnAdapter;
  }) {
    this.workspaceBaseDir = options.workspaceBaseDir;
    this.apiBaseUrl = (options.apiBaseUrl ?? DEFAULT_GITHUB_API_BASE_URL).replace(/\/+$/, '');
    this.sandboxImage = options.sandboxImage?.trim() || undefined;
    this.fetchFn = options.fetchFn ?? fetch;
    this.runner = options.runner ?? defaultCommandRunner();
    this.cliRunStore = options.cliRunStore;
    this.workspaceManager = options.workspaceManager ?? new GitWorkspaceManager();
    this.adapter = options.adapter;
  }

  private toRecord(run: LocalCliRunContext): CliRunRecord {
    return {
      id: run.id,
      userId: run.userId ?? null,
      provider: run.provider,
      repoFullName: run.repoFullName,
      baseBranch: run.baseBranch,
      branchName: run.branchName,
      repoDir: run.repoDir,
      sessionId: run.sessionId ?? null,
      model: run.model ?? null,
      mode: run.mode,
      effort: run.effort,
      status: run.status,
      prUrl: run.prUrl ?? null,
      activityLog: [...run.activityLog],
      ...(run.tokenUsage ? { tokenUsage: run.tokenUsage } : {}),
      createdAt: run.createdAt,
      updatedAt: run.updatedAt,
    };
  }

  private schedulePersist(run: LocalCliRunContext): Promise<void> {
    if (!this.cliRunStore) {
      return Promise.resolve();
    }

    run.updatedAt = new Date().toISOString();
    const snapshot = this.toRecord(run);
    const store = this.cliRunStore;
    const prev = this.persistQueue.get(run.id) ?? Promise.resolve();
    const next = prev
      .catch(() => {})
      .then(() => store.saveRun(snapshot))
      .catch((err) => {
        console.warn(`[LocalGitCliOrchestrator] Failed to persist run ${run.id}:`, err);
      });
    this.persistQueue.set(run.id, next);
    return next;
  }

  private async getOrHydrateRun(
    providerTaskId: string
  ): Promise<LocalCliRunContext | null> {
    const existing = this.runs.get(providerTaskId);
    if (existing) {
      return existing;
    }
    if (!this.cliRunStore) {
      return null;
    }

    const stored = await this.cliRunStore.getRun(providerTaskId);
    if (!stored) {
      return null;
    }

    const now = new Date().toISOString();
    const hydrated: LocalCliRunContext = {
      id: stored.id,
      userId: stored.userId ?? null,
      provider: stored.provider,
      repoFullName: stored.repoFullName,
      baseBranch: stored.baseBranch,
      branchName: stored.branchName,
      mirrorDir: GitWorkspaceManager.mirrorPathForRepo(
        this.workspaceBaseDir,
        stored.repoFullName,
        stored.userId
      ),
      repoDir: stored.repoDir,
      model: stored.model ?? undefined,
      mode: stored.mode ?? 'edit',
      effort: stored.effort ?? 'medium',
      status: stored.status,
      sessionId: stored.sessionId ?? undefined,
      prUrl: stored.prUrl ?? undefined,
      activityLog: [...(stored.activityLog ?? [])],
      ...(stored.tokenUsage ? { tokenUsage: stored.tokenUsage } : {}),
      cancelled: stored.status === 'cancelled',
      hydratedFromStore: true,
      createdAt: stored.createdAt ?? now,
      updatedAt: stored.updatedAt ?? now,
    };

    if (hydrated.status === 'queued' || hydrated.status === 'in_progress') {
      hydrated.status = 'failed';
      hydrated.activityLog.push({
        id: `${hydrated.id}:reconcile:${Date.now()}`,
        type: 'error',
        message: `${this.adapter.label} worker was interrupted by a backend restart. You can retry the task or send a follow-up if the workspace exists.`,
        timestamp: now,
      });
      this.runs.set(hydrated.id, hydrated);
      await this.schedulePersist(hydrated);
      return hydrated;
    }

    this.runs.set(hydrated.id, hydrated);
    return hydrated;
  }

  async reconcileInterruptedRuns(): Promise<number> {
    if (!this.cliRunStore?.markInterruptedRunsFailed) {
      return 0;
    }
    return this.cliRunStore.markInterruptedRunsFailed(
      this.adapter.providerId,
      `${this.adapter.label} worker was interrupted by a backend restart. You can retry or send a follow-up.`
    );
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
    void this.schedulePersist(run);
  }

  private async runChecked(
    run: LocalCliRunContext,
    command: string,
    args: string[],
    cwd?: string,
    env?: NodeJS.ProcessEnv
  ): Promise<CommandRunResult> {
    const handle = this.runner.run(command, args, { cwd, env });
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

  private async resolveHeadSha(run: LocalCliRunContext): Promise<string | undefined> {
    try {
      const handle = this.runner.run('git', ['rev-parse', '--short', 'HEAD'], {
        cwd: run.repoDir,
      });
      const res = await handle.result;
      const sha = res.stdout.trim();
      return res.exitCode === 0 && sha ? sha : undefined;
    } catch {
      return undefined;
    }
  }

  private async invokeTurn(
    run: LocalCliRunContext,
    prompt: string,
    sessionId?: string
  ): Promise<string> {
    const bin = await this.adapter.resolveBinary();
    const rawArgs = this.adapter.buildArgs({
      prompt,
      model: run.model,
      mode: run.mode,
      effort: run.effort,
      sessionId,
    });

    const command = this.sandboxImage ? 'docker' : bin;
    const args = this.sandboxImage
      ? [
          'run',
          '--rm',
          '--init',
          '--cap-drop=ALL',
          '--security-opt=no-new-privileges',
          '-v',
          `${run.repoDir}:/workspace`,
          '-w',
          '/workspace',
          this.sandboxImage,
          path.basename(bin),
          ...rawArgs,
        ]
      : rawArgs;

    const parseState: {
      sessionId?: string;
      finalResponse: string;
      tokenUsage?: TaskTokenUsage;
    } = {
      sessionId: run.sessionId,
      finalResponse: '',
    };

    const handle = this.runner.run(command, args, {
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
    if (parseState.tokenUsage) {
      const prev = run.tokenUsage ?? {
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        thinkingTokens: 0,
        totalTokens: 0,
        costUsd: 0,
      };
      const turn = parseState.tokenUsage;
      const turnTotal =
        turn.totalTokens > 0
          ? turn.totalTokens
          : turn.inputTokens +
            turn.outputTokens +
            turn.cacheReadTokens +
            turn.thinkingTokens;
      run.tokenUsage = {
        inputTokens: prev.inputTokens + turn.inputTokens,
        outputTokens: prev.outputTokens + turn.outputTokens,
        cacheReadTokens: prev.cacheReadTokens + turn.cacheReadTokens,
        thinkingTokens: prev.thinkingTokens + turn.thinkingTokens,
        totalTokens: prev.totalTokens + turnTotal,
        costUsd: Number((prev.costUsd + turn.costUsd).toFixed(6)),
      };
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
    await withGitAskpassEnv(
      path.dirname(run.repoDir),
      token,
      async (gitEnv) => {
        await this.runChecked(
          run,
          'git',
          ['push', '-u', 'origin', run.branchName],
          run.repoDir,
          gitEnv
        );
      }
    );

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
      const isReadOnly = run.mode === 'ask';
      this.pushActivity(
        run,
        'activity',
        `Preparing ${isReadOnly ? 'read-only' : 'isolated'} ${this.adapter.label} worktree for ${run.repoFullName} (${run.baseBranch})...`
      );

      const { owner, repo } = parseRepoFullName(run.repoFullName);
      const cloneUrl = `https://github.com/${owner}/${repo}.git`;

      try {
        const prep = await this.workspaceManager.prepareWorkspace(this.runner, {
          mirrorDir: run.mirrorDir,
          worktreeDir: run.repoDir,
          repoFullName: run.repoFullName,
          cloneUrl,
          baseBranch: run.baseBranch,
          branchName: run.branchName,
          readOnly: isReadOnly,
          repoAccessToken: run.repoAccessToken,
        });
        if (prep.reusedMirror) {
          this.pushActivity(
            run,
            'activity',
            'Reused cached local git mirror for fast worktree checkout.'
          );
        }
      } catch (prepErr) {
        const rawMsg = prepErr instanceof Error ? prepErr.message : String(prepErr);
        throw new Error(scrubToken(rawMsg, run.repoAccessToken));
      }

      if (run.cancelled) return;

      if (!isReadOnly) {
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
      }

      const headSha = await this.resolveHeadSha(run);
      const repoMap = await buildCompactRepoMap(
        run.repoDir,
        headSha ? `${run.repoFullName}:${headSha}` : undefined
      );

      this.pushActivity(
        run,
        'activity',
        `Running ${this.adapter.label}${run.model ? ` (${run.model})` : ''} [${run.mode}/${run.effort}]...`
      );

      const promptLines = isReadOnly
        ? [
            `Repository: ${run.repoFullName} (read-only inspection on ${run.baseBranch}).`,
            'Read-only repository Q&A: inspect only the files needed to answer accurately. Do NOT modify files, create commits, or open PRs. Answer concisely.',
            ...(repoMap ? ['', repoMap] : []),
            '',
            `Question:\n${prompt.trim()}`,
          ]
        : [
            `Repository: ${run.repoFullName} (branch ${run.branchName}, forked from ${run.baseBranch}).`,
            'Make the requested code changes directly in this workspace. Run only targeted verification checks for touched files and summarize concisely. Do not push or create PRs yourself—WalkieCodie handles commit/push/PR.',
            ...(repoMap ? ['', repoMap] : []),
            '',
            `Task:\n${prompt.trim()}`,
          ];

      const agentResponse = await this.invokeTurn(run, promptLines.join('\n'));
      if (run.cancelled) return;

      if (isReadOnly) {
        this.pushActivity(
          run,
          'answer',
          agentResponse || 'Completed read-only repository analysis.',
          { mode: 'ask' }
        );
        run.status = 'completed';
        this.pushActivity(
          run,
          'status_change',
          `${this.adapter.label} answered question cleanly.`
        );
        await this.workspaceManager.cleanupWorktree(
          this.runner,
          run.mirrorDir,
          run.repoDir
        );
        await this.schedulePersist(run);
        return;
      }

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
      await this.schedulePersist(run);
    } catch (err) {
      if (run.cancelled) return;
      run.status = 'failed';
      const msg = err instanceof Error ? err.message : String(err);
      this.pushActivity(run, 'error', msg);
      if (run.mode === 'ask') {
        await this.workspaceManager
          .cleanupWorktree(this.runner, run.mirrorDir, run.repoDir)
          .catch(() => {});
      }
      await this.schedulePersist(run);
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
      await this.schedulePersist(run);
    } catch (err) {
      if (run.cancelled) return;
      run.status = 'failed';
      const msg = err instanceof Error ? err.message : String(err);
      this.pushActivity(run, 'error', msg);
      await this.schedulePersist(run);
    }
  }

  async startTask(params: {
    userId?: string;
    repoFullName: string;
    baseBranch: string;
    prompt: string;
    repoAccessToken?: string;
    model?: string;
    mode?: TaskMode;
    effort?: TaskEffort;
  }): Promise<{ providerTaskId: string }> {
    parseRepoFullName(params.repoFullName);
    const runId = `${this.adapter.idPrefix}${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const now = new Date().toISOString();
    const run: LocalCliRunContext = {
      id: runId,
      userId: params.userId ?? null,
      provider: this.adapter.providerId,
      repoFullName: params.repoFullName,
      baseBranch: params.baseBranch,
      branchName: `walkiecodie/${runId}`,
      mirrorDir: GitWorkspaceManager.mirrorPathForRepo(
        this.workspaceBaseDir,
        params.repoFullName,
        params.userId
      ),
      repoDir: path.join(this.workspaceBaseDir, runId, 'repo'),
      repoAccessToken: params.repoAccessToken,
      model: params.model,
      mode: params.mode ?? 'edit',
      effort: params.effort ?? 'medium',
      status: 'queued',
      activityLog: [],
      cancelled: false,
      createdAt: now,
      updatedAt: now,
    };
    this.runs.set(runId, run);
    await this.schedulePersist(run);

    void this.executeInitialRun(run, params.prompt);
    return { providerTaskId: runId };
  }

  async getStatus(providerTaskId: string): Promise<TaskStatusResult> {
    const run = await this.getOrHydrateRun(providerTaskId);
    if (!run) {
      return {
        status: 'failed',
        activityLog: [
          {
            id: `${providerTaskId}:missing:${Date.now()}`,
            type: 'error',
            message: `${this.adapter.label} worker session could not be found (workspace/run record missing).`,
            timestamp: new Date().toISOString(),
          },
        ],
      };
    }

    return {
      status: run.status,
      prUrl: run.prUrl,
      activityLog: [...run.activityLog],
      ...(run.tokenUsage ? { tokenUsage: { ...run.tokenUsage } } : {}),
    };
  }

  async sendFollowup(
    providerTaskId: string,
    prompt: string,
    repoAccessToken?: string
  ): Promise<void> {
    const run = await this.getOrHydrateRun(providerTaskId);
    if (!run) {
      throw new Error(
        `Cannot send follow-up: ${this.adapter.label} run record was not found.`
      );
    }
    if (run.mode === 'ask') {
      throw new Error('Read-only Ask Repo sessions cannot be edited with follow-ups.');
    }
    if (run.status === 'in_progress' || run.status === 'queued') {
      throw new Error(
        `Wait for the current ${this.adapter.label} turn to finish before sending a follow-up.`
      );
    }

    if (run.hydratedFromStore) {
      try {
        await access(run.repoDir, fsConstants.F_OK);
      } catch {
        throw new Error(
          `Cannot send follow-up: local ${this.adapter.label} workspace (${run.repoDir}) is no longer on disk. Retry the task to create a fresh workspace.`
        );
      }
    }

    if (repoAccessToken) {
      run.repoAccessToken = repoAccessToken;
    }

    run.cancelled = false;
    void this.executeFollowupTurn(run, prompt);
  }

  async cancel(providerTaskId: string): Promise<void> {
    const run = await this.getOrHydrateRun(providerTaskId);
    if (!run) {
      return;
    }
    run.cancelled = true;
    run.activeHandle?.cancel();
    run.status = 'cancelled';
    this.pushActivity(run, 'status_change', `${this.adapter.label} task cancelled by user.`);
    await this.workspaceManager
      .cleanupWorktree(this.runner, run.mirrorDir, run.repoDir)
      .catch(() => {});
    await this.schedulePersist(run);
  }
}
