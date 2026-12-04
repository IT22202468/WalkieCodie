import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import AdmZip from 'adm-zip';
import type { AgentTaskProvider } from '@walkie-codie/providers';
import type {
  AssistantChatResponse,
  ConnectRepoInput,
  DevicePushToken,
  PersonalFile,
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
} from '../services/github-oauth.service.js';
import { signSessionToken } from '../services/jwt.service.js';
import { extractTextFromDocxBuffer } from '../services/personal-file.service.js';

function buildMinimalZipWithDocxXml(xmlContent: string): Buffer {
  const zip = new AdmZip();
  zip.addFile('word/document.xml', Buffer.from(xmlContent, 'utf8'));
  return zip.toBuffer();
}

class InMemoryPhase13PrepStore implements DataStore {
  async upsertGitHubUser(_i: UpsertGitHubUserInput): Promise<User> {
    throw new Error('Not used');
  }
  async findUserById(): Promise<User | null> {
    return null;
  }
  async getEncryptedGithubToken(): Promise<string | null> {
    return null;
  }
  async listConnectedRepos(): Promise<Repo[]> {
    return [];
  }
  async findRepoByIdForUser(): Promise<Repo | null> {
    return null;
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
  async getEncryptedUserCredential(): Promise<string | null> {
    return null;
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

class UnusedGitHubService implements GitHubService {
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

async function runTests() {
  // 1. Unit test .docx XML text extraction cleanly
  const sampleDocx = buildMinimalZipWithDocxXml(
    '<w:document><w:body><w:p><w:r><w:t>Nipun Jayasinghe</w:t></w:r></w:p><w:p><w:r><w:t>Software Engineer</w:t></w:r></w:p></w:body></w:document>'
  );
  const extractedDocx = extractTextFromDocxBuffer(sampleDocx);
  assert.equal(extractedDocx, 'Nipun Jayasinghe\nSoftware Engineer');

  const jwtSecret = 'phase13prep_jwt_secret_1234567890';
  const encKey = '12345678901234567890123456789012';
  const userId = randomUUID();
  const assistantStore = new InMemoryAssistantStore();

  let loopMode: 'cv_edit' | 'compound_doc_rem' | 'plain_fallback' | 'attached_inspect' = 'cv_edit';

  const app = await buildApp({
    store: new InMemoryPhase13PrepStore(),
    assistantStore,
    githubService: new UnusedGitHubService(),
    getProvider: () => unusedProvider,
    enablePoller: false,
    enableReminderScheduler: false,
    mermaidRenderer: {
      async renderSvg() {
        return null;
      },
    },
    assistantLlmResponder: {
      async generateReply(ctx) {
        if (loopMode === 'plain_fallback') {
          return null;
        }

        if (loopMode === 'attached_inspect') {
          assert.ok(ctx.attachedFile, 'Expected attachedFile in LLM context');
          return {
            content: `Checked ${ctx.attachedFile.name}: no grammar issues found.`,
            provider: 'gemini_antigravity',
            model: 'gemini-4-hydrogen-medium',
          };
        }

        if (ctx.message.includes('Return ONLY the complete updated document content')) {
          return {
            content:
              '# Nipun Jayasinghe — CV\n\n## Experience\n- Built Codie AI Assistant (Flutter + Fastify)',
            provider: 'gemini_antigravity',
            model: 'gemini-4-hydrogen-medium',
          };
        }

        if (loopMode === 'cv_edit') {
          if (ctx.message.includes('"tool":"read_file"') || ctx.message.includes('Read Nipun_CV.docx') || ctx.message.includes('step":1')) {
            if (ctx.message.includes('step":2')) {
              return {
                content: JSON.stringify({
                  tool: 'final_answer',
                  args: {
                    message:
                      'I read your CV and updated it with your Codie AI project experience.',
                  },
                }),
                provider: 'gemini_antigravity',
                model: 'gemini-4-hydrogen-medium',
              };
            }
            return {
              content: JSON.stringify({
                tool: 'update_file',
                args: {
                  query: 'cv',
                  instruction: 'Add Codie AI Assistant experience',
                },
              }),
              provider: 'gemini_antigravity',
              model: 'gemini-4-hydrogen-medium',
            };
          }
          return {
            content: JSON.stringify({
              tool: 'read_file',
              args: { query: 'cv' },
            }),
            provider: 'gemini_antigravity',
            model: 'gemini-4-hydrogen-medium',
          };
        }

        // compound_doc_rem loop
        if (ctx.message.includes('"tool":"generate_artifact"')) {
          if (ctx.message.includes('"tool":"create_reminder"')) {
            return {
              content: JSON.stringify({
                tool: 'final_answer',
                args: {
                  message:
                    'Done — created the CV summary doc and scheduled your follow-up reminder.',
                },
              }),
              provider: 'claude_routine',
              model: 'sonnet',
            };
          }
          return {
            content: JSON.stringify({
              tool: 'create_reminder',
              args: { title: 'Review generated CV doc', offsetMinutes: 60 },
            }),
            provider: 'claude_routine',
            model: 'sonnet',
          };
        }

        if (ctx.message.includes('You are a senior technical writer')) {
          return {
            content: '# CV Profile Summary\n\nConcise profile generated from CV.',
            provider: 'claude_routine',
            model: 'sonnet',
          };
        }

        return {
          content: JSON.stringify({
            tool: 'generate_artifact',
            args: {
              kind: 'markdown_doc',
              title: 'CV Profile Summary',
              prompt: 'Create a summary doc from user CV',
            },
          }),
          provider: 'claude_routine',
          model: 'sonnet',
        };
      },
    },
    config: {
      jwtSecret,
      credentialEncryptionKey: encKey,
    },
  });

  const token = await signSessionToken({ userId, githubUsername: 'octocat' }, jwtSecret);
  const authHeaders = { authorization: `Bearer ${token}` };

  // 2. Upload .docx CV via base64 -> auto-classified as 'cv'
  const uploadRes = await app.inject({
    method: 'POST',
    url: '/files',
    headers: authHeaders,
    payload: {
      name: 'Nipun_CV.docx',
      contentBase64: sampleDocx.toString('base64'),
    },
  });
  assert.equal(uploadRes.statusCode, 201);
  const uploaded = uploadRes.json() as PersonalFile;
  assert.equal(uploaded.category, 'document');
  assert.equal(uploaded.version, 1);
  assert.equal(uploaded.textContent, 'Nipun Jayasinghe\nSoftware Engineer');

  // 3. Multi-step CV update via /assistant/chat (read_file -> update_file -> final_answer)
  loopMode = 'cv_edit';
  const cvUpdateRes = await app.inject({
    method: 'POST',
    url: '/assistant/chat',
    headers: authHeaders,
    payload: { message: 'Read my CV and update it with Codie AI project' },
  });
  assert.equal(cvUpdateRes.statusCode, 201);
  const cvUpdateBody = cvUpdateRes.json() as AssistantChatResponse;
  assert.ok(cvUpdateBody.updatedFile);
  assert.equal(cvUpdateBody.updatedFile.version, 2);
  assert.equal(cvUpdateBody.updatedFile.updatedBy, 'codie');
  assert.ok(cvUpdateBody.updatedFile.textContent.includes('Codie AI Assistant'));
  assert.equal(cvUpdateBody.executedSteps?.length, 2);
  assert.equal(cvUpdateBody.executedSteps?.[0].tool, 'read_file');
  assert.equal(cvUpdateBody.executedSteps?.[1].tool, 'update_file');

  // 4. Compound multi-action prompt: create doc and create reminder
  loopMode = 'compound_doc_rem';
  const compoundRes = await app.inject({
    method: 'POST',
    url: '/assistant/chat',
    headers: authHeaders,
    payload: {
      message: 'Create a summary doc from my CV and remind me in 1 hour to review it',
    },
  });
  assert.equal(compoundRes.statusCode, 201);
  const compoundBody = compoundRes.json() as AssistantChatResponse;
  assert.equal(compoundBody.createdArtifact?.title, 'CV Profile Summary');
  assert.equal(compoundBody.createdReminder?.title, 'Review generated CV doc');
  assert.equal(compoundBody.executedSteps?.length, 2);

  // 5. Offline/fallback CV edit works deterministically even if planner returns null
  loopMode = 'plain_fallback';
  const fallbackRes = await app.inject({
    method: 'POST',
    url: '/assistant/chat',
    headers: authHeaders,
    payload: { message: 'Update my CV to highlight Kubernetes deployments' },
  });
  assert.equal(fallbackRes.statusCode, 201);
  const fallbackBody = fallbackRes.json() as AssistantChatResponse;
  assert.equal(fallbackBody.updatedFile?.version, 3);
  assert.ok(fallbackBody.updatedFile?.textContent.includes('Kubernetes deployments'));

  // 6. Download updated file endpoint returns raw text attachment
  const dlRes = await app.inject({
    method: 'GET',
    url: `/files/${uploaded.id}/download`,
    headers: authHeaders,
  });
  assert.equal(dlRes.statusCode, 200);
  assert.ok(dlRes.body.includes('Kubernetes deployments'));

  // 7. Attached document inspection via attachedFileId passes file context directly
  loopMode = 'attached_inspect';
  const attachedInspectRes = await app.inject({
    method: 'POST',
    url: '/assistant/chat',
    headers: authHeaders,
    payload: {
      message: "check this letter if there's any grammar issues",
      attachedFileId: uploaded.id,
    },
  });
  assert.equal(attachedInspectRes.statusCode, 201);
  const attachedInspectBody = attachedInspectRes.json() as AssistantChatResponse;
  assert.ok(
    attachedInspectBody.assistantMessage.content.includes('Checked Nipun_CV.docx')
  );
  assert.equal(attachedInspectBody.executedSteps?.[0].tool, 'read_file');

  await app.close();
  console.log('All Phase 13-prep Personal File Vault & Multi-Step Tool Loop tests passed!');
}

runTests().catch((err) => {
  console.error('Phase 13-prep tests failed:', err);
  process.exit(1);
});
