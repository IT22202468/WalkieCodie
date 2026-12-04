import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AgentTaskProvider } from '@walkie-codie/providers';
import type {
  Artifact,
  AssistantChatResponse,
  ConnectRepoInput,
  DevicePushToken,
  ProviderId,
  RegisterPushTokenInput,
  Repo,
  Task,
  User,
  UserCredentialSummary,
} from '@walkie-codie/shared-types';
import { buildApp } from '../app.js';
import { InMemoryAssistantStore } from '../services/codie-store.js';
import type {
  ApplyTaskActionInput,
  CreateTaskRecordInput,
  DataStore,
  LocalUsageMetrics,
  TaskDetailRecord,
  UpdateTaskFromPollInput,
  UpdateTaskFromPollResult,
  UpsertGitHubUserInput,
} from '../services/data-store.js';
import type {
  GitHubService,
  GitHubUserProfile,
  MergePullRequestResult,
  PullRequestDiffPayload,
  UpsertRepositoryFileResult,
} from '../services/github-oauth.service.js';
import { signSessionToken } from '../services/jwt.service.js';
import { encryptSecret } from '../utils/crypto.js';

class InMemoryPhase12Store implements DataStore {
  private repos = new Map<string, Repo>();
  private credentials = new Map<string, string>();
  private githubTokens = new Map<string, string>();

  seedRepo(repo: Repo): void {
    this.repos.set(repo.id, repo);
  }
  seedCredential(userId: string, provider: ProviderId, encrypted: string): void {
    this.credentials.set(`${userId}:${provider}`, encrypted);
  }
  seedGithubToken(userId: string, encrypted: string): void {
    this.githubTokens.set(userId, encrypted);
  }

  async upsertGitHubUser(_i: UpsertGitHubUserInput): Promise<User> {
    throw new Error('Not used');
  }
  async findUserById(): Promise<User | null> {
    return null;
  }
  async getEncryptedGithubToken(userId: string): Promise<string | null> {
    return this.githubTokens.get(userId) ?? null;
  }
  async listConnectedRepos(userId: string): Promise<Repo[]> {
    return Array.from(this.repos.values()).filter((r) => r.userId === userId);
  }
  async findRepoByIdForUser(repoId: string, userId: string): Promise<Repo | null> {
    const repo = this.repos.get(repoId);
    return repo && repo.userId === userId ? repo : null;
  }
  async upsertConnectedRepo(_u: string, _i: ConnectRepoInput): Promise<Repo> {
    throw new Error('Not used');
  }
  async listUserCredentials(): Promise<UserCredentialSummary[]> {
    return [];
  }
  async upsertUserCredential(): Promise<UserCredentialSummary> {
    throw new Error('Not used');
  }
  async getEncryptedUserCredential(
    userId: string,
    provider: ProviderId
  ): Promise<string | null> {
    return this.credentials.get(`${userId}:${provider}`) ?? null;
  }
  async deleteUserCredential(): Promise<boolean> {
    return false;
  }
  async createTaskWithEvent(_i: CreateTaskRecordInput): Promise<Task> {
    throw new Error('Not used');
  }
  async listUserTasks(): Promise<Task[]> {
    return [];
  }
  async findTaskDetailForUser(): Promise<TaskDetailRecord | null> {
    return null;
  }
  async listActiveTasksForPolling(): Promise<Task[]> {
    return [];
  }
  async updateTaskFromPoll(_i: UpdateTaskFromPollInput): Promise<UpdateTaskFromPollResult> {
    throw new Error('Not used');
  }
  async applyTaskAction(_i: ApplyTaskActionInput): Promise<TaskDetailRecord | null> {
    return null;
  }
  async upsertDevicePushToken(
    userId: string,
    input: RegisterPushTokenInput
  ): Promise<DevicePushToken> {
    return {
      id: randomUUID(),
      userId,
      token: input.token,
      platform: input.platform,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }
  async deleteDevicePushToken(): Promise<boolean> {
    return false;
  }
  async deletePushTokensByValues(): Promise<void> {}
  async listUserPushTokens(): Promise<string[]> {
    return [];
  }
  async getUserUsageMetrics(): Promise<LocalUsageMetrics> {
    return {
      totalTasks: 0,
      tasksThisMonth: 0,
      tasksLast30Days: 0,
      byStatus: [],
      byProvider: [],
    };
  }
}

class MockCommitGitHubService implements GitHubService {
  readonly commits: Array<{
    owner: string;
    repo: string;
    branch: string;
    path: string;
    content: string;
    message: string;
  }> = [];

  buildAuthorizeUrl(): string {
    throw new Error('Unused');
  }
  async exchangeCodeForToken(): Promise<string> {
    throw new Error('Unused');
  }
  async getAuthenticatedUser(): Promise<GitHubUserProfile> {
    throw new Error('Unused');
  }
  async listUserRepos() {
    return [];
  }
  async listRepoBranches() {
    return [];
  }
  async getPullRequestDiff(): Promise<PullRequestDiffPayload> {
    throw new Error('Unused');
  }
  async mergePullRequest(): Promise<MergePullRequestResult> {
    throw new Error('Unused');
  }
  async getCopilotPremiumUsage() {
    return { available: false };
  }
  async upsertRepositoryFile(
    _accessToken: string,
    owner: string,
    repo: string,
    options: { branch: string; path: string; content: string; message: string }
  ): Promise<UpsertRepositoryFileResult> {
    this.commits.push({ owner, repo, ...options });
    return {
      path: options.path,
      sha: 'abc123sha',
      commitUrl: `https://github.com/${owner}/${repo}/commit/abc123sha`,
      htmlUrl: `https://github.com/${owner}/${repo}/blob/${options.branch}/${options.path}`,
    };
  }
}

const unusedProvider: AgentTaskProvider = {
  id: 'gemini_antigravity',
  async createTask() {
    throw new Error('Unused');
  },
  async getTaskStatus() {
    throw new Error('Unused');
  },
  async sendFollowup() {},
  async cancelTask() {},
};

async function runPhase12Tests() {
  const jwtSecret = 'phase12_test_jwt_secret_1234567890';
  const encKey = '12345678901234567890123456789012';
  const userId = randomUUID();
  const repoId = randomUUID();

  const store = new InMemoryPhase12Store();
  const assistantStore = new InMemoryAssistantStore();
  const githubService = new MockCommitGitHubService();

  store.seedRepo({
    id: repoId,
    userId,
    githubRepoId: '777',
    fullName: 'octocat/codie-docs',
    defaultBranch: 'main',
    createdAt: new Date().toISOString(),
  });
  store.seedGithubToken(userId, encryptSecret('gho_phase12_token', encKey));

  const renderedInputs: string[] = [];
  const app = await buildApp({
    store,
    assistantStore,
    githubService,
    getProvider: () => unusedProvider,
    enablePoller: false,
    enableReminderScheduler: false,
    mermaidRenderer: {
      async renderSvg(src) {
        renderedInputs.push(src);
        return '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="120" height="60"/></svg>';
      },
    },
    assistantLlmResponder: {
      async generateReply(ctx) {
        if (ctx.message.toLowerCase().includes('mermaid')) {
          return {
            content: '```mermaid\nflowchart LR\n  Mobile --> Backend --> Postgres\n```',
            provider: ctx.preferredProvider ?? 'gemini_antigravity',
            model: ctx.preferredModel ?? 'gemini-4-hydrogen-high',
          };
        }
        return {
          content: '# Codie Auth Architecture\n\n## Overview\nUses GitHub OAuth + JWT.',
          provider: ctx.preferredProvider ?? 'claude_routine',
          model: ctx.preferredModel ?? 'sonnet',
        };
      },
    },
    config: {
      jwtSecret,
      credentialEncryptionKey: encKey,
    },
  });

  const authToken = await signSessionToken(
    { userId, githubUsername: 'octocat' },
    jwtSecret
  );
  const authHeaders = { authorization: `Bearer ${authToken}` };

  // 1. Direct Mermaid diagram generation via POST /artifacts/generate
  const diagramRes = await app.inject({
    method: 'POST',
    url: '/artifacts/generate',
    headers: authHeaders,
    payload: {
      prompt: 'Draw system flow diagram',
      kind: 'mermaid_diagram',
      repoId,
      provider: 'gemini_antigravity',
      model: 'gemini-4-hydrogen-high',
    },
  });
  assert.equal(diagramRes.statusCode, 201);
  const diagram = diagramRes.json() as Artifact;
  assert.equal(diagram.kind, 'mermaid_diagram');
  assert.equal(diagram.sourceContent, 'flowchart LR\n  Mobile --> Backend --> Postgres');
  assert.ok(diagram.renderedSvg?.includes('<svg'));
  assert.equal(diagram.provider, 'gemini_antigravity');
  assert.equal(diagram.model, 'gemini-4-hydrogen-high');
  assert.equal(renderedInputs.length, 1);

  // 2. Markdown doc generation via Codie chat intent
  const chatDocRes = await app.inject({
    method: 'POST',
    url: '/assistant/chat',
    headers: authHeaders,
    payload: {
      message: 'Write documentation for Codie Auth Architecture',
      repoId,
      provider: 'claude_routine',
      model: 'sonnet',
    },
  });
  assert.equal(chatDocRes.statusCode, 201);
  const chatDocBody = chatDocRes.json() as AssistantChatResponse;
  assert.equal(chatDocBody.assistantMessage.intent, 'artifact');
  assert.equal(chatDocBody.createdArtifact?.kind, 'markdown_doc');
  assert.equal(chatDocBody.createdArtifact?.title, 'Codie Auth Architecture');

  // 3. Commit diagram wrapped cleanly inside Markdown to connected GitHub repo
  const commitRes = await app.inject({
    method: 'POST',
    url: `/artifacts/${diagram.id}/commit`,
    headers: authHeaders,
    payload: {
      repoId,
      filePath: 'docs/architecture/system-flow.md',
    },
  });
  assert.equal(commitRes.statusCode, 200);
  const commitPayload = commitRes.json() as {
    artifact: Artifact;
    commit: UpsertRepositoryFileResult;
  };
  assert.equal(commitPayload.artifact.exportedPath, 'docs/architecture/system-flow.md');
  assert.ok(commitPayload.artifact.exportedCommitUrl?.includes('/commit/abc123sha'));
  assert.equal(githubService.commits.length, 1);
  assert.ok(githubService.commits[0].content.includes('```mermaid'));

  // 4. List & delete artifacts
  const listRes = await app.inject({
    method: 'GET',
    url: '/artifacts?kind=mermaid_diagram',
    headers: authHeaders,
  });
  assert.equal(listRes.statusCode, 200);
  assert.equal((listRes.json() as { artifacts: Artifact[] }).artifacts.length, 1);

  const deleteRes = await app.inject({
    method: 'DELETE',
    url: `/artifacts/${chatDocBody.createdArtifact!.id}`,
    headers: authHeaders,
  });
  assert.equal(deleteRes.statusCode, 200);

  // 5. Natural phrasing ("explain ... in a diagram") automatically draws Mermaid diagram
  const explainDiagramRes = await app.inject({
    method: 'POST',
    url: '/assistant/chat',
    headers: authHeaders,
    payload: {
      message: 'Can you explain OAuth 2.0 flow in a diagram?',
    },
  });
  assert.equal(explainDiagramRes.statusCode, 201);
  const explainBody = explainDiagramRes.json() as AssistantChatResponse;
  assert.equal(explainBody.assistantMessage.intent, 'artifact');
  assert.equal(explainBody.createdArtifact?.kind, 'mermaid_diagram');
  assert.ok(explainBody.createdArtifact?.renderedSvg?.includes('<svg'));

  await app.close();
  console.log('All Phase 12 docs, Mermaid SVG, and GitHub commit tests passed!');
}

runPhase12Tests().catch((err) => {
  console.error('Phase 12 tests failed:', err);
  process.exit(1);
});
