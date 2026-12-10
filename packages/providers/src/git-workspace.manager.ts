import { randomUUID } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { access, mkdir, rm, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { CommandRunResult, CommandRunner } from './local-git-cli.runner.js';

export interface WorkspacePrepareParams {
  mirrorDir: string;
  worktreeDir: string;
  repoFullName: string;
  cloneUrl: string;
  baseBranch: string;
  branchName: string;
  readOnly: boolean;
  repoAccessToken?: string;
}

const VALID_GIT_REF_REGEX = /^(?!-)(?!.*\.\.)(?!.*[\s:~^?*[\\\x00-\x1f]).+$/;

/**
 * Validates that a branch/ref name is safe to pass into git refspecs cleanly.
 */
export function assertValidGitBranchRef(branch: string): string {
  const trimmed = branch.trim();
  if (!trimmed || trimmed.length > 200 || !VALID_GIT_REF_REGEX.test(trimmed)) {
    throw new Error(`Invalid git branch reference "${branch}"`);
  }
  return trimmed;
}

/**
 * Runs a git operation with an ephemeral GIT_ASKPASS script + env token so credentials
 * are never exposed in command-line arguments (`ps` / `/proc/<pid>/cmdline`).
 */
export async function withGitAskpassEnv<T>(
  tempBaseDir: string,
  repoAccessToken: string | undefined,
  fn: (gitEnv: NodeJS.ProcessEnv | undefined) => Promise<T>
): Promise<T> {
  if (!repoAccessToken) {
    return fn(undefined);
  }

  await mkdir(tempBaseDir, { recursive: true });
  const askpassPath = path.join(tempBaseDir, `askpass-${randomUUID()}.sh`);
  const scriptContent = [
    '#!/bin/sh',
    'case "$1" in',
    '  *Username*) printf "%s\\n" "x-access-token" ;;',
    '  *) printf "%s\\n" "$WALKIE_GIT_TOKEN" ;;',
    'esac',
    '',
  ].join('\n');

  await writeFile(askpassPath, scriptContent, { mode: 0o700 });
  try {
    return await fn({
      GIT_ASKPASS: askpassPath,
      GIT_TERMINAL_PROMPT: '0',
      WALKIE_GIT_TOKEN: repoAccessToken,
    });
  } finally {
    await unlink(askpassPath).catch(() => {});
  }
}

export class GitWorkspaceManager {
  private static readonly repoLocks = new Map<string, Promise<void>>();

  private static sanitizeKey(value: string): string {
    return value.replace(/[^a-zA-Z0-9._-]/g, '__');
  }

  static mirrorPathForRepo(
    workspaceBaseDir: string,
    repoFullName: string,
    userId?: string | null
  ): string {
    const repoFile = `${GitWorkspaceManager.sanitizeKey(repoFullName)}.git`;
    if (userId && userId.trim()) {
      return path.join(
        workspaceBaseDir,
        '_mirrors',
        GitWorkspaceManager.sanitizeKey(userId.trim()),
        repoFile
      );
    }
    return path.join(workspaceBaseDir, '_mirrors', repoFile);
  }

  private static async withRepoLock<T>(
    mirrorDir: string,
    fn: () => Promise<T>
  ): Promise<T> {
    const prev = GitWorkspaceManager.repoLocks.get(mirrorDir) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    GitWorkspaceManager.repoLocks.set(
      mirrorDir,
      prev.catch(() => {}).then(() => gate)
    );
    await prev.catch(() => {});
    try {
      return await fn();
    } finally {
      release();
    }
  }

  private async runGit(
    runner: CommandRunner,
    args: string[],
    options: { cwd?: string; env?: NodeJS.ProcessEnv }
  ): Promise<CommandRunResult> {
    const handle = runner.run('git', args, { cwd: options.cwd, env: options.env });
    const res = await handle.result;
    if (res.exitCode !== 0) {
      const detail = (res.stderr || res.stdout || `exit code ${res.exitCode}`).trim();
      throw new Error(`git failed (${res.exitCode}): ${detail}`);
    }
    return res;
  }

  private async pathExists(target: string): Promise<boolean> {
    try {
      await access(target, fsConstants.F_OK);
      return true;
    } catch {
      return false;
    }
  }

  async prepareWorkspace(
    runner: CommandRunner,
    params: WorkspacePrepareParams
  ): Promise<{ reusedMirror: boolean }> {
    const baseBranch = assertValidGitBranchRef(params.baseBranch);
    const branchName = assertValidGitBranchRef(params.branchName);

    return GitWorkspaceManager.withRepoLock(params.mirrorDir, async () => {
      const mirrorParent = path.dirname(params.mirrorDir);
      await mkdir(mirrorParent, { recursive: true });
      await mkdir(path.dirname(params.worktreeDir), { recursive: true });

      const hasMirror = await this.pathExists(path.join(params.mirrorDir, 'HEAD'));
      await withGitAskpassEnv(mirrorParent, params.repoAccessToken, async (gitEnv) => {
        if (!hasMirror) {
          await this.runGit(
            runner,
            ['clone', '--bare', '--depth=20', params.cloneUrl, params.mirrorDir],
            { env: gitEnv }
          );
          await this.runGit(
            runner,
            [
              '-C',
              params.mirrorDir,
              'config',
              'remote.origin.fetch',
              '+refs/heads/*:refs/remotes/origin/*',
            ],
            {}
          );
        }

        await this.runGit(
          runner,
          [
            '-C',
            params.mirrorDir,
            'fetch',
            '--prune',
            '--depth=20',
            'origin',
            `+refs/heads/${baseBranch}:refs/remotes/origin/${baseBranch}`,
          ],
          { env: gitEnv }
        );
      });

      if (await this.pathExists(params.worktreeDir)) {
        await rm(params.worktreeDir, { recursive: true, force: true }).catch(() => {});
        await this.runGit(runner, ['-C', params.mirrorDir, 'worktree', 'prune'], {}).catch(
          () => {}
        );
      }

      const startRef = `origin/${baseBranch}`;
      if (params.readOnly) {
        await this.runGit(
          runner,
          ['-C', params.mirrorDir, 'worktree', 'add', '--detach', params.worktreeDir, startRef],
          {}
        );
      } else {
        await this.runGit(
          runner,
          [
            '-C',
            params.mirrorDir,
            'worktree',
            'add',
            '-B',
            branchName,
            params.worktreeDir,
            startRef,
          ],
          {}
        );
      }

      return { reusedMirror: hasMirror };
    });
  }

  async cleanupWorktree(
    runner: CommandRunner,
    mirrorDir: string,
    worktreeDir: string
  ): Promise<void> {
    await GitWorkspaceManager.withRepoLock(mirrorDir, async () => {
      try {
        await this.runGit(
          runner,
          ['-C', mirrorDir, 'worktree', 'remove', '--force', worktreeDir],
          {}
        );
      } catch {
        await rm(worktreeDir, { recursive: true, force: true }).catch(() => {});
        await this.runGit(runner, ['-C', mirrorDir, 'worktree', 'prune'], {}).catch(
          () => {}
        );
      }
    });
  }
}
