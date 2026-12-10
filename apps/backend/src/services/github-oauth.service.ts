import { Octokit } from '@octokit/rest';
import type {
  CheckRunItem,
  CopilotPremiumUsage,
  DeploymentItem,
  DeploymentState,
  DeploymentViewResponse,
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
    options?: { mergeMethod?: MergeMethod; commitTitle?: string; sha?: string }
  ): Promise<MergePullRequestResult>;
  verifyRepoAccess?(
    accessToken: string,
    owner: string,
    repo: string
  ): Promise<{ githubRepoId: string; fullName: string; defaultBranch: string }>;
  getCopilotPremiumUsage(
    accessToken: string,
    username: string
  ): Promise<CopilotPremiumUsage>;
  getDeploymentView?(params: {
    accessToken: string;
    owner: string;
    repo: string;
    ref?: string;
    pullNumber?: number;
  }): Promise<DeploymentViewResponse>;
}

export class OctokitGitHubService implements GitHubService {
  constructor(private readonly fetchFn?: typeof fetch) {}

  private createOctokit(accessToken: string): Octokit {
    return new Octokit({
      auth: accessToken,
      ...(this.fetchFn ? { request: { fetch: this.fetchFn } } : {}),
    });
  }

  buildAuthorizeUrl(params: {
    clientId: string;
    callbackUrl: string;
    state: string;
  }): string {
    const url = new URL('https://github.com/login/oauth/authorize');
    url.searchParams.set('client_id', params.clientId);
    url.searchParams.set('redirect_uri', params.callbackUrl);
    url.searchParams.set('scope', 'read:user read:org repo');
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
    const octokit = this.createOctokit(accessToken);

    let pageCount = 0;
    const userRepos = await octokit.paginate(
      octokit.rest.repos.listForAuthenticatedUser,
      {
        sort: 'updated',
        direction: 'desc',
        per_page: 100,
        affiliation: 'owner,collaborator,organization_member',
      },
      (response, done) => {
        pageCount += 1;
        if (pageCount >= 5) {
          done();
        }
        return response.data;
      }
    );

    const repoMap = new Map<number, GitHubRepoSummary>();
    const addRepo = (repo: {
      id: number;
      name: string;
      owner: { login: string };
      full_name: string;
      default_branch?: string;
      private: boolean;
      description: string | null;
      html_url: string;
      updated_at?: string | null;
    }) => {
      if (!repoMap.has(repo.id)) {
        repoMap.set(repo.id, {
          githubRepoId: repo.id.toString(),
          name: repo.name,
          owner: repo.owner.login,
          fullName: repo.full_name,
          defaultBranch: repo.default_branch ?? 'main',
          isPrivate: repo.private,
          description: repo.description,
          htmlUrl: repo.html_url,
          updatedAt: repo.updated_at ?? null,
        });
      }
    };

    for (const repo of userRepos) {
      addRepo(repo);
    }

    // Also inspect the user's organizations directly so org repos beyond owner list are included.
    try {
      const { data: orgs } = await octokit.rest.orgs.listForAuthenticatedUser({
        per_page: 100,
      });
      await Promise.all(
        orgs.slice(0, 20).map(async (org) => {
          try {
            const { data: orgRepos } = await octokit.rest.repos.listForOrg({
              org: org.login,
              sort: 'updated',
              direction: 'desc',
              per_page: 100,
            });
            for (const repo of orgRepos) {
              addRepo(repo);
            }
          } catch {
            // Skip orgs whose OAuth access has not been approved yet.
          }
        })
      );
    } catch {
      // Existing OAuth tokens created before read:org scope fall back cleanly.
    }

    const trimmedQuery = query?.trim() ?? '';
    // Allow direct "owner/repo" lookup in the search field.
    if (trimmedQuery.includes('/') && !trimmedQuery.includes(' ')) {
      const [ownerPart, repoPart] = trimmedQuery.split('/');
      if (ownerPart && repoPart) {
        try {
          const { data: exactRepo } = await octokit.rest.repos.get({
            owner: ownerPart,
            repo: repoPart,
          });
          addRepo(exactRepo);
        } catch {
          // Ignore 404/403 during live typing.
        }
      }
    }

    const sorted = Array.from(repoMap.values()).sort((a, b) =>
      (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')
    );

    const normalizedQuery = trimmedQuery.toLowerCase();
    if (!normalizedQuery) {
      return sorted;
    }

    return sorted.filter(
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
    const octokit = new Octokit({ auth: accessToken });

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
      headSha: pr.head.sha,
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
    options: { mergeMethod?: MergeMethod; commitTitle?: string; sha?: string } = {}
  ): Promise<MergePullRequestResult> {
    const octokit = this.createOctokit(accessToken);
    const { data } = await octokit.rest.pulls.merge({
      owner,
      repo,
      pull_number: pullNumber,
      merge_method: options.mergeMethod ?? 'squash',
      ...(options.commitTitle ? { commit_title: options.commitTitle } : {}),
      ...(options.sha ? { sha: options.sha } : {}),
    });

    return {
      merged: Boolean(data.merged),
      sha: data.sha,
      message: data.message,
    };
  }

  async verifyRepoAccess(
    accessToken: string,
    owner: string,
    repo: string
  ): Promise<{ githubRepoId: string; fullName: string; defaultBranch: string }> {
    const octokit = this.createOctokit(accessToken);
    const { data } = await octokit.rest.repos.get({ owner, repo });
    return {
      githubRepoId: data.id.toString(),
      fullName: data.full_name,
      defaultBranch: data.default_branch ?? 'main',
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

  async getDeploymentView(params: {
    accessToken: string;
    owner: string;
    repo: string;
    ref?: string;
    pullNumber?: number;
  }): Promise<DeploymentViewResponse> {
    const octokit = new Octokit({ auth: params.accessToken });
    const { owner, repo } = params;

    let targetRef = params.ref?.trim() || undefined;
    let targetSha: string | undefined;

    if (params.pullNumber) {
      const { data: pr } = await octokit.rest.pulls.get({
        owner,
        repo,
        pull_number: params.pullNumber,
      });
      targetRef = pr.head.ref;
      targetSha = pr.head.sha;
    }

    type RawDeployment = Awaited<
      ReturnType<typeof octokit.rest.repos.listDeployments>
    >['data'][number];

    const deploymentMap = new Map<number, RawDeployment>();
    const addDeployments = (list: RawDeployment[]) => {
      for (const item of list) {
        if (!deploymentMap.has(item.id)) {
          deploymentMap.set(item.id, item);
        }
      }
    };

    try {
      if (targetSha) {
        const { data: shaDeps } = await octokit.rest.repos.listDeployments({
          owner,
          repo,
          sha: targetSha,
          per_page: 8,
        });
        addDeployments(shaDeps);
      }
      if (targetRef && deploymentMap.size === 0) {
        const { data: refDeps } = await octokit.rest.repos.listDeployments({
          owner,
          repo,
          ref: targetRef,
          per_page: 8,
        });
        addDeployments(refDeps);
      }
      if (!targetSha && !targetRef) {
        const { data: recentDeps } = await octokit.rest.repos.listDeployments({
          owner,
          repo,
          per_page: 10,
        });
        addDeployments(recentDeps);
      }
    } catch {
      // Repositories without deployment permissions or history return an empty list safely.
    }

    const topDeployments = Array.from(deploymentMap.values()).slice(0, 6);
    const deployments: DeploymentItem[] = await Promise.all(
      topDeployments.map(async (d) => {
        let state: DeploymentState = 'pending';
        let description: string | null = d.description ?? null;
        let previewUrl: string | null = null;
        let logUrl: string | null = null;
        let updatedAt = d.updated_at;

        try {
          const { data: statuses } = await octokit.rest.repos.listDeploymentStatuses({
            owner,
            repo,
            deployment_id: d.id,
            per_page: 1,
          });
          const latest = statuses[0];
          if (latest) {
            state = mapDeploymentState(latest.state);
            description = latest.description || description;
            previewUrl = latest.environment_url || null;
            logUrl = latest.log_url || null;
            updatedAt = latest.updated_at || updatedAt;
          }
        } catch {
          // Keep default pending state if status lookup fails.
        }

        return {
          id: String(d.id),
          environment: d.environment || 'preview',
          ref: d.ref,
          sha: d.sha,
          state,
          description,
          previewUrl,
          logUrl,
          creator: d.creator?.login ?? null,
          createdAt: d.created_at,
          updatedAt,
        };
      })
    );

    const checkRef = targetSha ?? targetRef;
    let checks: CheckRunItem[] = [];
    if (checkRef) {
      try {
        const { data: checksPayload } = await octokit.rest.checks.listForRef({
          owner,
          repo,
          ref: checkRef,
          per_page: 20,
        });
        checks = checksPayload.check_runs.map((run) => ({
          id: String(run.id),
          name: run.name,
          status: run.status,
          conclusion: run.conclusion ?? null,
          htmlUrl: run.html_url ?? null,
          startedAt: run.started_at ?? null,
          completedAt: run.completed_at ?? null,
        }));
      } catch {
        checks = [];
      }
    }

    return {
      repoFullName: `${owner}/${repo}`,
      ref: targetRef ?? null,
      prNumber: params.pullNumber ?? null,
      deployments,
      checks,
    };
  }
}

function mapDeploymentState(raw?: string | null): DeploymentState {
  switch (raw) {
    case 'pending':
    case 'queued':
    case 'in_progress':
    case 'success':
    case 'failure':
    case 'error':
    case 'inactive':
      return raw;
    default:
      return 'unknown';
  }
}
