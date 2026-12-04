export * from './provider.interface.js';
export * from './local-git-cli.runner.js';
export * from './github-copilot.provider.js';
export * from './claude-routine.provider.js';
export * from './gemini-antigravity.provider.js';

import type { AgentTaskProvider } from './provider.interface.js';
import type { CliRunStore } from './local-git-cli.runner.js';
import { GithubCopilotProvider } from './github-copilot.provider.js';
import { ClaudeRoutineProvider } from './claude-routine.provider.js';
import { GeminiAntigravityProvider } from './gemini-antigravity.provider.js';
import type { ProviderId } from '@walkie-codie/shared-types';

const sharedClaudeProvider = new ClaudeRoutineProvider();
const sharedAntigravityProvider = new GeminiAntigravityProvider();

export function createProviderResolver(options?: {
  cliRunStore?: CliRunStore;
}): {
  getProvider: (id: ProviderId) => AgentTaskProvider;
  reconcileInterruptedRuns: () => Promise<number>;
} {
  const claudeProvider = new ClaudeRoutineProvider({
    cliRunStore: options?.cliRunStore,
  });
  const antigravityProvider = new GeminiAntigravityProvider({
    cliRunStore: options?.cliRunStore,
  });

  return {
    getProvider: (id: ProviderId): AgentTaskProvider => {
      switch (id) {
        case 'github_copilot':
          return new GithubCopilotProvider();
        case 'claude_routine':
          return claudeProvider;
        case 'gemini_antigravity':
          return antigravityProvider;
        default:
          throw new Error(`Unknown provider: ${id}`);
      }
    },
    reconcileInterruptedRuns: async () => {
      const counts = await Promise.all([
        claudeProvider.reconcileInterruptedRuns(),
        antigravityProvider.reconcileInterruptedRuns(),
      ]);
      return counts.reduce((sum, count) => sum + count, 0);
    },
  };
}

export function getProvider(id: ProviderId): AgentTaskProvider {
  switch (id) {
    case 'github_copilot':
      return new GithubCopilotProvider();
    case 'claude_routine':
      return sharedClaudeProvider;
    case 'gemini_antigravity':
      return sharedAntigravityProvider;
    default:
      throw new Error(`Unknown provider: ${id}`);
  }
}
