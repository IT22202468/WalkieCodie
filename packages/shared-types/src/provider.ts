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
  data: z.record(z.unknown()).optional(),
});
export type TaskActivityEvent = z.infer<typeof TaskActivityEventSchema>;
