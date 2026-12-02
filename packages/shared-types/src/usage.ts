import { z } from 'zod';
import { ProviderIdSchema } from './provider.js';
import { TaskStatusSchema } from './task.js';

export const ProviderUsageCountSchema = z.object({
  provider: ProviderIdSchema,
  count: z.number().int().nonnegative(),
});
export type ProviderUsageCount = z.infer<typeof ProviderUsageCountSchema>;

export const StatusUsageCountSchema = z.object({
  status: TaskStatusSchema,
  count: z.number().int().nonnegative(),
});
export type StatusUsageCount = z.infer<typeof StatusUsageCountSchema>;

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
  copilotPremiumUsage: CopilotPremiumUsageSchema,
});
export type UsageSummaryResponse = z.infer<typeof UsageSummaryResponseSchema>;
