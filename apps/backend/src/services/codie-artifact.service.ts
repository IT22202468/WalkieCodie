import type {
  Artifact,
  ArtifactKind,
  CommitArtifactInput,
  GenerateArtifactInput,
  ProviderId,
} from '@walkie-codie/shared-types';
import { decryptSecret } from '../utils/crypto.js';
import type {
  AssistantLlmReply,
  AssistantLlmResponder,
} from './codie-assistant.service.js';
import type { AssistantDataStore } from './codie-store.js';
import type { DataStore } from './data-store.js';
import type { GitHubService, UpsertRepositoryFileResult } from './github-oauth.service.js';

export interface MermaidSvgRenderer {
  renderSvg(mermaidSource: string): Promise<string | null>;
}

export class KrokiMermaidRenderer implements MermaidSvgRenderer {
  private readonly endpointUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: { endpointUrl?: string; fetchFn?: typeof fetch } = {}) {
    this.endpointUrl = (options.endpointUrl ?? 'https://kroki.io/mermaid/svg').replace(
      /\/+$/,
      ''
    );
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async renderSvg(mermaidSource: string): Promise<string | null> {
    const trimmed = mermaidSource.trim();
    if (!trimmed) return null;

    try {
      const response = await this.fetchFn(this.endpointUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain',
          Accept: 'image/svg+xml',
        },
        body: trimmed,
        signal: AbortSignal.timeout(6_000),
      });
      if (!response.ok) {
        return null;
      }
      const svg = (await response.text()).trim();
      if (!svg.includes('<svg')) {
        return null;
      }
      return svg;
    } catch {
      return null;
    }
  }
}

export interface CodieArtifactServiceOptions {
  store: DataStore;
  assistantStore: AssistantDataStore;
  githubService: GitHubService;
  credentialEncryptionKey: string;
  llmResponder: AssistantLlmResponder;
  mermaidRenderer?: MermaidSvgRenderer;
}

const DIAGRAM_KEYWORDS = [
  'diagram',
  'flowchart',
  'flow chart',
  'sequence diagram',
  'architecture diagram',
  'er diagram',
  'entity relationship',
  'class diagram',
  'state diagram',
  'mermaid',
  'draw ',
];

export function inferArtifactKind(
  prompt: string,
  requestedKind: GenerateArtifactInput['kind'] = 'auto'
): ArtifactKind {
  if (requestedKind === 'markdown_doc' || requestedKind === 'mermaid_diagram') {
    return requestedKind;
  }
  const lower = prompt.toLowerCase();
  return DIAGRAM_KEYWORDS.some((kw) => lower.includes(kw))
    ? 'mermaid_diagram'
    : 'markdown_doc';
}

export function extractMermaidSource(rawOutput: string): string {
  const fenceMatch = rawOutput.match(/```(?:mermaid)?\s*\n([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]?.trim()) {
    return fenceMatch[1].trim();
  }
  return rawOutput.trim();
}

export function deriveArtifactTitle(
  prompt: string,
  kind: ArtifactKind,
  explicitTitle?: string,
  generatedContent?: string
): string {
  if (explicitTitle?.trim()) {
    return explicitTitle.trim().slice(0, 120);
  }
  if (kind === 'markdown_doc' && generatedContent) {
    const headingMatch = generatedContent.match(/^#\s+(.+)$/m);
    if (headingMatch && headingMatch[1]?.trim()) {
      return headingMatch[1].trim().slice(0, 120);
    }
  }
  const compact = prompt
    .replace(/^(draw|create|write|generate|make|build)\s+(a\s+|an\s+|me\s+)?/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!compact) {
    return kind === 'mermaid_diagram' ? 'Architecture Diagram' : 'Documentation';
  }
  return compact.length > 72 ? `${compact.slice(0, 69)}...` : compact;
}

function slugifyTitle(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'codie-artifact';
}

function buildFallbackArtifactSource(
  prompt: string,
  kind: ArtifactKind,
  title: string,
  repoName?: string
): string {
  if (kind === 'mermaid_diagram') {
    const label = (repoName ?? title).replace(/"/g, "'");
    return [
      'flowchart TD',
      `  User([User / Mobile App]) --> Codie[Codie Backend: ${label}]`,
      '  Codie --> Router{Intent Router}',
      '  Router -->|Docs & Diagrams| Artifacts[(Artifacts Store)]',
      '  Router -->|Coding Tasks| Providers[Copilot / Claude / Gemini]',
      '  Router -->|Plans| Scheduler[FCM Reminder Scheduler]',
    ].join('\n');
  }

  return [
    `# ${title}`,
    '',
    repoName ? `**Repository:** \`${repoName}\`` : '',
    '',
    '## Overview',
    prompt.trim(),
    '',
    '## Key Components',
    '- Client Interface: Mobile (Flutter) / API Consumers',
    '- Backend Orchestration: Fastify services, Drizzle ORM (PostgreSQL), and event streams',
    '- Integrations: Connected coding providers & notification delivery',
    '',
    '## Next Steps',
    '- Review generated sections and customize architecture details.',
    '- Export or commit directly to your target GitHub repository when ready.',
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');
}

export class CodieArtifactService {
  private readonly store: DataStore;
  private readonly assistantStore: AssistantDataStore;
  private readonly githubService: GitHubService;
  private readonly credentialEncryptionKey: string;
  private readonly llmResponder: AssistantLlmResponder;
  private readonly mermaidRenderer: MermaidSvgRenderer;

  constructor(options: CodieArtifactServiceOptions) {
    this.store = options.store;
    this.assistantStore = options.assistantStore;
    this.githubService = options.githubService;
    this.credentialEncryptionKey = options.credentialEncryptionKey;
    this.llmResponder = options.llmResponder;
    this.mermaidRenderer = options.mermaidRenderer ?? new KrokiMermaidRenderer();
  }

  private async runLlmGeneration(params: {
    userId: string;
    prompt: string;
    kind: ArtifactKind;
    repoFullName?: string;
    preferredProvider?: ProviderId;
    preferredModel?: string;
  }): Promise<AssistantLlmReply | null> {
    const instructionPrompt =
      params.kind === 'mermaid_diagram'
        ? [
            'You are a software architecture diagram generator.',
            'Output ONLY valid Mermaid diagram syntax (no conversational intro, no extra explanation).',
            'Start directly with a Mermaid header such as flowchart TD, sequenceDiagram, erDiagram, classDiagram, or stateDiagram-v2.',
            params.repoFullName ? `Target project: ${params.repoFullName}` : '',
            `Request: ${params.prompt}`,
          ]
            .filter(Boolean)
            .join('\n')
        : [
            'You are a senior technical writer creating clean, structured GitHub-flavored Markdown documentation.',
            'Start with a clear # Heading, followed by concise sections (Overview, Architecture/Flow, Setup/Usage). Output ONLY the Markdown document.',
            params.repoFullName ? `Target project: ${params.repoFullName}` : '',
            `Request: ${params.prompt}`,
          ]
            .filter(Boolean)
            .join('\n');

    if (this.llmResponder.generateFromPrompt) {
      return this.llmResponder.generateFromPrompt({
        userId: params.userId,
        prompt: instructionPrompt,
        preferredProvider: params.preferredProvider,
        preferredModel: params.preferredModel,
      });
    }

    const raw = await this.llmResponder.generateReply({
      userId: params.userId,
      message: instructionPrompt,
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

  async generate(
    userId: string,
    input: GenerateArtifactInput
  ): Promise<Artifact> {
    const kind = inferArtifactKind(input.prompt, input.kind);
    const linkedRepo = input.repoId
      ? await this.store.findRepoByIdForUser(input.repoId, userId)
      : null;

    const llmReply = await this.runLlmGeneration({
      userId,
      prompt: input.prompt,
      kind,
      repoFullName: linkedRepo?.fullName,
      preferredProvider: input.provider,
      preferredModel: input.model,
    });

    const isErrorNotice =
      llmReply?.provider === 'local' &&
      (llmReply.content.startsWith('Could not answer using ') ||
        llmReply.content.includes('is not connected yet'));

    const draftTitle = deriveArtifactTitle(input.prompt, kind, input.title);
    const rawGenerated =
      llmReply && !isErrorNotice && llmReply.content.trim()
        ? llmReply.content.trim()
        : buildFallbackArtifactSource(
            input.prompt,
            kind,
            draftTitle,
            linkedRepo?.fullName
          );

    const sourceContent =
      kind === 'mermaid_diagram'
        ? extractMermaidSource(rawGenerated)
        : rawGenerated;

    const title = deriveArtifactTitle(
      input.prompt,
      kind,
      input.title,
      sourceContent
    );

    const renderedSvg =
      kind === 'mermaid_diagram'
        ? await this.mermaidRenderer.renderSvg(sourceContent)
        : null;

    const usedProvider =
      llmReply && !isErrorNotice ? llmReply.provider : 'local';
    const usedModel =
      llmReply && !isErrorNotice ? llmReply.model ?? null : null;

    return this.assistantStore.createArtifact({
      userId,
      kind,
      title,
      prompt: input.prompt,
      sourceContent,
      renderedSvg,
      provider: usedProvider,
      model: usedModel,
      linkedRepoId: linkedRepo?.id ?? null,
    });
  }

  async commitToRepo(
    userId: string,
    artifactId: string,
    input: CommitArtifactInput
  ): Promise<{ artifact: Artifact; commit: UpsertRepositoryFileResult }> {
    const artifact = await this.assistantStore.findArtifactForUser(
      artifactId,
      userId
    );
    if (!artifact) {
      throw Object.assign(new Error('Artifact not found'), { statusCode: 404 });
    }

    const repo = await this.store.findRepoByIdForUser(input.repoId, userId);
    if (!repo) {
      throw Object.assign(
        new Error('Target repository not found or not connected'),
        { statusCode: 404 }
      );
    }

    const encryptedGithubToken = await this.store.getEncryptedGithubToken(userId);
    if (!encryptedGithubToken) {
      throw Object.assign(
        new Error('GitHub access token missing; please sign in again'),
        { statusCode: 401 }
      );
    }

    if (!this.githubService.upsertRepositoryFile) {
      throw new Error('GitHub repository file export is not configured');
    }

    const [owner, repoName] = repo.fullName.split('/');
    const slug = slugifyTitle(artifact.title);
    const wantsSvg =
      artifact.kind === 'mermaid_diagram' &&
      input.includeRenderedSvg &&
      Boolean(artifact.renderedSvg);

    const defaultExt = wantsSvg
      ? '.svg'
      : artifact.kind === 'mermaid_diagram'
        ? '.mmd'
        : '.md';
    const filePath = input.filePath?.trim() || `docs/codie/${slug}${defaultExt}`;

    let fileContent: string;
    if (wantsSvg && artifact.renderedSvg) {
      fileContent = artifact.renderedSvg;
    } else if (
      artifact.kind === 'mermaid_diagram' &&
      filePath.toLowerCase().endsWith('.md')
    ) {
      fileContent = `# ${artifact.title}\n\n\`\`\`mermaid\n${artifact.sourceContent}\n\`\`\`\n`;
    } else {
      fileContent = artifact.sourceContent;
    }

    const githubToken = decryptSecret(
      encryptedGithubToken,
      this.credentialEncryptionKey
    );
    const branch = input.branch?.trim() || repo.defaultBranch;
    const message =
      input.commitMessage?.trim() || `docs(codie): add ${artifact.title}`;

    const commit = await this.githubService.upsertRepositoryFile(
      githubToken,
      owner,
      repoName,
      {
        branch,
        path: filePath,
        content: fileContent,
        message,
      }
    );

    const updated =
      (await this.assistantStore.updateArtifactExport(artifact.id, userId, {
        linkedRepoId: repo.id,
        exportedPath: commit.path,
        exportedCommitUrl: commit.commitUrl ?? commit.htmlUrl ?? null,
      })) ?? artifact;

    return { artifact: updated, commit };
  }
}
