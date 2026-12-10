import { z } from 'zod';
import {
  ProviderIdSchema,
  TaskActivityEventSchema,
  TaskTokenUsageSchema,
} from './provider.js';

export const TaskStatusSchema = z.enum([
  'queued',
  'in_progress',
  'awaiting_review',
  'completed',
  'failed',
  'timed_out',
  'cancelled',
]);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

export const TaskModeSchema = z.enum(['edit', 'ask']);
export type TaskMode = z.infer<typeof TaskModeSchema>;

export const TaskEffortSchema = z.enum(['low', 'medium', 'high']);
export type TaskEffort = z.infer<typeof TaskEffortSchema>;

export const ModelIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9][a-z0-9._:/-]{0,79}$/i, 'Invalid model identifier');

export const TaskEventTypeSchema = z.enum([
  'prompt_submitted',
  'status_change',
  'activity',
  'followup',
  'pr_opened',
  'answer',
  'error',
]);
export type TaskEventType = z.infer<typeof TaskEventTypeSchema>;

export const TaskSchema = z.object({
  id: z.string().uuid(),
  repoId: z.string().uuid(),
  userId: z.string().uuid(),
  provider: ProviderIdSchema,
  providerTaskId: z.string(),
  status: TaskStatusSchema,
  mode: TaskModeSchema.optional(),
  effort: TaskEffortSchema.optional(),
  model: z.string().nullable().optional(),
  prompt: z.string(),
  prUrl: z.string().nullable().optional(),
  repoFullName: z.string().optional(),
  tokenUsage: TaskTokenUsageSchema.optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Task = z.infer<typeof TaskSchema>;

export const CliRunRecordSchema = z.object({
  id: z.string().min(1),
  userId: z.string().uuid().nullable().optional(),
  provider: ProviderIdSchema,
  repoFullName: z.string().min(1),
  baseBranch: z.string().min(1),
  branchName: z.string().min(1),
  repoDir: z.string().min(1),
  sessionId: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
  mode: TaskModeSchema.default('edit'),
  effort: TaskEffortSchema.default('medium'),
  status: TaskStatusSchema,
  prUrl: z.string().nullable().optional(),
  activityLog: z.array(TaskActivityEventSchema).default([]),
  tokenUsage: TaskTokenUsageSchema.optional(),
  createdAt: z.string().datetime().optional(),
  updatedAt: z.string().datetime().optional(),
});
export type CliRunRecord = z.infer<typeof CliRunRecordSchema>;

export const TaskEventSchema = z.object({
  id: z.string().uuid(),
  taskId: z.string().uuid(),
  type: TaskEventTypeSchema,
  payload: z.record(z.string(), z.unknown()),
  createdAt: z.string().datetime(),
});
export type TaskEvent = z.infer<typeof TaskEventSchema>;

export const GitBranchRefSchema = z
  .string()
  .trim()
  .min(1, 'Branch name cannot be empty')
  .max(200, 'Branch name is too long')
  .regex(/^(?!-)(?!.*\.\.)(?!.*[\s:~^?*[\\\x00-\x1f]).+$/, 'Invalid git branch name');

export const CreateTaskInputSchema = z.object({
  repoId: z.string().uuid(),
  prompt: z.string().trim().min(1, 'Prompt is required').max(20_000, 'Prompt exceeds 20,000 character limit'),
  provider: ProviderIdSchema,
  baseBranch: GitBranchRefSchema.optional(),
  mode: TaskModeSchema.default('edit'),
  effort: TaskEffortSchema.default('medium'),
  model: ModelIdSchema.optional(),
  continueTaskId: z.string().uuid().optional(),
});
export type CreateTaskInput = z.infer<typeof CreateTaskInputSchema>;

export const FollowupTaskInputSchema = z.object({
  prompt: z
    .string()
    .trim()
    .min(1, 'Follow-up prompt cannot be empty')
    .max(20_000, 'Follow-up prompt exceeds 20,000 character limit'),
});
export type FollowupTaskInput = z.infer<typeof FollowupTaskInputSchema>;

export const MergeMethodSchema = z.enum(['merge', 'squash', 'rebase']);
export type MergeMethod = z.infer<typeof MergeMethodSchema>;

export const ApproveTaskInputSchema = z.object({
  mergeMethod: MergeMethodSchema.default('squash'),
  commitTitle: z.string().trim().min(1).max(256).optional(),
  expectedHeadSha: z
    .string()
    .trim()
    .regex(/^[0-9a-f]{7,64}$/i, 'Invalid commit SHA')
    .optional(),
});
export type ApproveTaskInput = z.infer<typeof ApproveTaskInputSchema>;

export const TaskStreamMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('snapshot'),
    task: TaskSchema,
    events: z.array(TaskEventSchema),
  }),
  z.object({
    type: z.literal('task_update'),
    task: TaskSchema,
    newEvents: z.array(TaskEventSchema),
  }),
]);
export type TaskStreamMessage = z.infer<typeof TaskStreamMessageSchema>;

export const TaskStatusResponseSchema = z.object({
  status: TaskStatusSchema,
  prUrl: z.string().optional(),
  activityLog: z.array(TaskActivityEventSchema).optional(),
});
export type TaskStatusResponse = z.infer<typeof TaskStatusResponseSchema>;

export const PrDiffFileSchema = z.object({
  filename: z.string(),
  status: z.string(),
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
  changes: z.number().int().nonnegative(),
  patch: z.string().nullable().optional(),
  previousFilename: z.string().nullable().optional(),
});
export type PrDiffFile = z.infer<typeof PrDiffFileSchema>;

export const TaskDiffResponseSchema = z.object({
  taskId: z.string().uuid(),
  prNumber: z.number().int().positive(),
  prTitle: z.string(),
  prState: z.string(),
  merged: z.boolean(),
  prUrl: z.string().url(),
  headRef: z.string(),
  headSha: z.string().optional(),
  baseRef: z.string(),
  totalAdditions: z.number().int().nonnegative(),
  totalDeletions: z.number().int().nonnegative(),
  changedFiles: z.number().int().nonnegative(),
  files: z.array(PrDiffFileSchema),
});
export type TaskDiffResponse = z.infer<typeof TaskDiffResponseSchema>;
