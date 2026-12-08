import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  parseAntigravityConfig,
  parseClaudeCredential,
  resolveAgyBinary,
  resolveClaudeBinary,
  type AgentTaskProvider,
} from '@walkie-codie/providers';
import type {
  Artifact,
  AssistantChatInput,
  AssistantChatResponse,
  CalendarEvent,
  DraftEmailInput,
  ExecutedToolStep,
  GenerateArtifactInput,
  InboxItem,
  Memory,
  MemoryCategory,
  PersonalFile,
  PersonalFileCategory,
  ProviderId,
  Reminder,
  Repo,
  Task,
  UpdateInboxDraftInput,
} from '@walkie-codie/shared-types';
import { decryptSecret } from '../utils/crypto.js';
import type { AssistantDataStore } from './codie-store.js';
import type { DataStore } from './data-store.js';
import type { SlidingWindowRateLimiter } from './rate-limit.service.js';

const execFileAsync = promisify(execFile);

export interface AssistantLlmContext {
  userId: string;
  message: string;
  preferredProvider?: ProviderId;
  preferredModel?: string;
  attachedFile?: PersonalFile;
  memories: Memory[];
  reminders: Reminder[];
  recentTasks: Task[];
  connectedRepos: Repo[];
}

export interface AssistantLlmReply {
  content: string;
  provider: ProviderId | 'local';
  model?: string;
}

export interface AssistantLlmResponder {
  generateReply(
    context: AssistantLlmContext
  ): Promise<AssistantLlmReply | string | null>;
  generateFromPrompt?(params: {
    userId: string;
    prompt: string;
    preferredProvider?: ProviderId;
    preferredModel?: string;
  }): Promise<AssistantLlmReply | null>;
}

export interface ArtifactGenerator {
  generate(userId: string, input: GenerateArtifactInput): Promise<Artifact>;
}

export interface PersonalFileToolHandler {
  findBestMatchingFile(
    userId: string,
    params: { fileId?: string; query?: string; category?: PersonalFileCategory }
  ): Promise<PersonalFile | null>;
  applyAiEdit(
    userId: string,
    params: {
      fileId?: string;
      query?: string;
      category?: PersonalFileCategory;
      instruction: string;
      preferredProvider?: ProviderId;
      preferredModel?: string;
    }
  ): Promise<{
    file: PersonalFile;
    previousVersion: number;
    provider: string;
    model?: string;
  }>;
}

export interface InboxToolHandler {
  getGmailConnectionInfo(userId: string): Promise<{ connected: boolean; email: string | null }>;
  syncGmailInbox(
    userId: string,
    opts?: { maxEmails?: number; provider?: ProviderId; model?: string }
  ): Promise<{ syncedCount: number; items: InboxItem[] }>;
  draftNewEmail(userId: string, input: DraftEmailInput): Promise<InboxItem>;
  updateDraft(
    userId: string,
    itemId: string,
    input: UpdateInboxDraftInput
  ): Promise<InboxItem | null>;
}

export interface CalendarToolHandler {
  isConnected(userId: string): Promise<boolean>;
  syncCalendar(userId: string): Promise<{ syncedCount: number; events: CalendarEvent[] }>;
  listUpcomingEvents(userId: string, limit?: number): Promise<CalendarEvent[]>;
}

export interface CodieAssistantServiceOptions {
  store: DataStore;
  assistantStore: AssistantDataStore;
  getProvider: (id: ProviderId) => AgentTaskProvider;
  credentialEncryptionKey: string;
  rateLimiter?: SlidingWindowRateLimiter;
  llmResponder?: AssistantLlmResponder;
  artifactGenerator?: ArtifactGenerator;
  fileService?: PersonalFileToolHandler;
  inboxService?: InboxToolHandler;
  calendarService?: CalendarToolHandler;
}

const REMINDER_PATTERNS = [
  /^remind\s+me\b/i,
  /^(set|create|add|schedule)\s+(a\s+)?reminder\b/i,
  /^schedule\s+(a\s+)?(plan|meeting|call|task)\b/i,
];

const MEMORY_PATTERNS = [
  /^remember(?:\s+that)?\s+(.+)$/i,
  /^(?:save|store)\s+(?:note|memory|preference)\s*[:\-]?\s*(.+)$/i,
  /^don'?t\s+forget\s+(?:that\s+)?(.+)$/i,
];

const ARTIFACT_PATTERNS = [
  /^(draw|create|generate|make|build|show)\s+(me\s+)?(a\s+|an\s+)?(.*\b)?(diagram|flowchart|sequence\s+diagram|er\s+diagram|architecture\s+diagram)\b/i,
  /\b(explain|describe|illustrate|visualize|show)\b.*\b(in|as|with|using)\s+(a\s+)?(diagram|flowchart|mermaid)\b/i,
  /\bdiagram\s+(of|for|explaining)\b/i,
  /^(write|create|generate|draft|prepare)\s+(me\s+)?(a\s+|an\s+)?(.*\b)?(documentation|docs|doc|readme|architecture\s+doc|spec)\b/i,
  /^document\s+/i,
];

const CODING_VERBS = [
  'fix',
  'implement',
  'refactor',
  'build',
  'create pr',
  'open pr',
  'add test',
  'debug',
  'update code',
  'run agent',
  'code ',
];

const DEFAULT_PROVIDER_PRIORITY: ProviderId[] = [
  'gemini_antigravity',
  'claude_routine',
  'github_copilot',
];

function inferMemoryCategory(content: string): MemoryCategory {
  const lower = content.toLowerCase();
  if (/(call|email|phone|whatsapp|meet|contact|friend|boss)/.test(lower)) {
    return 'contact';
  }
  if (/(plan|trip|flight|deadline|tomorrow|next week|goal)/.test(lower)) {
    return 'plan';
  }
  if (/(repo|project|walkie|codie|branch|flutter|backend|stack)/.test(lower)) {
    return 'project';
  }
  return 'preference';
}

function extractRelativeOffsetMs(text: string): number | null {
  const relMatch = text.match(
    /\bin\s+(\d+)\s*(min|mins|minute|minutes|hr|hrs|hour|hours|day|days)\b/i
  );
  if (!relMatch) return null;

  const amount = Number.parseInt(relMatch[1], 10);
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const unit = relMatch[2].toLowerCase();
  if (unit.startsWith('min')) return amount * 60_000;
  if (unit.startsWith('hr') || unit.startsWith('hour')) return amount * 3_600_000;
  if (unit.startsWith('day')) return amount * 86_400_000;
  return null;
}

function extractTimeOfDay(text: string): { hour: number; minute: number } | null {
  const match = text.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
  if (!match) return null;

  const rawHour = Number.parseInt(match[1], 10);
  const minute = match[2] ? Number.parseInt(match[2], 10) : 0;
  const meridiem = match[3]?.toLowerCase();

  if (!match[2] && !meridiem) {
    // Avoid mistaking random standalone numbers ("5 items") for a clock time without "at" + am/pm
    return null;
  }
  if (rawHour > 23 || minute > 59) return null;

  let hour = rawHour;
  if (meridiem === 'pm' && hour < 12) hour += 12;
  if (meridiem === 'am' && hour === 12) hour = 0;
  return { hour, minute };
}

export function parseReminderRequest(
  message: string,
  now = new Date()
): { title: string; dueAt: Date; recurrenceRule: string | null } {
  const lower = message.toLowerCase();
  const recurrenceRule = /\b(every day|daily)\b/i.test(lower)
    ? 'daily'
    : /\b(every week|weekly)\b/i.test(lower)
      ? 'weekly'
      : null;

  let dueAt: Date | null = null;
  const relOffset = extractRelativeOffsetMs(message);
  if (relOffset !== null) {
    dueAt = new Date(now.getTime() + relOffset);
  } else {
    const isTomorrow = /\btomorrow\b/i.test(lower);
    const time = extractTimeOfDay(message);

    if (isTomorrow || time) {
      const candidate = new Date(now.getTime());
      if (isTomorrow) {
        candidate.setDate(candidate.getDate() + 1);
      }
      if (time) {
        candidate.setHours(time.hour, time.minute, 0, 0);
        if (!isTomorrow && candidate.getTime() <= now.getTime()) {
          candidate.setDate(candidate.getDate() + 1);
        }
      } else {
        candidate.setHours(9, 0, 0, 0);
      }
      dueAt = candidate;
    }
  }

  if (!dueAt) {
    // Sensible default: 1 hour from now if user didn't specify a clock time
    dueAt = new Date(now.getTime() + 60 * 60 * 1000);
  }

  const cleanedTitle = message
    .replace(
      /^(remind\s+me|(?:set|create|add|schedule)\s+(?:a\s+)?(?:reminder|plan|meeting|call|task))\s*/i,
      ''
    )
    .replace(/\b(in\s+\d+\s*(?:min|mins|minute|minutes|hr|hrs|hour|hours|day|days))\b/gi, '')
    .replace(/\b(tomorrow|today|daily|every\s+day|weekly|every\s+week)\b/gi, '')
    .replace(/\b(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi, '')
    .replace(/\bat\s+\d{1,2}:\d{2}\b/gi, '')
    .replace(/^(to|that|about)\s+/i, '')
    .replace(/\s+/g, ' ')
    .replace(/^[,\s:-]+|[,\s:-]+$/g, '')
    .trim();

  return {
    title: cleanedTitle || message.trim(),
    dueAt,
    recurrenceRule,
  };
}

function isBriefingQuery(text: string): boolean {
  const lower = text.toLowerCase();
  return /(briefing|upcoming|my plans|schedule|agenda|what'?s due|reminders?)/.test(lower);
}

function isTaskStatusQuery(text: string): boolean {
  const lower = text.toLowerCase();
  return /(task status|coding tasks|pull request|open pr|what are my agents doing)/.test(
    lower
  );
}

function findMatchingRepo(message: string, repos: Repo[], explicitRepoId?: string): Repo | null {
  if (explicitRepoId) {
    return repos.find((r) => r.id === explicitRepoId) ?? null;
  }

  const lower = message.toLowerCase();
  for (const repo of repos) {
    const shortName = repo.fullName.split('/')[1]?.toLowerCase() ?? '';
    if (
      lower.includes(repo.fullName.toLowerCase()) ||
      (shortName && new RegExp(`\\b${shortName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(lower))
    ) {
      return repo;
    }
  }
  return repos.length === 1 ? repos[0] : null;
}

function looksLikeCodingCommand(message: string, explicitRepoId?: string): boolean {
  if (explicitRepoId) return true;
  const lower = message.toLowerCase();
  return CODING_VERBS.some((verb) => lower.includes(verb));
}

function isDocumentOrFileRequest(message: string): boolean {
  return (
    /\b(my\s+file|my\s+doc|my\s+document|uploaded\s+file|uploaded\s+doc|personal\s+file|file\s+vault)\b/i.test(
      message
    ) ||
    /\b(update|edit|modify|improve|rewrite|read|show|check|summarize|review|proofread)\b.*\b(document|file|letter|report|contract|resume|cv)\b/i.test(
      message
    )
  );
}

function isInboxOrCalendarRequest(message: string): boolean {
  return (
    /\b(check|sync|read|summarize|show|any|unread|list|what'?s\s+(on|in))\b.*\b(email|emails|gmail|inbox|whatsapp|messages|calendar|schedule|events|meetings|agenda)\b/i.test(
      message
    ) ||
    /\b(whatsapp|busy\s+digest|catch\s+up)\b/i.test(message) ||
    /\b(write|draft|compose|prepare|reply|send)\b.*\b(email|mail|whatsapp)\b/i.test(message)
  );
}

function isCompoundRequest(message: string): boolean {
  const lower = message.toLowerCase();
  const hasConnector = /\b(and then|and also|,\s*then|\bthen\b)\b/.test(lower) ||
    /\band\b/.test(lower);
  if (!hasConnector) return false;

  let matchedDomains = 0;
  if (/\b(cv|resume|file|document)\b/.test(lower)) matchedDomains += 1;
  if (/\b(diagram|flowchart|doc|documentation|readme)\b/.test(lower)) matchedDomains += 1;
  if (/\b(remind|reminder|schedule|alarm)\b/.test(lower)) matchedDomains += 1;
  if (/\b(remember|memory|note)\b/.test(lower)) matchedDomains += 1;
  if (/\b(email|inbox|gmail|whatsapp|messages|calendar|meeting|events)\b/.test(lower)) matchedDomains += 1;
  if (/\b(fix|implement|refactor|pr|branch|repo)\b/.test(lower)) matchedDomains += 1;

  return matchedDomains >= 2;
}

interface ParsedToolAction {
  thought?: string;
  tool: string;
  args: Record<string, unknown>;
}

function extractJsonAction(raw: string): ParsedToolAction | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*\n?([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() || trimmed;

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }

  try {
    const parsed = JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Record<
      string,
      unknown
    >;
    if (typeof parsed.tool !== 'string' || !parsed.tool.trim()) {
      return null;
    }
    return {
      thought: typeof parsed.thought === 'string' ? parsed.thought : undefined,
      tool: parsed.tool.trim(),
      args:
        parsed.args && typeof parsed.args === 'object'
          ? (parsed.args as Record<string, unknown>)
          : {},
    };
  } catch {
    return null;
  }
}

function formatBriefingReply(context: AssistantLlmContext): string {
  const activeReminders = context.reminders.filter((r) => r.status !== 'completed');
  const activeTasks = context.recentTasks.filter(
    (t) =>
      t.status === 'queued' ||
      t.status === 'in_progress' ||
      t.status === 'awaiting_review'
  );

  const lines: string[] = ['Here is your current Codie briefing:'];
  if (activeReminders.length === 0) {
    lines.push('• Reminders & Plans: No pending reminders scheduled.');
  } else {
    lines.push(`• Upcoming Plans & Reminders (${activeReminders.length}):`);
    for (const r of activeReminders.slice(0, 5)) {
      const when = new Date(r.dueAt).toLocaleString();
      lines.push(`  - ${r.title} (${when}${r.recurrenceRule ? `, ${r.recurrenceRule}` : ''})`);
    }
  }

  if (activeTasks.length === 0) {
    lines.push('• Coding Agents: No active or review-pending coding runs.');
  } else {
    lines.push(`• Coding Agents (${activeTasks.length} active):`);
    for (const t of activeTasks.slice(0, 5)) {
      lines.push(
        `  - [${t.status}] ${t.repoFullName ?? 'repo'}: ${t.prompt.slice(0, 70)}`
      );
    }
  }

  if (context.memories.length > 0) {
    lines.push(`• Saved Memories: ${context.memories.length} personal context items active.`);
  }

  return lines.join('\n');
}

function buildFallbackChatReply(context: AssistantLlmContext): string {
  if (isBriefingQuery(context.message) || isTaskStatusQuery(context.message)) {
    return formatBriefingReply(context);
  }

  const activeRemindersCount = context.reminders.filter(
    (r) => r.status !== 'completed'
  ).length;
  const activeTasksCount = context.recentTasks.filter(
    (t) => t.status === 'queued' || t.status === 'in_progress' || t.status === 'awaiting_review'
  ).length;

  return [
    `I heard: "${context.message}".`,
    `Right now you have ${activeRemindersCount} active reminder(s), ${activeTasksCount} active coding task(s), and ${context.memories.length} saved memory item(s).`,
    'Tip: You can ask me to "Remind me tomorrow at 9am to...", "Remember that I prefer...", or "Fix <issue> in <repo>" to act directly.',
  ].join('\n\n');
}

/**
 * Uses the user's connected Claude or Gemini credentials on the backend when available
 * to answer conversational queries, returning null cleanly if unavailable offline.
 */
export class ProviderBackedAssistantResponder implements AssistantLlmResponder {
  constructor(
    private readonly store: DataStore,
    private readonly encryptionKey: string,
    private readonly fetchFn: typeof fetch = fetch
  ) {}

  private buildPrompt(context: AssistantLlmContext): string {
    return [
      "You are Codie, a concise, capable personal chief of staff and engineering assistant inspired by Tony Stark's Friday.",
      'Be practical, direct, and grounded strictly in the user context below.',
      '',
      `User memories: ${JSON.stringify(context.memories.slice(0, 10).map((m) => `[${m.category}] ${m.content}`))}`,
      `Pending reminders: ${JSON.stringify(context.reminders.filter((r) => r.status !== 'completed').slice(0, 8).map((r) => ({ title: r.title, dueAt: r.dueAt, status: r.status })))}`,
      `Recent coding tasks: ${JSON.stringify(context.recentTasks.slice(0, 5).map((t) => ({ repo: t.repoFullName, status: t.status, prompt: t.prompt.slice(0, 80) })))}`,
      ...(context.attachedFile
        ? [
            '',
            `Attached Document (${context.attachedFile.name}, v${context.attachedFile.version}):`,
            '--- DOCUMENT START ---',
            context.attachedFile.textContent.slice(0, 12000),
            '--- DOCUMENT END ---',
          ]
        : []),
      '',
      `User message: ${context.message}`,
    ].join('\n');
  }

  private async tryClaude(
    prompt: string,
    rawSecret: string,
    modelOverride?: string
  ): Promise<{ reply?: AssistantLlmReply; errorReason?: string }> {
    const parsed = parseClaudeCredential(rawSecret);
    if (parsed.mode === 'claude_cli') {
      const model = modelOverride || parsed.model || 'sonnet';
      try {
        const bin = await resolveClaudeBinary();
        const { stdout } = await execFileAsync(
          bin,
          ['-p', prompt, '--output-format', 'text', '--model', model],
          { timeout: 60_000 }
        );
        if (stdout.trim()) {
          return {
            reply: {
              content: stdout.trim(),
              provider: 'claude_routine',
              model,
            },
          };
        }
      } catch (err) {
        return {
          errorReason: err instanceof Error ? err.message : 'Claude CLI execution failed',
        };
      }
      return { errorReason: 'Claude CLI returned an empty response.' };
    }

    if (parsed.mode === 'managed_agents') {
      const model = modelOverride || 'claude-sonnet-4-6';
      try {
        const resp = await this.fetchFn('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'x-api-key': parsed.apiKey,
            'anthropic-version': '2023-06-01',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model,
            max_tokens: 1024,
            messages: [{ role: 'user', content: prompt }],
          }),
        });
        if (!resp.ok) {
          const text = await resp.text();
          return { errorReason: `Anthropic API error (${resp.status}): ${text.slice(0, 180)}` };
        }
        const json = (await resp.json()) as {
          content?: Array<{ type?: string; text?: string }>;
        };
        const replyText = (json.content ?? [])
          .map((c) => (c.type === 'text' && typeof c.text === 'string' ? c.text.trim() : ''))
          .filter(Boolean)
          .join('\n')
          .trim();
        if (replyText) {
          return {
            reply: {
              content: replyText,
              provider: 'claude_routine',
              model,
            },
          };
        }
      } catch (err) {
        return {
          errorReason: err instanceof Error ? err.message : 'Anthropic API request failed',
        };
      }
    }

    return {
      errorReason:
        'Claude Routine webhooks only run repository tasks. Connect Claude Max CLI or an Anthropic API key for chat Q&A.',
    };
  }

  private async tryGemini(
    prompt: string,
    rawSecret: string,
    modelOverride?: string
  ): Promise<{ reply?: AssistantLlmReply; errorReason?: string }> {
    const config = parseAntigravityConfig(rawSecret);
    const model = modelOverride || config.model || 'gemini-4-hydrogen-medium';
    try {
      const bin = await resolveAgyBinary();
      const { stdout } = await execFileAsync(
        bin,
        ['-p', prompt, '--output-format', 'text', '--mode', 'ask', '--model', model],
        { timeout: 60_000 }
      );
      if (stdout.trim()) {
        return {
          reply: {
            content: stdout.trim(),
            provider: 'gemini_antigravity',
            model,
          },
        };
      }
      return { errorReason: 'Antigravity Gemini CLI returned an empty response.' };
    } catch (err) {
      return {
        errorReason: err instanceof Error ? err.message : 'Gemini CLI execution failed',
      };
    }
  }

  private async tryCopilotChat(
    prompt: string,
    pat: string,
    modelOverride?: string
  ): Promise<{ reply?: AssistantLlmReply; errorReason?: string }> {
    const model = modelOverride || 'openai/gpt-4.1';
    try {
      const resp = await this.fetchFn(
        'https://models.github.ai/inference/chat/completions',
        {
          method: 'POST',
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${pat}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model,
            messages: [{ role: 'user', content: prompt }],
          }),
        }
      );
      if (!resp.ok) {
        if (resp.status === 401 || resp.status === 403) {
          return {
            errorReason:
              'GitHub Copilot PAT lacks GitHub Models chat permission (models:read). Switch to Gemini/Claude for chat, or add models:read scope.',
          };
        }
        const detail = await resp.text();
        return {
          errorReason: `GitHub Models API error (${resp.status}): ${detail.slice(0, 180)}`,
        };
      }
      const data = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content?.trim();
      if (content) {
        return {
          reply: {
            content,
            provider: 'github_copilot',
            model,
          },
        };
      }
      return { errorReason: 'GitHub Models API returned an empty response.' };
    } catch (err) {
      return {
        errorReason: err instanceof Error ? err.message : 'GitHub Models request failed',
      };
    }
  }

  async generateFromPrompt(params: {
    userId: string;
    prompt: string;
    preferredProvider?: ProviderId;
    preferredModel?: string;
  }): Promise<AssistantLlmReply | null> {
    const providersToTry: ProviderId[] = params.preferredProvider
      ? [params.preferredProvider]
      : ['claude_routine', 'gemini_antigravity', 'github_copilot'];

    for (const providerId of providersToTry) {
      const encrypted = await this.store.getEncryptedUserCredential(
        params.userId,
        providerId
      );
      if (!encrypted) {
        if (params.preferredProvider) {
          return {
            content: `${providerId} is not connected yet. Connect it under the Coding tab first, or switch Codie's chat model to Auto / another connected provider.`,
            provider: 'local',
          };
        }
        continue;
      }

      const secret = decryptSecret(encrypted, this.encryptionKey);
      const outcome =
        providerId === 'claude_routine'
          ? await this.tryClaude(params.prompt, secret, params.preferredModel)
          : providerId === 'gemini_antigravity'
            ? await this.tryGemini(params.prompt, secret, params.preferredModel)
            : await this.tryCopilotChat(params.prompt, secret, params.preferredModel);

      if (outcome.reply) {
        return outcome.reply;
      }

      if (params.preferredProvider && outcome.errorReason) {
        return {
          content: `Could not answer using ${providerId}${params.preferredModel ? ` (${params.preferredModel})` : ''}: ${outcome.errorReason}`,
          provider: 'local',
        };
      }
    }

    return null;
  }

  async generateReply(context: AssistantLlmContext): Promise<AssistantLlmReply | null> {
    return this.generateFromPrompt({
      userId: context.userId,
      prompt: this.buildPrompt(context),
      preferredProvider: context.preferredProvider,
      preferredModel: context.preferredModel,
    });
  }
}

export class CodieAssistantService {
  private readonly store: DataStore;
  private readonly assistantStore: AssistantDataStore;
  private readonly getProvider: (id: ProviderId) => AgentTaskProvider;
  private readonly credentialEncryptionKey: string;
  private readonly rateLimiter?: SlidingWindowRateLimiter;
  private readonly llmResponder: AssistantLlmResponder;
  private readonly artifactGenerator?: ArtifactGenerator;
  private readonly fileService?: PersonalFileToolHandler;
  private readonly inboxService?: InboxToolHandler;
  private readonly calendarService?: CalendarToolHandler;

  constructor(options: CodieAssistantServiceOptions) {
    this.store = options.store;
    this.assistantStore = options.assistantStore;
    this.getProvider = options.getProvider;
    this.credentialEncryptionKey = options.credentialEncryptionKey;
    this.rateLimiter = options.rateLimiter;
    this.llmResponder =
      options.llmResponder ??
      new ProviderBackedAssistantResponder(
        options.store,
        options.credentialEncryptionKey
      );
    this.artifactGenerator = options.artifactGenerator;
    this.fileService = options.fileService;
    this.inboxService = options.inboxService;
    this.calendarService = options.calendarService;
  }

  private async resolveCodingProviderForUser(
    userId: string,
    preferred?: ProviderId
  ): Promise<{ providerId: ProviderId; token: string } | null> {
    const order = preferred
      ? [preferred, ...DEFAULT_PROVIDER_PRIORITY.filter((p) => p !== preferred)]
      : DEFAULT_PROVIDER_PRIORITY;

    for (const providerId of order) {
      const encrypted = await this.store.getEncryptedUserCredential(
        userId,
        providerId
      );
      if (encrypted) {
        return {
          providerId,
          token: decryptSecret(encrypted, this.credentialEncryptionKey),
        };
      }
    }
    return null;
  }

  private async launchCodingTask(params: {
    userId: string;
    repo: Repo;
    prompt: string;
    providerId?: ProviderId;
    model?: string;
  }): Promise<Task> {
    const resolvedCred = await this.resolveCodingProviderForUser(
      params.userId,
      params.providerId
    );
    if (!resolvedCred) {
      throw new Error(
        'No coding provider credential connected yet. Connect Copilot, Claude, or Gemini first.'
      );
    }

    if (this.rateLimiter) {
      const limit = this.rateLimiter.consume(params.userId);
      if (!limit.allowed) {
        throw Object.assign(
          new Error(
            `Task creation rate limit exceeded. Please retry in ${limit.retryAfterSeconds}s.`
          ),
          { statusCode: 429, retryAfterSeconds: limit.retryAfterSeconds }
        );
      }
    }

    const encryptedGithubToken =
      resolvedCred.providerId === 'github_copilot'
        ? null
        : await this.store.getEncryptedGithubToken(params.userId);
    const repoAccessToken = encryptedGithubToken
      ? decryptSecret(encryptedGithubToken, this.credentialEncryptionKey)
      : undefined;

    const provider = this.getProvider(resolvedCred.providerId);
    const created = await provider.createTask({
      userId: params.userId,
      repoFullName: params.repo.fullName,
      baseBranch: params.repo.defaultBranch,
      prompt: params.prompt,
      userCredentials: {
        provider: resolvedCred.providerId,
        token: resolvedCred.token,
      },
      ...(repoAccessToken ? { repoAccessToken } : {}),
      ...(params.model ? { model: params.model } : {}),
    });

    return this.store.createTaskWithEvent({
      repoId: params.repo.id,
      userId: params.userId,
      provider: resolvedCred.providerId,
      providerTaskId: created.providerTaskId,
      status: 'queued',
      prompt: params.prompt,
      baseBranch: params.repo.defaultBranch,
      ...(params.model ? { model: params.model } : {}),
      repoFullName: params.repo.fullName,
    });
  }

  private async callRawPrompt(params: {
    userId: string;
    prompt: string;
    preferredProvider?: ProviderId;
    preferredModel?: string;
  }): Promise<AssistantLlmReply | null> {
    if (this.llmResponder.generateFromPrompt) {
      return this.llmResponder.generateFromPrompt(params);
    }
    const raw = await this.llmResponder.generateReply({
      userId: params.userId,
      message: params.prompt,
      preferredProvider: params.preferredProvider,
      preferredModel: params.preferredModel,
      memories: [],
      reminders: [],
      recentTasks: [],
      connectedRepos: [],
    });
    if (!raw) return null;
    if (typeof raw === 'string') {
      return {
        content: raw,
        provider: params.preferredProvider ?? 'local',
        model: params.preferredModel,
      };
    }
    return raw;
  }

  private async handleMultiStepToolLoop(
    userId: string,
    input: AssistantChatInput
  ): Promise<AssistantChatResponse> {
    const message = input.message.trim();
    const [files, repos, memories, reminders] = await Promise.all([
      this.assistantStore.listPersonalFilesForUser(userId),
      this.store.listConnectedRepos(userId),
      this.assistantStore.listMemoriesForUser(userId),
      this.assistantStore.listRemindersForUser(userId),
    ]);

    const executedSteps: ExecutedToolStep[] = [];
    const observations: Array<{ step: number; tool: string; result: unknown }> = [];
    let createdTask: Task | undefined;
    let createdReminder: Reminder | undefined;
    let createdMemory: Memory | undefined;
    let createdArtifact: Artifact | undefined;
    let updatedFile: PersonalFile | undefined;
    let draftedInboxItem: InboxItem | undefined;
    let usedProvider: ProviderId | 'local' = input.provider ?? 'local';
    let usedModel: string | undefined = input.model;
    let finalMessageText = '';

    const MAX_STEPS = 4;
    for (let step = 1; step <= MAX_STEPS; step += 1) {
      const plannerPrompt = [
        'You are Codie, a multi-step personal assistant orchestrator.',
        'Respond ONLY with a single valid JSON object: {"thought":"...","tool":"...","args":{...}}.',
        'Available tools:',
        '- list_files: {"category"?: "cv"|"document"|"note"}',
        '- read_file: {"fileId"?: string, "query"?: string}',
        '- update_file: {"fileId"?: string, "query"?: string, "instruction": string}',
        '- generate_artifact: {"prompt": string, "kind": "markdown_doc"|"mermaid_diagram", "title"?: string}',
        '- create_reminder: {"title": string, "dueAtIso"?: string, "offsetMinutes"?: number, "recurrenceRule"?: "daily"|"weekly"}',
        '- save_memory: {"content": string, "category"?: "preference"|"plan"|"contact"|"project"}',
        '- get_inbox_digest: {}',
        '- get_whatsapp_messages: {"sender"?: string, "limit"?: number}',
        '- sync_inbox: {}',
        '- draft_email: {"recipientEmail": string, "recipientName"?: string, "subject": string, "instruction": string}',
        '- draft_whatsapp_reply: {"sender"?: string, "inboxItemId"?: string, "instruction": string}',
        '- get_calendar: {}',
        '- create_coding_task: {"prompt": string, "repoId"?: string}',
        '- get_briefing: {}',
        '- final_answer: {"message": string}',
        '',
        'NOTE: Never auto-send emails or WhatsApp messages. draft_email and draft_whatsapp_reply always prepare a draft requiring explicit user confirmation.',
        '',
        `User Files (${files.length}): ${JSON.stringify(files.slice(0, 12).map((f) => ({ id: f.id, name: f.name, category: f.category, version: f.version })))}`,
        `Connected Repos: ${JSON.stringify(repos.slice(0, 8).map((r) => ({ id: r.id, fullName: r.fullName })))}`,
        `Previous observations: ${JSON.stringify(observations)}`,
        `User Request: ${message}`,
      ].join('\n');

      const reply = await this.callRawPrompt({
        userId,
        prompt: plannerPrompt,
        preferredProvider: input.provider,
        preferredModel: input.model,
      });

      const isErrorNotice =
        reply?.provider === 'local' &&
        (reply.content.startsWith('Could not answer using ') ||
          reply.content.includes('is not connected yet'));

      if (reply && !isErrorNotice) {
        usedProvider = reply.provider;
        if (reply.model) usedModel = reply.model;
      }

      const parsedAction =
        reply && !isErrorNotice ? extractJsonAction(reply.content) : null;

      if (!parsedAction) {
        // Deterministic safety net if prompt mentions documents/files on step 1 without structured JSON tool output
        if (step === 1 && (isDocumentOrFileRequest(message) || Boolean(input.attachedFileId)) && this.fileService) {
          const wantsEdit = /\b(update|edit|modify|improve|rewrite|add|tailor|save)\b/i.test(
            message
          );
          if (wantsEdit) {
            try {
              const editOutcome = await this.fileService.applyAiEdit(userId, {
                fileId: input.attachedFileId,
                query: message,
                instruction: message,
                preferredProvider: input.provider,
                preferredModel: input.model,
              });
              updatedFile = editOutcome.file;
              usedProvider = (editOutcome.provider as ProviderId | 'local') ?? usedProvider;
              usedModel = editOutcome.model ?? usedModel;
              executedSteps.push({
                tool: 'update_file',
                summary: `Updated ${updatedFile.name} (v${updatedFile.version})`,
              });
              finalMessageText = `Updated **${updatedFile.name}** to v${updatedFile.version}. You can preview, copy, or download the updated file below.`;
            } catch (err) {
              finalMessageText =
                err instanceof Error ? err.message : 'Unable to locate document.';
            }
          } else {
            const matched = await this.fileService.findBestMatchingFile(userId, {
              fileId: input.attachedFileId,
              query: message,
            });
            if (matched) {
              updatedFile = matched;
              executedSteps.push({
                tool: 'read_file',
                summary: `Read ${matched.name} (v${matched.version})`,
              });
              finalMessageText = `Loaded **${matched.name}** (v${matched.version}). Ask me what edits you'd like to apply!`;
            } else {
              finalMessageText =
                'No uploaded document found yet. Tap the attach icon in Codie Chat to upload or paste a document first.';
            }
          }
          break;
        }

        if (step === 1 && isInboxOrCalendarRequest(message)) {
          const emailMatch = /([a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,})/.exec(message);
          const wantsDraft = /\b(write|draft|compose|prepare|reply|send)\b.*\b(email|mail)\b/i.test(
            message
          );
          if (wantsDraft && this.inboxService) {
            if (!emailMatch) {
              finalMessageText =
                'Tell me the recipient email address (e.g. "Draft an email to alex@example.com about Friday meeting") and I will prepare the draft for your review.';
            } else {
              const subjectMatch = /\babout\s+(.+)$/i.exec(message);
              const subject = subjectMatch?.[1]?.trim().slice(0, 80) || 'Follow-up';
              draftedInboxItem = await this.inboxService.draftNewEmail(userId, {
                recipientEmail: emailMatch[1],
                subject: subject.charAt(0).toUpperCase() + subject.slice(1),
                instruction: message,
                provider: input.provider,
                model: input.model,
              });
              executedSteps.push({
                tool: 'draft_email',
                summary: `Drafted email to ${emailMatch[1]}`,
              });
              finalMessageText = `Prepared an email draft to **${emailMatch[1]}** (Subject: "${draftedInboxItem.draftSubject}"). Review it below and tap **Approve & Send** when ready.`;
            }
            break;
          }

          if (/\b(calendar|schedule|events|meetings|agenda)\b/i.test(message) && this.calendarService) {
            const connected = await this.calendarService.isConnected(userId);
            if (!connected) {
              finalMessageText =
                'Google Calendar (.ics) is not connected yet. Open Plans or Inbox to paste your Secret iCal URL.';
            } else {
              try {
                await this.calendarService.syncCalendar(userId);
              } catch {
                // Use cached events if sync fails
              }
              const events = await this.calendarService.listUpcomingEvents(userId, 10);
              executedSteps.push({
                tool: 'get_calendar',
                summary: `Loaded ${events.length} calendar event(s)`,
              });
              finalMessageText =
                events.length === 0
                  ? 'No upcoming events found on your synced Google Calendar.'
                  : [
                      `Upcoming Google Calendar Events (${events.length}):`,
                      ...events
                        .slice(0, 5)
                        .map((ev) => `- ${ev.title} (${new Date(ev.startsAt).toLocaleString()})`),
                    ].join('\n');
            }
            break;
          }

          if (/\b(whatsapp|busy\s+digest|catch\s+up)\b/i.test(message)) {
            const allItems = await this.assistantStore.listInboxItemsForUser(userId, 20);
            const waItems = allItems.filter((i) => i.channel === 'whatsapp');
            const wantsWaReply = /\b(reply|respond|send|draft|create|write)\b/i.test(message);

            if (wantsWaReply && waItems.length > 0 && this.inboxService) {
              const lowerMsg = message.toLowerCase();
              const matchedWa =
                waItems.find((i) => lowerMsg.includes(i.sender.toLowerCase())) ?? waItems[0];
              const updatedDraft = await this.inboxService.updateDraft(userId, matchedWa.id, {
                instruction: message,
                provider: input.provider,
                model: input.model,
              });
              if (updatedDraft) {
                draftedInboxItem = updatedDraft;
                executedSteps.push({
                  tool: 'draft_whatsapp_reply',
                  summary: `Drafted WhatsApp reply to ${updatedDraft.sender}`,
                });
                finalMessageText = `Prepared a WhatsApp reply for **${updatedDraft.sender}** using your saved documents & memories. Review it below and tap **Approve & Reply** to send via WhatsApp.`;
                break;
              }
            }

            executedSteps.push({
              tool: 'get_whatsapp_messages',
              summary: `Loaded ${waItems.length} WhatsApp notification(s)`,
            });
            finalMessageText =
              waItems.length === 0
                ? 'No WhatsApp messages captured yet. Enable WhatsApp Notification Access or test capture from the Inbox tab.'
                : [
                    `WhatsApp Catch-up Digest (${waItems.length} message${waItems.length === 1 ? '' : 's'}):`,
                    ...waItems
                      .slice(0, 6)
                      .map(
                        (it) =>
                          `- [${it.priority.toUpperCase()}] ${it.sender}${it.subjectOrChat && it.subjectOrChat !== it.sender ? ` (${it.subjectOrChat})` : ''}: ${it.summary}`
                      ),
                  ].join('\n');
            break;
          }

          if (this.inboxService) {
            const conn = await this.inboxService.getGmailConnectionInfo(userId);
            if (conn.connected) {
              try {
                await this.inboxService.syncGmailInbox(userId, {
                  maxEmails: 5,
                  provider: input.provider,
                  model: input.model,
                });
              } catch {
                // Use stored items
              }
            }
            const items = await this.assistantStore.listInboxItemsForUser(userId, 10);
            executedSteps.push({
              tool: 'get_inbox_digest',
              summary: `Loaded ${items.length} inbox item(s)`,
            });
            if (items.length === 0) {
              finalMessageText = conn.connected
                ? `Your Gmail (${conn.email}) has no unread items synced right now.`
                : 'Gmail is not connected yet. Open the Inbox tab to connect your Gmail account.';
            } else {
              finalMessageText = [
                `Inbox Summary (${items.length} item${items.length === 1 ? '' : 's'}):`,
                ...items
                  .slice(0, 5)
                  .map(
                    (it) =>
                      `- [${it.priority.toUpperCase()}] ${it.sender}: ${it.summary}`
                  ),
              ].join('\n');
            }
            break;
          }
        }

        if (reply && !isErrorNotice && reply.content.trim()) {
          finalMessageText = reply.content.trim();
        } else {
          finalMessageText =
            observations.length > 0
              ? `Completed ${executedSteps.map((s) => s.summary).join(' → ')}.`
              : buildFallbackChatReply({
                  userId,
                  message,
                  memories,
                  reminders,
                  recentTasks: await this.store.listUserTasks(userId),
                  connectedRepos: repos,
                });
        }
        break;
      }

      if (parsedAction.tool === 'final_answer') {
        finalMessageText =
          typeof parsedAction.args.message === 'string' && parsedAction.args.message.trim()
            ? parsedAction.args.message.trim()
            : 'All requested steps are complete.';
        break;
      }

      let toolOutput: unknown;
      try {
        switch (parsedAction.tool) {
          case 'list_files': {
            const category =
              typeof parsedAction.args.category === 'string'
                ? (parsedAction.args.category as PersonalFileCategory)
                : undefined;
            const list = await this.assistantStore.listPersonalFilesForUser(
              userId,
              category
            );
            executedSteps.push({
              tool: 'list_files',
              summary: `Listed ${list.length} file(s)`,
            });
            toolOutput = list.map((f) => ({
              id: f.id,
              name: f.name,
              category: f.category,
              version: f.version,
            }));
            break;
          }
          case 'read_file': {
            const matched = this.fileService
              ? await this.fileService.findBestMatchingFile(userId, {
                  fileId:
                    typeof parsedAction.args.fileId === 'string'
                      ? parsedAction.args.fileId
                      : undefined,
                  query:
                    typeof parsedAction.args.query === 'string'
                      ? parsedAction.args.query
                      : message,
                })
              : null;
            if (!matched) {
              toolOutput = { error: 'No matching file uploaded yet.' };
            } else {
              updatedFile = matched;
              executedSteps.push({
                tool: 'read_file',
                summary: `Read ${matched.name} (v${matched.version})`,
              });
              toolOutput = {
                id: matched.id,
                name: matched.name,
                category: matched.category,
                version: matched.version,
                textContent: matched.textContent.slice(0, 4000),
              };
            }
            break;
          }
          case 'update_file': {
            if (!this.fileService) {
              toolOutput = { error: 'Personal file service unavailable.' };
              break;
            }
            const instruction =
              typeof parsedAction.args.instruction === 'string' &&
              parsedAction.args.instruction.trim()
                ? parsedAction.args.instruction.trim()
                : message;
            const editOutcome = await this.fileService.applyAiEdit(userId, {
              fileId:
                typeof parsedAction.args.fileId === 'string'
                  ? parsedAction.args.fileId
                  : undefined,
              query:
                typeof parsedAction.args.query === 'string'
                  ? parsedAction.args.query
                  : message,
              instruction,
              preferredProvider: input.provider,
              preferredModel: input.model,
            });
            updatedFile = editOutcome.file;
            executedSteps.push({
              tool: 'update_file',
              summary: `Updated ${updatedFile.name} (v${updatedFile.version})`,
            });
            toolOutput = {
              id: updatedFile.id,
              name: updatedFile.name,
              version: updatedFile.version,
              preview: updatedFile.textContent.slice(0, 600),
            };
            break;
          }
          case 'generate_artifact': {
            if (!this.artifactGenerator) {
              toolOutput = { error: 'Artifact generator unavailable.' };
              break;
            }
            const artPrompt =
              typeof parsedAction.args.prompt === 'string' && parsedAction.args.prompt.trim()
                ? parsedAction.args.prompt.trim()
                : message;
            const artKind =
              parsedAction.args.kind === 'markdown_doc' ||
              parsedAction.args.kind === 'mermaid_diagram'
                ? parsedAction.args.kind
                : 'auto';
            createdArtifact = await this.artifactGenerator.generate(userId, {
              prompt: artPrompt,
              kind: artKind,
              title:
                typeof parsedAction.args.title === 'string'
                  ? parsedAction.args.title
                  : undefined,
              repoId: input.repoId,
              provider: input.provider,
              model: input.model,
            });
            executedSteps.push({
              tool: 'generate_artifact',
              summary: `Created ${createdArtifact.title}`,
            });
            toolOutput = {
              id: createdArtifact.id,
              kind: createdArtifact.kind,
              title: createdArtifact.title,
            };
            break;
          }
          case 'create_reminder': {
            const title =
              typeof parsedAction.args.title === 'string' && parsedAction.args.title.trim()
                ? parsedAction.args.title.trim()
                : message;
            let dueDate: Date;
            if (typeof parsedAction.args.dueAtIso === 'string') {
              const candidate = new Date(parsedAction.args.dueAtIso);
              dueDate = Number.isNaN(candidate.getTime())
                ? new Date(Date.now() + 60 * 60_000)
                : candidate;
            } else if (typeof parsedAction.args.offsetMinutes === 'number') {
              dueDate = new Date(
                Date.now() + Math.max(1, parsedAction.args.offsetMinutes) * 60_000
              );
            } else {
              dueDate = parseReminderRequest(message).dueAt;
            }
            createdReminder = await this.assistantStore.createReminder(userId, {
              title,
              dueAt: dueDate.toISOString(),
              recurrenceRule:
                typeof parsedAction.args.recurrenceRule === 'string'
                  ? parsedAction.args.recurrenceRule
                  : null,
              source: 'assistant',
            });
            executedSteps.push({
              tool: 'create_reminder',
              summary: `Scheduled "${createdReminder.title}"`,
            });
            toolOutput = {
              id: createdReminder.id,
              title: createdReminder.title,
              dueAt: createdReminder.dueAt,
            };
            break;
          }
          case 'save_memory': {
            const content =
              typeof parsedAction.args.content === 'string' &&
              parsedAction.args.content.trim()
                ? parsedAction.args.content.trim()
                : message;
            const category =
              typeof parsedAction.args.category === 'string'
                ? (parsedAction.args.category as MemoryCategory)
                : inferMemoryCategory(content);
            createdMemory = await this.assistantStore.createMemory(userId, {
              category,
              content,
            });
            executedSteps.push({
              tool: 'save_memory',
              summary: `Saved ${category} memory`,
            });
            toolOutput = { id: createdMemory.id, category: createdMemory.category };
            break;
          }
          case 'create_coding_task': {
            const targetRepo = findMatchingRepo(
              message,
              repos,
              typeof parsedAction.args.repoId === 'string'
                ? parsedAction.args.repoId
                : input.repoId
            );
            if (!targetRepo) {
              toolOutput = { error: 'No matching connected repository found.' };
              break;
            }
            const taskPrompt =
              typeof parsedAction.args.prompt === 'string' && parsedAction.args.prompt.trim()
                ? parsedAction.args.prompt.trim()
                : message;
            createdTask = await this.launchCodingTask({
              userId,
              repo: targetRepo,
              prompt: taskPrompt,
              providerId: input.provider,
              model: input.model,
            });
            executedSteps.push({
              tool: 'create_coding_task',
              summary: `Launched task on ${targetRepo.fullName}`,
            });
            toolOutput = { id: createdTask.id, repo: targetRepo.fullName };
            break;
          }
          case 'get_inbox_digest': {
            const items = await this.assistantStore.listInboxItemsForUser(userId, 12);
            const events = this.calendarService
              ? await this.calendarService.listUpcomingEvents(userId, 8)
              : [];
            executedSteps.push({
              tool: 'get_inbox_digest',
              summary: `Loaded ${items.length} inbox item(s) & ${events.length} event(s)`,
            });
            toolOutput = {
              items: items.map((i) => ({
                id: i.id,
                channel: i.channel,
                sender: i.sender,
                senderEmail: i.senderEmail,
                subject: i.subjectOrChat,
                priority: i.priority,
                status: i.status,
                summary: i.summary,
                messageText: i.snippet?.slice(0, 600),
              })),
              upcomingEvents: events.map((e) => ({
                title: e.title,
                startsAt: e.startsAt,
                location: e.location,
              })),
            };
            break;
          }
          case 'get_whatsapp_messages': {
            const senderFilter =
              typeof parsedAction.args.sender === 'string'
                ? parsedAction.args.sender.trim().toLowerCase()
                : '';
            const limit =
              typeof parsedAction.args.limit === 'number'
                ? Math.min(20, Math.max(1, parsedAction.args.limit))
                : 10;
            const all = await this.assistantStore.listInboxItemsForUser(userId, 30);
            const wa = all
              .filter(
                (i) =>
                  i.channel === 'whatsapp' &&
                  (!senderFilter ||
                    i.sender.toLowerCase().includes(senderFilter) ||
                    (i.subjectOrChat ?? '').toLowerCase().includes(senderFilter))
              )
              .slice(0, limit);
            executedSteps.push({
              tool: 'get_whatsapp_messages',
              summary: `Read ${wa.length} WhatsApp message(s)`,
            });
            toolOutput = wa.map((i) => ({
              id: i.id,
              sender: i.sender,
              chat: i.subjectOrChat,
              priority: i.priority,
              summary: i.summary,
              messageText: i.snippet ?? i.summary,
              receivedAt: i.receivedAt,
            }));
            break;
          }
          case 'sync_inbox': {
            const emailRes = this.inboxService
              ? await this.inboxService
                  .syncGmailInbox(userId, {
                    maxEmails: 10,
                    provider: input.provider,
                    model: input.model,
                  })
                  .catch((err) => ({
                    syncedCount: 0,
                    items: [],
                    error: err instanceof Error ? err.message : 'Gmail sync skipped',
                  }))
              : { syncedCount: 0, items: [] };
            const calRes =
              this.calendarService && (await this.calendarService.isConnected(userId))
                ? await this.calendarService.syncCalendar(userId).catch(() => ({
                    syncedCount: 0,
                    events: [],
                  }))
                : { syncedCount: 0, events: [] };
            executedSteps.push({
              tool: 'sync_inbox',
              summary: `Synced ${emailRes.syncedCount} email(s) & ${calRes.syncedCount} calendar event(s)`,
            });
            toolOutput = {
              emailSynced: emailRes.syncedCount,
              calendarSynced: calRes.syncedCount,
              items: emailRes.items.slice(0, 6).map((i) => ({
                id: i.id,
                sender: i.sender,
                subject: i.subjectOrChat,
                priority: i.priority,
                summary: i.summary,
              })),
            };
            break;
          }
          case 'draft_email': {
            if (!this.inboxService) {
              toolOutput = { error: 'Inbox service unavailable.' };
              break;
            }
            const recipientEmail =
              typeof parsedAction.args.recipientEmail === 'string'
                ? parsedAction.args.recipientEmail.trim()
                : '';
            if (!recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
              toolOutput = { error: 'Valid recipientEmail is required to draft an email.' };
              break;
            }
            const subject =
              typeof parsedAction.args.subject === 'string' && parsedAction.args.subject.trim()
                ? parsedAction.args.subject.trim()
                : 'Follow-up';
            draftedInboxItem = await this.inboxService.draftNewEmail(userId, {
              recipientEmail,
              recipientName:
                typeof parsedAction.args.recipientName === 'string'
                  ? parsedAction.args.recipientName
                  : undefined,
              subject,
              instruction:
                typeof parsedAction.args.instruction === 'string'
                  ? parsedAction.args.instruction
                  : message,
              bodyText:
                typeof parsedAction.args.bodyText === 'string'
                  ? parsedAction.args.bodyText
                  : undefined,
              provider: input.provider,
              model: input.model,
            });
            executedSteps.push({
              tool: 'draft_email',
              summary: `Drafted email to ${recipientEmail}`,
            });
            toolOutput = {
              id: draftedInboxItem.id,
              recipientEmail,
              subject: draftedInboxItem.draftSubject,
              status: draftedInboxItem.status,
              requiresUserApprovalToSend: true,
            };
            break;
          }
          case 'draft_whatsapp_reply': {
            if (!this.inboxService) {
              toolOutput = { error: 'Inbox service unavailable.' };
              break;
            }
            const explicitId =
              typeof parsedAction.args.inboxItemId === 'string'
                ? parsedAction.args.inboxItemId.trim()
                : '';
            const senderHint =
              typeof parsedAction.args.sender === 'string'
                ? parsedAction.args.sender.trim().toLowerCase()
                : '';
            const allWa = (await this.assistantStore.listInboxItemsForUser(userId, 25)).filter(
              (i) => i.channel === 'whatsapp'
            );
            const target =
              (explicitId ? allWa.find((i) => i.id === explicitId) : undefined) ??
              (senderHint
                ? allWa.find(
                    (i) =>
                      i.sender.toLowerCase().includes(senderHint) ||
                      (i.subjectOrChat ?? '').toLowerCase().includes(senderHint)
                  )
                : undefined) ??
              allWa[0];

            if (!target) {
              toolOutput = { error: 'No captured WhatsApp message found to reply to.' };
              break;
            }

            const updated = await this.inboxService.updateDraft(userId, target.id, {
              instruction:
                typeof parsedAction.args.instruction === 'string' &&
                parsedAction.args.instruction.trim()
                  ? parsedAction.args.instruction.trim()
                  : message,
              provider: input.provider,
              model: input.model,
            });
            if (!updated) {
              toolOutput = { error: 'Failed to draft WhatsApp reply.' };
              break;
            }

            draftedInboxItem = updated;
            executedSteps.push({
              tool: 'draft_whatsapp_reply',
              summary: `Drafted WhatsApp reply to ${updated.sender}`,
            });
            toolOutput = {
              id: updated.id,
              sender: updated.sender,
              draftReply: updated.draftReply,
              status: updated.status,
              requiresUserApprovalToSend: true,
            };
            break;
          }
          case 'get_calendar': {
            if (!this.calendarService) {
              toolOutput = { error: 'Calendar service unavailable.' };
              break;
            }
            const events = await this.calendarService.listUpcomingEvents(userId, 12);
            executedSteps.push({
              tool: 'get_calendar',
              summary: `Loaded ${events.length} calendar event(s)`,
            });
            toolOutput = events.map((e) => ({
              title: e.title,
              startsAt: e.startsAt,
              endsAt: e.endsAt,
              location: e.location,
            }));
            break;
          }
          case 'get_briefing': {
            executedSteps.push({
              tool: 'get_briefing',
              summary: 'Fetched reminders & active tasks',
            });
            toolOutput = {
              briefing: buildFallbackChatReply({
                userId,
                message,
                memories,
                reminders,
                recentTasks: await this.store.listUserTasks(userId),
                connectedRepos: repos,
              }),
            };
            break;
          }
          default:
            toolOutput = { error: `Unknown tool "${parsedAction.tool}"` };
        }
      } catch (err) {
        toolOutput = {
          error: err instanceof Error ? err.message : 'Tool execution error',
        };
      }

      observations.push({ step, tool: parsedAction.tool, result: toolOutput });
    }

    if (!finalMessageText) {
      finalMessageText =
        executedSteps.length > 0
          ? `Done: ${executedSteps.map((s) => s.summary).join(' → ')}.`
          : 'Processed your request.';
    }

    const resolvedIntent = draftedInboxItem || isInboxOrCalendarRequest(message)
      ? 'inbox'
      : createdArtifact
        ? 'artifact'
        : createdTask
          ? 'coding'
          : createdReminder
            ? 'reminder'
            : createdMemory
              ? 'memory'
              : 'chat';

    const userMessage = await this.assistantStore.createAssistantMessage({
      userId,
      role: 'user',
      intent: resolvedIntent,
      content: message,
      metadata: {
        ...(input.provider ? { requestedProvider: input.provider } : {}),
        ...(input.model ? { requestedModel: input.model } : {}),
      },
    });

    const assistantMessage = await this.assistantStore.createAssistantMessage({
      userId,
      role: 'assistant',
      intent: resolvedIntent,
      content: finalMessageText,
      metadata: {
        provider: usedProvider,
        ...(usedModel ? { model: usedModel } : {}),
        ...(executedSteps.length > 0 ? { executedSteps } : {}),
        ...(createdArtifact ? { artifactId: createdArtifact.id, kind: createdArtifact.kind } : {}),
        ...(updatedFile ? { fileId: updatedFile.id, fileName: updatedFile.name, fileVersion: updatedFile.version } : {}),
        ...(draftedInboxItem
          ? {
              inboxItemId: draftedInboxItem.id,
              draftSubject: draftedInboxItem.draftSubject,
              recipientEmail: draftedInboxItem.senderEmail,
              draftStatus: draftedInboxItem.status,
            }
          : {}),
        ...(createdTask ? { taskId: createdTask.id, repoFullName: createdTask.repoFullName } : {}),
        ...(createdReminder ? { reminderId: createdReminder.id, dueAt: createdReminder.dueAt } : {}),
        ...(createdMemory ? { memoryId: createdMemory.id, category: createdMemory.category } : {}),
      },
    });

    return {
      userMessage,
      assistantMessage,
      ...(createdTask ? { createdTask } : {}),
      ...(createdReminder ? { createdReminder } : {}),
      ...(createdMemory ? { createdMemory } : {}),
      ...(createdArtifact ? { createdArtifact } : {}),
      ...(updatedFile ? { updatedFile } : {}),
      ...(draftedInboxItem ? { draftedInboxItem } : {}),
      ...(executedSteps.length > 0 ? { executedSteps } : {}),
    };
  }

  async handleChat(
    userId: string,
    input: AssistantChatInput
  ): Promise<AssistantChatResponse> {
    const message = input.message.trim();

    // 0. If user explicitly attached a document or asks for review/Q&A on it:
    // - Mutation prompts ("update", "rewrite", "edit", "save") use the tool/editor loop.
    // - Inspection/grammar/summary prompts answer directly with the attached document in context.
    if (input.attachedFileId) {
      const attached = await this.assistantStore.findPersonalFileForUser(
        input.attachedFileId,
        userId
      );
      if (attached) {
        const wantsFileEdit = /\b(update|edit|modify|rewrite|apply\s+changes|save)\b/i.test(
          message
        );
        if (wantsFileEdit || isCompoundRequest(message)) {
          return this.handleMultiStepToolLoop(userId, input);
        }

        const [memories, reminders, recentTasks, repos] = await Promise.all([
          this.assistantStore.listMemoriesForUser(userId),
          this.assistantStore.listRemindersForUser(userId),
          this.store.listUserTasks(userId),
          this.store.listConnectedRepos(userId),
        ]);

        const executedSteps: ExecutedToolStep[] = [
          {
            tool: 'read_file',
            summary: `Read ${attached.name} (v${attached.version})`,
          },
        ];

        const context: AssistantLlmContext = {
          userId,
          message,
          preferredProvider: input.provider,
          preferredModel: input.model,
          attachedFile: attached,
          memories,
          reminders,
          recentTasks,
          connectedRepos: repos,
        };

        const rawReply = await this.llmResponder.generateReply(context);
        const resolvedReply: AssistantLlmReply =
          typeof rawReply === 'string'
            ? {
                content: rawReply,
                provider: input.provider ?? 'local',
                ...(input.model ? { model: input.model } : {}),
              }
            : rawReply ?? {
                content: `Loaded ${attached.name} (${attached.textContent.length} chars), but no AI provider is currently online to analyze it.`,
                provider: 'local',
              };

        const userMessage = await this.assistantStore.createAssistantMessage({
          userId,
          role: 'user',
          intent: 'chat',
          content: message,
          metadata: {
            attachedFileId: attached.id,
            attachedFileName: attached.name,
            ...(input.provider ? { requestedProvider: input.provider } : {}),
            ...(input.model ? { requestedModel: input.model } : {}),
          },
        });

        const assistantMessage = await this.assistantStore.createAssistantMessage({
          userId,
          role: 'assistant',
          intent: 'chat',
          content: resolvedReply.content,
          metadata: {
            provider: resolvedReply.provider,
            ...(resolvedReply.model ? { model: resolvedReply.model } : {}),
            fileId: attached.id,
            fileName: attached.name,
            fileVersion: attached.version,
            executedSteps,
          },
        });

        return {
          userMessage,
          assistantMessage,
          updatedFile: attached,
          executedSteps,
        };
      }
    }

    // 0b. Compound multi-step, document, or inbox/calendar workflows run through the tool loop
    if (
      isDocumentOrFileRequest(message) ||
      isInboxOrCalendarRequest(message) ||
      isCompoundRequest(message)
    ) {
      return this.handleMultiStepToolLoop(userId, input);
    }

    // 1. Memory capture intent
    for (const pattern of MEMORY_PATTERNS) {
      const match = message.match(pattern);
      if (match && match[1]?.trim()) {
        const content = match[1].trim();
        const category = inferMemoryCategory(content);
        const userMessage = await this.assistantStore.createAssistantMessage({
          userId,
          role: 'user',
          intent: 'memory',
          content: message,
        });
        const createdMemory = await this.assistantStore.createMemory(userId, {
          category,
          content,
        });
        const assistantMessage = await this.assistantStore.createAssistantMessage({
          userId,
          role: 'assistant',
          intent: 'memory',
          content: `Got it — I saved this under ${category} memory: "${createdMemory.content}"`,
          metadata: { memoryId: createdMemory.id, category },
        });
        return { userMessage, assistantMessage, createdMemory };
      }
    }

    // 2. Reminder scheduling intent
    if (REMINDER_PATTERNS.some((pattern) => pattern.test(message))) {
      const parsed = parseReminderRequest(message);
      const userMessage = await this.assistantStore.createAssistantMessage({
        userId,
        role: 'user',
        intent: 'reminder',
        content: message,
      });
      const createdReminder = await this.assistantStore.createReminder(userId, {
        title: parsed.title,
        dueAt: parsed.dueAt.toISOString(),
        recurrenceRule: parsed.recurrenceRule,
        source: 'assistant',
      });
      const formattedTime = new Date(createdReminder.dueAt).toLocaleString();
      const assistantMessage = await this.assistantStore.createAssistantMessage({
        userId,
        role: 'assistant',
        intent: 'reminder',
        content: `Scheduled reminder: "${createdReminder.title}" for ${formattedTime}${createdReminder.recurrenceRule ? ` (${createdReminder.recurrenceRule})` : ''}.`,
        metadata: { reminderId: createdReminder.id, dueAt: createdReminder.dueAt },
      });
      return { userMessage, assistantMessage, createdReminder };
    }

    // 2b. Docs & Diagram artifact generation intent
    if (
      this.artifactGenerator &&
      ARTIFACT_PATTERNS.some((pattern) => pattern.test(message))
    ) {
      const userMessage = await this.assistantStore.createAssistantMessage({
        userId,
        role: 'user',
        intent: 'artifact',
        content: message,
        metadata: {
          ...(input.repoId ? { repoId: input.repoId } : {}),
          ...(input.provider ? { requestedProvider: input.provider } : {}),
          ...(input.model ? { requestedModel: input.model } : {}),
        },
      });
      const createdArtifact = await this.artifactGenerator.generate(userId, {
        prompt: message,
        kind: 'auto',
        repoId: input.repoId,
        provider: input.provider,
        model: input.model,
      });
      const label =
        createdArtifact.kind === 'mermaid_diagram'
          ? 'Mermaid diagram'
          : 'Markdown document';
      const assistantMessage = await this.assistantStore.createAssistantMessage({
        userId,
        role: 'assistant',
        intent: 'artifact',
        content: `Created ${label}: "${createdArtifact.title}". Tap below to preview${createdArtifact.renderedSvg ? ' the rendered diagram' : ''} or commit it to GitHub.`,
        metadata: {
          artifactId: createdArtifact.id,
          kind: createdArtifact.kind,
          ...(createdArtifact.provider ? { provider: createdArtifact.provider } : {}),
          ...(createdArtifact.model ? { model: createdArtifact.model } : {}),
        },
      });
      return { userMessage, assistantMessage, createdArtifact };
    }

    // 3. Coding task delegation intent
    const repos = await this.store.listConnectedRepos(userId);
    const targetRepo = findMatchingRepo(message, repos, input.repoId);
    if (looksLikeCodingCommand(message, input.repoId) && targetRepo) {
      const resolvedCred = await this.resolveCodingProviderForUser(
        userId,
        input.provider
      );
      if (resolvedCred) {
        const createdTask = await this.launchCodingTask({
          userId,
          repo: targetRepo,
          prompt: message,
          providerId: input.provider,
          model: input.model,
        });

        const userMessage = await this.assistantStore.createAssistantMessage({
          userId,
          role: 'user',
          intent: 'coding',
          content: message,
          metadata: { repoId: targetRepo.id, repoFullName: targetRepo.fullName },
        });

        const assistantMessage = await this.assistantStore.createAssistantMessage({
          userId,
          role: 'assistant',
          intent: 'coding',
          content: `Launched ${createdTask.provider}${input.model ? ` (${input.model})` : ''} task on ${targetRepo.fullName}. I'll notify you when edits or a PR are ready for review.`,
          metadata: {
            taskId: createdTask.id,
            provider: createdTask.provider,
            ...(input.model ? { model: input.model } : {}),
            repoFullName: targetRepo.fullName,
          },
        });

        return { userMessage, assistantMessage, createdTask };
      }
    }

    // 4. Conversational / briefing / Q&A intent grounded with live user context
    const [memories, reminders, recentTasks] = await Promise.all([
      this.assistantStore.listMemoriesForUser(userId),
      this.assistantStore.listRemindersForUser(userId),
      this.store.listUserTasks(userId),
    ]);

    const context: AssistantLlmContext = {
      userId,
      message,
      preferredProvider: input.provider,
      preferredModel: input.model,
      memories,
      reminders,
      recentTasks,
      connectedRepos: repos,
    };

    const userMessage = await this.assistantStore.createAssistantMessage({
      userId,
      role: 'user',
      intent: 'chat',
      content: message,
      metadata: {
        ...(input.provider ? { requestedProvider: input.provider } : {}),
        ...(input.model ? { requestedModel: input.model } : {}),
      },
    });

    let resolvedReply: AssistantLlmReply | null = null;
    if (!isBriefingQuery(message) && !isTaskStatusQuery(message)) {
      const rawReply = await this.llmResponder.generateReply(context);
      if (typeof rawReply === 'string') {
        resolvedReply = {
          content: rawReply,
          provider: input.provider ?? 'local',
          ...(input.model ? { model: input.model } : {}),
        };
      } else {
        resolvedReply = rawReply;
      }
    }

    const finalReply = resolvedReply ?? {
      content: buildFallbackChatReply(context),
      provider: 'local' as const,
    };

    const assistantMessage = await this.assistantStore.createAssistantMessage({
      userId,
      role: 'assistant',
      intent: 'chat',
      content: finalReply.content,
      metadata: {
        provider: finalReply.provider,
        ...(finalReply.model ? { model: finalReply.model } : {}),
      },
    });

    return { userMessage, assistantMessage };
  }
}
