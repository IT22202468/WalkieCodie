export * from './provider.interface.js';
export * from './github-copilot.provider.js';
export * from './claude-routine.provider.js';
export * from './gemini-antigravity.provider.js';
export * from './git-workspace.manager.js';
export * from './repo-map.builder.js';
export {
  buildSafeChildEnv,
  type CliRunStore,
  type CommandRunner,
} from './local-git-cli.runner.js';

import type { ProviderId } from '@walkie-codie/shared-types';
import { ClaudeRoutineProvider } from './claude-routine.provider.js';
import { GeminiAntigravityProvider } from './gemini-antigravity.provider.js';
import { GithubCopilotProvider } from './github-copilot.provider.js';
import type { CliRunStore } from './local-git-cli.runner.js';
import type { AgentTaskProvider } from './provider.interface.js';

export interface ProviderResolverOptions {
  cliRunStore?: CliRunStore;
  sandboxImage?: string;
}

export function createProviderResolver(options: ProviderResolverOptions = {}) {
  const copilotProvider = new GithubCopilotProvider();
  const claudeProvider = new ClaudeRoutineProvider({
    cliRunStore: options.cliRunStore,
    sandboxImage: options.sandboxImage,
  });
  const antigravityProvider = new GeminiAntigravityProvider({
    cliRunStore: options.cliRunStore,
    sandboxImage: options.sandboxImage,
  });

  return {
    getProvider(id: ProviderId): AgentTaskProvider {
      switch (id) {
        case 'github_copilot':
          return copilotProvider;
        case 'claude_routine':
          return claudeProvider;
        case 'gemini_antigravity':
          return antigravityProvider;
        default:
          throw new Error(`Unknown provider: ${id}`);
      }
    },
    async reconcileInterruptedRuns(): Promise<number> {
      const [cCount, aCount] = await Promise.all([
        claudeProvider.reconcileInterruptedRuns(),
        antigravityProvider.reconcileInterruptedRuns(),
      ]);
      return cCount + aCount;
    },
  };
}

const defaultResolver = createProviderResolver();

export function getProvider(id: ProviderId): AgentTaskProvider {
  return defaultResolver.getProvider(id);
}
