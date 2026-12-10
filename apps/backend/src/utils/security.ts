const ABS_PATH_REGEX = /(?:\/Users\/|\/home\/|\/opt\/|\/usr\/|\/tmp\/|\/var\/|C:\\)[^\s"'`)]+/g;

/**
 * Redacts internal host filesystem paths and caps message size before returning upstream errors to API clients.
 */
export function sanitizePublicErrorMessage(
  err: unknown,
  fallback = 'Upstream request failed'
): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : fallback;
  const singleLine = raw
    .replace(/[\r\n]+/g, ' ')
    .replace(ABS_PATH_REGEX, '[path]')
    .trim();
  if (!singleLine) {
    return fallback;
  }
  return singleLine.length > 240 ? `${singleLine.slice(0, 237)}...` : singleLine;
}

/**
 * Checks whether a GitHub user is explicitly authorized to execute local host CLIs (`claude`, `agy`).
 */
export function isLocalCliAuthorized(
  githubUsername: string | undefined,
  allowedUsers?: ReadonlySet<string>
): boolean {
  if (!allowedUsers || allowedUsers.size === 0) {
    return false;
  }
  const normalized = githubUsername?.trim().toLowerCase();
  return Boolean(normalized && allowedUsers.has(normalized));
}

/**
 * Verifies that a pull request's `owner/repo` strictly matches the task's target repository.
 */
export function doesPrBelongToTaskRepo(
  prOwner: string,
  prRepo: string,
  expectedRepoFullName?: string | null
): boolean {
  if (!expectedRepoFullName || !expectedRepoFullName.trim()) {
    return false;
  }
  return `${prOwner}/${prRepo}`.toLowerCase() === expectedRepoFullName.trim().toLowerCase();
}
