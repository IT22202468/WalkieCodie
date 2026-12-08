import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.dart_tool',
  '.next',
  'coverage',
  '.turbo',
  'pods',
]);

const MAX_MAP_CHARS = 1800;
const repoMapCache = new Map<string, string>();

async function safeReadText(filePath: string, maxBytes: number): Promise<string | null> {
  try {
    const raw = await readFile(filePath, 'utf8');
    return raw.length > maxBytes ? `${raw.slice(0, maxBytes)}\n...` : raw;
  } catch {
    return null;
  }
}

async function listTree(
  dir: string,
  prefix = '',
  depth = 0,
  maxDepth = 2
): Promise<string[]> {
  if (depth > maxDepth) return [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const dirs: string[] = [];
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.env.example') continue;
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) {
        dirs.push(entry.name);
      }
    } else if (entry.isFile()) {
      files.push(entry.name);
    }
  }

  dirs.sort();
  files.sort();

  const lines: string[] = [];
  for (const d of dirs.slice(0, 14)) {
    lines.push(`${prefix}${d}/`);
    if (depth < maxDepth) {
      const sub = await listTree(path.join(dir, d), `${prefix}  `, depth + 1, maxDepth);
      lines.push(...sub);
    }
  }

  if (depth <= 1) {
    for (const f of files.slice(0, 8)) {
      lines.push(`${prefix}${f}`);
    }
  }

  return lines.slice(0, 48);
}

/**
 * Generates a compact, zero-LLM repository architecture summary cached by repo + commit SHA.
 */
export async function buildCompactRepoMap(
  repoDir: string,
  cacheKey?: string
): Promise<string | null> {
  if (cacheKey && repoMapCache.has(cacheKey)) {
    return repoMapCache.get(cacheKey)!;
  }

  const parts: string[] = [];

  // Prefer existing project agent guides when present
  const agentsDoc =
    (await safeReadText(path.join(repoDir, 'AGENTS.md'), 1100)) ??
    (await safeReadText(path.join(repoDir, 'CLAUDE.md'), 1100));

  if (agentsDoc && agentsDoc.trim()) {
    parts.push('Repo Guide (AGENTS.md):', agentsDoc.trim());
  } else {
    const pkgRaw = await safeReadText(path.join(repoDir, 'package.json'), 1500);
    if (pkgRaw) {
      try {
        const pkg = JSON.parse(pkgRaw) as {
          name?: string;
          scripts?: Record<string, string>;
        };
        if (pkg.scripts && Object.keys(pkg.scripts).length > 0) {
          const scriptSummary = Object.entries(pkg.scripts)
            .slice(0, 8)
            .map(([k, v]) => `${k}="${v}"`)
            .join(', ');
          parts.push(`Scripts: ${scriptSummary}`);
        }
      } catch {
        // ignore invalid package.json
      }
    }

    const tree = await listTree(repoDir);
    if (tree.length > 0) {
      parts.push('Structure:', tree.join('\n'));
    }
  }

  if (parts.length === 0) {
    return null;
  }

  const combined = parts.join('\n').slice(0, MAX_MAP_CHARS).trim();
  const formatted = `<repo_map>\n${combined}\n</repo_map>`;
  if (cacheKey) {
    repoMapCache.set(cacheKey, formatted);
  }
  return formatted;
}
