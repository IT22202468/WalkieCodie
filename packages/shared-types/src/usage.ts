import { z } from 'zod';
import { ProviderIdSchema } from './provider.js';
import { TaskStatusSchema } from './task.js';

export const ProviderUsageCountSchema = z.object({
  provider: ProviderIdSchema,
  count: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative().default(0),
  outputTokens: z.number().int().nonnegative().default(0),
  cacheReadTokens: z.number().int().nonnegative().default(0),
  thinkingTokens: z.number().int().nonnegative().default(0),
  totalTokens: z.number().int().nonnegative().default(0),
  costUsd: z.number().nonnegative().default(0),
});
export type ProviderUsageCount = z.infer<typeof ProviderUsageCountSchema>;

export const StatusUsageCountSchema = z.object({
  status: TaskStatusSchema,
  count: z.number().int().nonnegative(),
});
export type StatusUsageCount = z.infer<typeof StatusUsageCountSchema>;

export const TokenUsageSummarySchema = z.object({
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  cacheReadTokens: z.number().int().nonnegative(),
  thinkingTokens: z.number().int().nonnegative(),
  totalTokens: z.number().int().nonnegative(),
  estimatedCostUsd: z.number().nonnegative(),
  tokensThisMonth: z.number().int().nonnegative(),
  tokensLast5Hours: z.number().int().nonnegative(),
});
export type TokenUsageSummary = z.infer<typeof TokenUsageSummarySchema>;

export const QuotaBucketSchema = z.object({
  id: z.string(),
  name: z.string(),
  window: z.string(),
  remainingPercent: z.number().min(0).max(100),
  resetAt: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
});
export type QuotaBucket = z.infer<typeof QuotaBucketSchema>;

export const GeminiQuotaStatusSchema = z.object({
  available: z.boolean(),
  planLabel: z.string().optional(),
  description: z.string().optional(),
  buckets: z.array(QuotaBucketSchema).default([]),
  reason: z.string().optional(),
});
export type GeminiQuotaStatus = z.infer<typeof GeminiQuotaStatusSchema>;

export const ClaudeQuotaStatusSchema = z.object({
  available: z.boolean(),
  authMethod: z.string().optional(),
  subscriptionType: z.string().optional(),
  email: z.string().optional(),
  orgName: z.string().optional(),
  tokensLast5Hours: z.number().int().nonnegative().default(0),
  tokensLast7Days: z.number().int().nonnegative().default(0),
  costLast7DaysUsd: z.number().nonnegative().default(0),
  reason: z.string().optional(),
});
export type ClaudeQuotaStatus = z.infer<typeof ClaudeQuotaStatusSchema>;

export const CopilotPremiumUsageSchema = z.object({
  available: z.boolean(),
  totalRequests: z.number().optional(),
  billedAmount: z.number().optional(),
  periodLabel: z.string().optional(),
  reason: z.string().optional(),
});
export type CopilotPremiumUsage = z.infer<typeof CopilotPremiumUsageSchema>;

export const UsageSummaryResponseSchema = z.object({
  totalTasks: z.number().int().nonnegative(),
  tasksThisMonth: z.number().int().nonnegative(),
  tasksLast30Days: z.number().int().nonnegative(),
  byStatus: z.array(StatusUsageCountSchema),
  byProvider: z.array(ProviderUsageCountSchema),
  tokenUsage: TokenUsageSummarySchema.optional(),
  copilotPremiumUsage: CopilotPremiumUsageSchema,
  geminiQuota: GeminiQuotaStatusSchema.optional(),
  claudeQuota: ClaudeQuotaStatusSchema.optional(),
});
export type UsageSummaryResponse = z.infer<typeof UsageSummaryResponseSchema>;
