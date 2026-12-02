export interface ParsedPullRequestRef {
  owner: string;
  repo: string;
  pullNumber: number;
}

/**
 * Parses a GitHub pull request HTML URL such as
 * `https://github.com/owner/repo/pull/123`.
 */
export function parsePullRequestUrl(prUrl: string): ParsedPullRequestRef | null {
  try {
    const parsed = new URL(prUrl);
    if (parsed.hostname !== 'github.com' && parsed.hostname !== 'www.github.com') {
      return null;
    }

    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length < 4 || parts[2] !== 'pull') {
      return null;
    }

    const pullNumber = Number.parseInt(parts[3], 10);
    if (!Number.isInteger(pullNumber) || pullNumber <= 0) {
      return null;
    }

    return {
      owner: parts[0],
      repo: parts[1],
      pullNumber,
    };
  } catch {
    return null;
  }
}
