import { z } from 'zod';
import { ProviderIdSchema, TaskActivityEventSchema } from './provider.js';
import { ModelIdSchema, TaskSchema, TaskStatusSchema } from './task.js';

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
  status: TaskStatusSchema,
  prUrl: z.string().nullable().optional(),
  activityLog: z.array(TaskActivityEventSchema).default([]),
  createdAt: z.string().datetime().optional(),
  updatedAt: z.string().datetime().optional(),
});
export type CliRunRecord = z.infer<typeof CliRunRecordSchema>;

export const AssistantRoleSchema = z.enum(['user', 'assistant', 'system']);
export type AssistantRole = z.infer<typeof AssistantRoleSchema>;

export const AssistantIntentSchema = z.enum([
  'chat',
  'coding',
  'reminder',
  'memory',
  'artifact',
  'inbox',
]);
export type AssistantIntent = z.infer<typeof AssistantIntentSchema>;

export const AssistantMessageSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  role: AssistantRoleSchema,
  intent: AssistantIntentSchema,
  content: z.string(),
  metadata: z.record(z.unknown()).default({}),
  createdAt: z.string().datetime(),
});
export type AssistantMessage = z.infer<typeof AssistantMessageSchema>;

export const AssistantChatInputSchema = z.object({
  message: z.string().trim().min(1, 'Message cannot be empty').max(4000),
  repoId: z.string().uuid().optional(),
  provider: ProviderIdSchema.optional(),
  model: ModelIdSchema.optional(),
});
export type AssistantChatInput = z.infer<typeof AssistantChatInputSchema>;

export const ReminderStatusSchema = z.enum([
  'pending',
  'notified',
  'completed',
  'snoozed',
]);
export type ReminderStatus = z.infer<typeof ReminderStatusSchema>;

export const ReminderSourceSchema = z.enum([
  'manual',
  'assistant',
  'calendar',
  'email',
  'whatsapp',
]);
export type ReminderSource = z.infer<typeof ReminderSourceSchema>;

export const ReminderSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  title: z.string(),
  notes: z.string().nullable().optional(),
  dueAt: z.string().datetime(),
  recurrenceRule: z.string().nullable().optional(),
  status: ReminderStatusSchema,
  source: ReminderSourceSchema,
  notifiedAt: z.string().datetime().nullable().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Reminder = z.infer<typeof ReminderSchema>;

export const CreateReminderInputSchema = z.object({
  title: z.string().trim().min(1, 'Reminder title is required').max(300),
  notes: z.string().trim().max(2000).nullable().optional(),
  dueAt: z.string().datetime('dueAt must be an ISO-8601 datetime string'),
  recurrenceRule: z.string().trim().max(100).nullable().optional(),
  source: ReminderSourceSchema.default('manual'),
});
export type CreateReminderInput = z.infer<typeof CreateReminderInputSchema>;

export const UpdateReminderInputSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  dueAt: z.string().datetime().optional(),
  recurrenceRule: z.string().trim().max(100).nullable().optional(),
  status: ReminderStatusSchema.optional(),
  snoozeMinutes: z.number().int().min(1).max(10080).optional(),
});
export type UpdateReminderInput = z.infer<typeof UpdateReminderInputSchema>;

export const MemoryCategorySchema = z.enum([
  'preference',
  'plan',
  'contact',
  'project',
]);
export type MemoryCategory = z.infer<typeof MemoryCategorySchema>;

export const MemorySchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  category: MemoryCategorySchema,
  content: z.string(),
  createdAt: z.string().datetime(),
});
export type Memory = z.infer<typeof MemorySchema>;

export const CreateMemoryInputSchema = z.object({
  category: MemoryCategorySchema.default('preference'),
  content: z.string().trim().min(1, 'Memory content is required').max(2000),
});
export type CreateMemoryInput = z.infer<typeof CreateMemoryInputSchema>;

export const AssistantChatResponseSchema = z.object({
  userMessage: AssistantMessageSchema,
  assistantMessage: AssistantMessageSchema,
  createdTask: TaskSchema.optional(),
  createdReminder: ReminderSchema.optional(),
  createdMemory: MemorySchema.optional(),
});
export type AssistantChatResponse = z.infer<typeof AssistantChatResponseSchema>;
