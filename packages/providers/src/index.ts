export * from './provider.interface.js';
export * from './github-copilot.provider.js';
export * from './claude-routine.provider.js';
export * from './gemini-antigravity.provider.js';

import type { AgentTaskProvider } from './provider.interface.js';
import { GithubCopilotProvider } from './github-copilot.provider.js';
import { ClaudeRoutineProvider } from './claude-routine.provider.js';
import { GeminiAntigravityProvider } from './gemini-antigravity.provider.js';
import type { ProviderId } from '@walkie-codie/shared-types';

const sharedClaudeProvider = new ClaudeRoutineProvider();
const sharedAntigravityProvider = new GeminiAntigravityProvider();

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
