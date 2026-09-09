import { z } from 'zod';
import { ProviderIdSchema } from './provider.js';

export const UserSchema = z.object({
  id: z.string().uuid(),
  githubUserId: z.string(), // representation of bigint for JSON transport
  githubUsername: z.string(),
  avatarUrl: z.string().nullable().optional(),
  createdAt: z.string().datetime(),
});
export type User = z.infer<typeof UserSchema>;

export const UserCredentialSummarySchema = z.object({
  id: z.string().uuid(),
  provider: ProviderIdSchema,
  createdAt: z.string().datetime(),
});
export type UserCredentialSummary = z.infer<typeof UserCredentialSummarySchema>;

export const StoreCredentialInputSchema = z.object({
  provider: ProviderIdSchema,
  secret: z.string().min(1, 'Secret is required'),
});
export type StoreCredentialInput = z.infer<typeof StoreCredentialInputSchema>;
