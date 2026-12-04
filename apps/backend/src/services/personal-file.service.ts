import AdmZip from 'adm-zip';
import { extractText as extractPdfText } from 'unpdf';
import type {
  PersonalFile,
  PersonalFileCategory,
  ProviderId,
  UploadPersonalFileInput,
} from '@walkie-codie/shared-types';
import type { AssistantLlmResponder } from './codie-assistant.service.js';
import type { AssistantDataStore } from './codie-store.js';

export interface PersonalFileServiceOptions {
  assistantStore: AssistantDataStore;
  llmResponder: AssistantLlmResponder;
}

export function inferPersonalFileCategory(
  _name: string,
  explicitCategory?: PersonalFileCategory
): PersonalFileCategory {
  if (explicitCategory) return explicitCategory;
  return 'document';
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

/**
 * Extracts readable paragraphs from a .docx archive via AdmZip (handles both standard
 * ZIP headers and data-descriptor ZIPs produced by Word, Google Docs, and macOS).
 */
export function extractTextFromDocxBuffer(buf: Buffer): string | null {
  try {
    const zip = new AdmZip(buf);
    const entry = zip.getEntry('word/document.xml');
    if (!entry) return null;
    const xml = entry.getData().toString('utf8');
    const withBreaks = xml
      .replace(/<\/w:p>/g, '\n')
      .replace(/<w:tab\/>/g, ' ')
      .replace(/<[^>]+>/g, '');
    const cleaned = decodeXmlEntities(withBreaks)
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return cleaned || null;
  } catch {
    return null;
  }
}

export async function extractTextFromPdfBuffer(buf: Buffer): Promise<string | null> {
  try {
    const result = await extractPdfText(new Uint8Array(buf), { mergePages: true });
    const text = Array.isArray(result.text)
      ? result.text.join('\n').trim()
      : String(result.text ?? '').trim();
    if (text) return text;
  } catch {
    // Fallback below for simple uncompressed literal PDFs
  }

  const raw = buf.toString('latin1');
  const extractedStrings = Array.from(raw.matchAll(/\(([^()\\]{3,})\)\s*Tj/g))
    .map((m) => m[1])
    .filter((s) => /[a-zA-Z0-9]{2}/.test(s));
  return extractedStrings.length > 0 ? extractedStrings.join('\n').trim() : null;
}

export async function extractTextFromUpload(input: UploadPersonalFileInput): Promise<{
  textContent: string;
  mimeType: string;
}> {
  const lowerName = input.name.toLowerCase();
  const mimeType =
    input.mimeType?.trim() ||
    (lowerName.endsWith('.md')
      ? 'text/markdown'
      : lowerName.endsWith('.docx')
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : lowerName.endsWith('.pdf')
          ? 'application/pdf'
          : 'text/plain');

  if (input.textContent && input.textContent.trim()) {
    return {
      textContent: input.textContent.replace(/\r\n/g, '\n').trim(),
      mimeType,
    };
  }

  if (!input.contentBase64?.trim()) {
    throw Object.assign(
      new Error('Either textContent or contentBase64 must be provided'),
      { statusCode: 400 }
    );
  }

  const buffer = Buffer.from(input.contentBase64.trim(), 'base64');
  if (buffer.length === 0) {
    throw Object.assign(new Error('Uploaded file content is empty'), {
      statusCode: 400,
    });
  }

  if (
    lowerName.endsWith('.docx') ||
    mimeType.includes('wordprocessingml.document')
  ) {
    const docxText = extractTextFromDocxBuffer(buffer);
    if (!docxText) {
      throw Object.assign(
        new Error(
          'Could not read text from this .docx file. Make sure it is a valid .docx document.'
        ),
        { statusCode: 400 }
      );
    }
    return { textContent: docxText, mimeType };
  }

  if (lowerName.endsWith('.pdf') || mimeType === 'application/pdf') {
    const pdfText = await extractTextFromPdfBuffer(buffer);
    if (!pdfText) {
      throw Object.assign(
        new Error(
          'Could not extract selectable text from this PDF (it may be a scanned image). Try a text-based PDF, .docx, .md, or pasted text.'
        ),
        { statusCode: 400 }
      );
    }
    return { textContent: pdfText, mimeType };
  }

  return {
    textContent: buffer.toString('utf8').replace(/\r\n/g, '\n').trim(),
    mimeType,
  };
}

function stripMarkdownWrapper(text: string): string {
  const match = text.match(/^```(?:markdown|md|text)?\s*\n([\s\S]*?)\n```$/i);
  return match && match[1]?.trim() ? match[1].trim() : text.trim();
}

export class PersonalFileService {
  private readonly assistantStore: AssistantDataStore;
  private readonly llmResponder: AssistantLlmResponder;

  constructor(options: PersonalFileServiceOptions) {
    this.assistantStore = options.assistantStore;
    this.llmResponder = options.llmResponder;
  }

  async uploadFile(
    userId: string,
    input: UploadPersonalFileInput
  ): Promise<PersonalFile> {
    const { textContent, mimeType } = await extractTextFromUpload(input);
    const category = inferPersonalFileCategory(input.name, input.category);
    return this.assistantStore.createPersonalFile({
      userId,
      name: input.name.trim(),
      category,
      mimeType,
      textContent,
      updatedBy: 'user',
    });
  }

  async findBestMatchingFile(
    userId: string,
    params: { fileId?: string; query?: string; category?: PersonalFileCategory }
  ): Promise<PersonalFile | null> {
    if (params.fileId) {
      return this.assistantStore.findPersonalFileForUser(params.fileId, userId);
    }

    const files = await this.assistantStore.listPersonalFilesForUser(userId);
    if (files.length === 0) return null;

    const queryLower = (params.query ?? '').toLowerCase().trim();
    if (queryLower) {
      const exactOrPartial = files.find(
        (f) =>
          f.name.toLowerCase() === queryLower ||
          f.name.toLowerCase().includes(queryLower) ||
          queryLower.includes(f.name.toLowerCase().replace(/\.[^.]+$/, ''))
      );
      if (exactOrPartial) return exactOrPartial;
    }

    if (params.category) {
      const byCategory = files.find((f) => f.category === params.category);
      if (byCategory) return byCategory;
    }

    return files[0];
  }

  async applyAiEdit(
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
  }> {
    const target = await this.findBestMatchingFile(userId, {
      fileId: params.fileId,
      query: params.query,
      category: params.category,
    });
    if (!target) {
      throw Object.assign(
        new Error(
          'No uploaded document found yet. Tap the attach icon in Codie Chat to upload or paste a file first.'
        ),
        { statusCode: 404 }
      );
    }

    const prompt = [
      'You are an expert personal assistant editing the uploaded document below.',
      'Return ONLY the complete updated document content cleanly (preserving all unchanged sections accurately). Do not include commentary before or after.',
      '',
      `File Name: ${target.name}`,
      `Edit Instruction: ${params.instruction}`,
      '',
      '--- CURRENT CONTENT ---',
      target.textContent,
      '--- END CURRENT CONTENT ---',
    ].join('\n');

    let llmResult = null;
    if (this.llmResponder.generateFromPrompt) {
      llmResult = await this.llmResponder.generateFromPrompt({
        userId,
        prompt,
        preferredProvider: params.preferredProvider,
        preferredModel: params.preferredModel,
      });
    } else {
      const raw = await this.llmResponder.generateReply({
        userId,
        message: prompt,
        preferredProvider: params.preferredProvider,
        preferredModel: params.preferredModel,
        memories: [],
        reminders: [],
        recentTasks: [],
        connectedRepos: [],
      });
      if (raw) {
        llmResult =
          typeof raw === 'string'
            ? {
                content: raw,
                provider: params.preferredProvider ?? ('local' as const),
                model: params.preferredModel,
              }
            : raw;
      }
    }

    const isErrorNotice =
      llmResult?.provider === 'local' &&
      (llmResult.content.startsWith('Could not answer using ') ||
        llmResult.content.includes('is not connected yet'));

    const updatedText =
      llmResult && !isErrorNotice && llmResult.content.trim()
        ? stripMarkdownWrapper(llmResult.content)
        : `${target.textContent}\n\n## Recent Update\n- ${params.instruction.trim()}`;

    const updated = await this.assistantStore.updatePersonalFile(target.id, userId, {
      textContent: updatedText,
      updatedBy: 'codie',
    });

    return {
      file: updated ?? target,
      previousVersion: target.version,
      provider: llmResult && !isErrorNotice ? llmResult.provider : 'local',
      model: llmResult && !isErrorNotice ? llmResult.model : undefined,
    };
  }
}
