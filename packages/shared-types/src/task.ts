import { z } from 'zod';
import { ProviderIdSchema, TaskActivityEventSchema } from './provider.js';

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

export const TaskEventTypeSchema = z.enum([
  'prompt_submitted',
  'status_change',
  'activity',
  'followup',
  'pr_opened',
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
  prompt: z.string(),
  prUrl: z.string().nullable().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Task = z.infer<typeof TaskSchema>;

export const TaskEventSchema = z.object({
  id: z.string().uuid(),
  taskId: z.string().uuid(),
  type: TaskEventTypeSchema,
  payload: z.record(z.unknown()),
  createdAt: z.string().datetime(),
});
export type TaskEvent = z.infer<typeof TaskEventSchema>;

export const CreateTaskInputSchema = z.object({
  repoId: z.string().uuid(),
  prompt: z.string().min(1, 'Prompt is required'),
  provider: ProviderIdSchema,
  baseBranch: z.string().optional(),
});
export type CreateTaskInput = z.infer<typeof CreateTaskInputSchema>;

export const FollowupTaskInputSchema = z.object({
  prompt: z.string().min(1, 'Follow-up prompt cannot be empty'),
});
export type FollowupTaskInput = z.infer<typeof FollowupTaskInputSchema>;

export const TaskStatusResponseSchema = z.object({
  status: TaskStatusSchema,
  prUrl: z.string().optional(),
  activityLog: z.array(TaskActivityEventSchema).optional(),
});
export type TaskStatusResponse = z.infer<typeof TaskStatusResponseSchema>;
