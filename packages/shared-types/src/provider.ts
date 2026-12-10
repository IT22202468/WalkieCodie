import { z } from 'zod';

export const ProviderIdSchema = z.enum([
  'github_copilot',
  'claude_routine',
  'gemini_antigravity',
]);
export type ProviderId = z.infer<typeof ProviderIdSchema>;

export const ProviderCredentialsSchema = z.object({
  provider: ProviderIdSchema,
  token: z.string().min(1, 'Token cannot be empty'),
});
export type ProviderCredentials = z.infer<typeof ProviderCredentialsSchema>;

export const TaskActivityEventSchema = z.object({
  id: z.string(),
  type: z.string(),
  message: z.string(),
  timestamp: z.string(),
  data: z.record(z.string(), z.unknown()).optional(),
});
export type TaskActivityEvent = z.infer<typeof TaskActivityEventSchema>;

export const TaskTokenUsageSchema = z.object({
  inputTokens: z.number().int().nonnegative().default(0),
  outputTokens: z.number().int().nonnegative().default(0),
  cacheReadTokens: z.number().int().nonnegative().default(0),
  thinkingTokens: z.number().int().nonnegative().default(0),
  totalTokens: z.number().int().nonnegative().default(0),
  costUsd: z.number().nonnegative().default(0),
});
export type TaskTokenUsage = z.infer<typeof TaskTokenUsageSchema>;
