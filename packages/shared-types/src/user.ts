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
  secret: z.string().min(1, 'Secret is required').max(4096, 'Secret is too long'),
});
export type StoreCredentialInput = z.infer<typeof StoreCredentialInputSchema>;

export const StoreCredentialBodySchema = z.object({
  secret: z
    .string()
    .trim()
    .min(1, 'Token or API key is required')
    .max(4096, 'Token or API key is too long'),
});
export type StoreCredentialBody = z.infer<typeof StoreCredentialBodySchema>;

export const DevicePlatformSchema = z.enum(['ios', 'android']);
export type DevicePlatform = z.infer<typeof DevicePlatformSchema>;

export const RegisterPushTokenInputSchema = z.object({
  token: z.string().trim().min(1, 'Push token is required'),
  platform: DevicePlatformSchema,
});
export type RegisterPushTokenInput = z.infer<typeof RegisterPushTokenInputSchema>;

export const DeletePushTokenInputSchema = z.object({
  token: z.string().trim().min(1, 'Push token is required'),
});
export type DeletePushTokenInput = z.infer<typeof DeletePushTokenInputSchema>;

export const DevicePushTokenSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  token: z.string(),
  platform: DevicePlatformSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type DevicePushToken = z.infer<typeof DevicePushTokenSchema>;
