import { constants as fsConstants } from 'node:fs';
import { access, mkdir, rm } from 'node:fs/promises';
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
  authHeaderArg?: string;
}

export class GitWorkspaceManager {
  private static readonly repoLocks = new Map<string, Promise<void>>();

  private static sanitizeRepoKey(repoFullName: string): string {
    return repoFullName.replace(/[^a-zA-Z0-9._-]/g, '__');
  }

  static mirrorPathForRepo(workspaceBaseDir: string, repoFullName: string): string {
    return path.join(
      workspaceBaseDir,
      '_mirrors',
      `${GitWorkspaceManager.sanitizeRepoKey(repoFullName)}.git`
    );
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
    options: { cwd?: string; authHeaderArg?: string }
  ): Promise<CommandRunResult> {
    const finalArgs = options.authHeaderArg ? ['-c', options.authHeaderArg, ...args] : args;
    const handle = runner.run('git', finalArgs, { cwd: options.cwd });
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
    return GitWorkspaceManager.withRepoLock(params.mirrorDir, async () => {
      await mkdir(path.dirname(params.mirrorDir), { recursive: true });
      await mkdir(path.dirname(params.worktreeDir), { recursive: true });

      const hasMirror = await this.pathExists(path.join(params.mirrorDir, 'HEAD'));
      if (!hasMirror) {
        await this.runGit(
          runner,
          ['clone', '--bare', '--depth=20', params.cloneUrl, params.mirrorDir],
          { authHeaderArg: params.authHeaderArg }
        );
        // Ensure standard origin/* refspec works cleanly for git worktree add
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
          `+refs/heads/${params.baseBranch}:refs/remotes/origin/${params.baseBranch}`,
        ],
        { authHeaderArg: params.authHeaderArg }
      );

      // Reset stale worktree folder if an interrupted run created the path
      if (await this.pathExists(params.worktreeDir)) {
        await rm(params.worktreeDir, { recursive: true, force: true }).catch(() => {});
        await this.runGit(runner, ['-C', params.mirrorDir, 'worktree', 'prune'], {}).catch(
          () => {}
        );
      }

      const startRef = `origin/${params.baseBranch}`;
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
            params.branchName,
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
