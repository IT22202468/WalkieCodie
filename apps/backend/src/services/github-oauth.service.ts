import { Octokit } from '@octokit/rest';
import type {
  CopilotPremiumUsage,
  GitHubBranch,
  GitHubRepoSummary,
  MergeMethod,
  PrDiffFile,
  TaskDiffResponse,
} from '@walkie-codie/shared-types';

export type PullRequestDiffPayload = Omit<TaskDiffResponse, 'taskId'>;

export interface MergePullRequestResult {
  merged: boolean;
  sha?: string;
  message: string;
}

export interface GitHubUserProfile {
  githubUserId: bigint;
  githubUsername: string;
  avatarUrl: string | null;
}

export interface UpsertRepositoryFileResult {
  path: string;
  sha?: string;
  commitUrl?: string;
  htmlUrl?: string;
}

export interface GitHubService {
  buildAuthorizeUrl(params: {
    clientId: string;
    callbackUrl: string;
    state: string;
  }): string;
  exchangeCodeForToken(params: {
    clientId: string;
    clientSecret: string;
    code: string;
    callbackUrl: string;
  }): Promise<string>;
  getAuthenticatedUser(accessToken: string): Promise<GitHubUserProfile>;
  listUserRepos(accessToken: string, query?: string): Promise<GitHubRepoSummary[]>;
  listRepoBranches(
    accessToken: string,
    owner: string,
    repo: string
  ): Promise<GitHubBranch[]>;
  getPullRequestDiff(
    accessToken: string,
    owner: string,
    repo: string,
    pullNumber: number
  ): Promise<PullRequestDiffPayload>;
  mergePullRequest(
    accessToken: string,
    owner: string,
    repo: string,
    pullNumber: number,
    options?: { mergeMethod?: MergeMethod; commitTitle?: string }
  ): Promise<MergePullRequestResult>;
  getCopilotPremiumUsage(
    accessToken: string,
    username: string
  ): Promise<CopilotPremiumUsage>;
  upsertRepositoryFile?(
    accessToken: string,
    owner: string,
    repo: string,
    options: {
      branch: string;
      path: string;
      content: string;
      message: string;
    }
  ): Promise<UpsertRepositoryFileResult>;
}

export class OctokitGitHubService implements GitHubService {
  buildAuthorizeUrl(params: {
    clientId: string;
    callbackUrl: string;
    state: string;
  }): string {
    const url = new URL('https://github.com/login/oauth/authorize');
    url.searchParams.set('client_id', params.clientId);
    url.searchParams.set('redirect_uri', params.callbackUrl);
    url.searchParams.set('scope', 'read:user repo');
    url.searchParams.set('state', params.state);
    return url.toString();
  }

  async exchangeCodeForToken(params: {
    clientId: string;
    clientSecret: string;
    code: string;
    callbackUrl: string;
  }): Promise<string> {
    const response = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        client_id: params.clientId,
        client_secret: params.clientSecret,
        code: params.code,
        redirect_uri: params.callbackUrl,
      }),
    });

    if (!response.ok) {
      throw new Error(`GitHub OAuth token exchange failed with status ${response.status}`);
    }

    const data = (await response.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };

    if (data.error || !data.access_token) {
      throw new Error(
        data.error_description || data.error || 'GitHub did not return an access_token'
      );
    }

    return data.access_token;
  }

  async getAuthenticatedUser(accessToken: string): Promise<GitHubUserProfile> {
    const octokit = new Octokit({ auth: accessToken });
    const { data } = await octokit.rest.users.getAuthenticated();

    return {
      githubUserId: BigInt(data.id),
      githubUsername: data.login,
      avatarUrl: data.avatar_url ?? null,
    };
  }

  async listUserRepos(accessToken: string, query?: string): Promise<GitHubRepoSummary[]> {
    const octokit = new Octokit({ auth: accessToken });
    const { data } = await octokit.rest.repos.listForAuthenticatedUser({
      sort: 'updated',
      direction: 'desc',
      per_page: 100,
      affiliation: 'owner,collaborator,organization_member',
    });

    const normalizedQuery = query?.trim().toLowerCase();
    const mapped: GitHubRepoSummary[] = data.map((repo) => ({
      githubRepoId: repo.id.toString(),
      name: repo.name,
      owner: repo.owner.login,
      fullName: repo.full_name,
      defaultBranch: repo.default_branch ?? 'main',
      isPrivate: repo.private,
      description: repo.description,
      htmlUrl: repo.html_url,
      updatedAt: repo.updated_at,
    }));

    if (!normalizedQuery) {
      return mapped;
    }

    return mapped.filter(
      (repo) =>
        repo.fullName.toLowerCase().includes(normalizedQuery) ||
        (repo.description?.toLowerCase().includes(normalizedQuery) ?? false)
    );
  }

  async listRepoBranches(
    accessToken: string,
    owner: string,
    repo: string
  ): Promise<GitHubBranch[]> {
    const octokit = new Octokit({ auth: accessToken });
    const { data } = await octokit.rest.repos.listBranches({
      owner,
      repo,
      per_page: 100,
    });

    return data.map((branch) => ({
      name: branch.name,
      isProtected: branch.protected,
    }));
  }

  async getPullRequestDiff(
    accessToken: string,
    owner: string,
    repo: string,
    pullNumber: number
  ): Promise<PullRequestDiffPayload> {
    const fetchWithClient = async (octokit: Octokit) => {
      const [{ data: pr }, rawFiles] = await Promise.all([
        octokit.rest.pulls.get({
          owner,
          repo,
          pull_number: pullNumber,
        }),
        octokit.paginate(octokit.rest.pulls.listFiles, {
          owner,
          repo,
          pull_number: pullNumber,
          per_page: 100,
        }),
      ]);
      return { pr, rawFiles };
    };

    let result: Awaited<ReturnType<typeof fetchWithClient>>;
    try {
      result = await fetchWithClient(new Octokit({ auth: accessToken }));
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 401) {
        // Fallback to unauthenticated public read when stored OAuth token expired/revoked
        try {
          result = await fetchWithClient(new Octokit());
        } catch {
          throw err;
        }
      } else {
        throw err;
      }
    }

    const { pr, rawFiles } = result;
    const files: PrDiffFile[] = rawFiles.map((file) => ({
      filename: file.filename,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
      changes: file.changes,
      patch: file.patch ?? null,
      previousFilename: file.previous_filename ?? null,
    }));

    return {
      prNumber: pr.number,
      prTitle: pr.title,
      prState: pr.state,
      merged: Boolean(pr.merged),
      prUrl: pr.html_url,
      headRef: pr.head.ref,
      baseRef: pr.base.ref,
      totalAdditions: pr.additions,
      totalDeletions: pr.deletions,
      changedFiles: pr.changed_files,
      files,
    };
  }

  async mergePullRequest(
    accessToken: string,
    owner: string,
    repo: string,
    pullNumber: number,
    options: { mergeMethod?: MergeMethod; commitTitle?: string } = {}
  ): Promise<MergePullRequestResult> {
    const octokit = new Octokit({ auth: accessToken });
    const { data } = await octokit.rest.pulls.merge({
      owner,
      repo,
      pull_number: pullNumber,
      merge_method: options.mergeMethod ?? 'squash',
      ...(options.commitTitle ? { commit_title: options.commitTitle } : {}),
    });

    return {
      merged: Boolean(data.merged),
      sha: data.sha,
      message: data.message,
    };
  }

  async getCopilotPremiumUsage(
    accessToken: string,
    username: string
  ): Promise<CopilotPremiumUsage> {
    const now = new Date();
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth() + 1;
    const periodLabel = `${year}-${String(month).padStart(2, '0')}`;

    try {
      const url = new URL(
        `https://api.github.com/users/${encodeURIComponent(username)}/settings/billing/premium_request/usage`
      );
      url.searchParams.set('year', String(year));
      url.searchParams.set('month', String(month));

      const response = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${accessToken}`,
          'X-GitHub-Api-Version': '2026-03-10',
        },
      });

      if (!response.ok) {
        return {
          available: false,
          periodLabel,
          reason:
            response.status === 403 || response.status === 404
              ? 'GitHub billing usage API requires an individual Plan-read token; showing local task counts.'
              : `GitHub billing API returned HTTP ${response.status}; showing local task counts.`,
        };
      }

      const data = (await response.json()) as {
        usageItems?: Array<{
          product?: string;
          grossQuantity?: number;
          netAmount?: number;
        }>;
      };

      const items = data.usageItems ?? [];
      let totalRequests = 0;
      let billedAmount = 0;
      for (const item of items) {
        if (!item.product || item.product.toLowerCase().includes('copilot')) {
          totalRequests += item.grossQuantity ?? 0;
          billedAmount += item.netAmount ?? 0;
        }
      }

      return {
        available: true,
        totalRequests,
        billedAmount,
        periodLabel,
      };
    } catch {
      return {
        available: false,
        periodLabel,
        reason: 'Unable to reach GitHub billing API; showing local task counts.',
      };
    }
  }

  async upsertRepositoryFile(
    accessToken: string,
    owner: string,
    repo: string,
    options: {
      branch: string;
      path: string;
      content: string;
      message: string;
    }
  ): Promise<UpsertRepositoryFileResult> {
    const octokit = new Octokit({ auth: accessToken });
    const normalizedPath = options.path.replace(/^\/+/, '');
    let existingSha: string | undefined;

    try {
      const existing = await octokit.rest.repos.getContent({
        owner,
        repo,
        path: normalizedPath,
        ref: options.branch,
      });
      if (!Array.isArray(existing.data) && 'sha' in existing.data) {
        existingSha = existing.data.sha;
      }
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status !== 404) {
        throw err;
      }
    }

    const { data } = await octokit.rest.repos.createOrUpdateFileContents({
      owner,
      repo,
      path: normalizedPath,
      message: options.message,
      content: Buffer.from(options.content, 'utf8').toString('base64'),
      branch: options.branch,
      ...(existingSha ? { sha: existingSha } : {}),
    });

    return {
      path: normalizedPath,
      sha: data.content?.sha,
      commitUrl: data.commit.html_url,
      htmlUrl: data.content?.html_url ?? data.commit.html_url,
    };
  }
}
