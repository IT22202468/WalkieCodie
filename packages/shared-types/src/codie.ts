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
  attachedFileId: z.string().uuid().optional(),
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

export const ArtifactKindSchema = z.enum(['markdown_doc', 'mermaid_diagram']);
export type ArtifactKind = z.infer<typeof ArtifactKindSchema>;

export const ArtifactSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  kind: ArtifactKindSchema,
  title: z.string(),
  prompt: z.string(),
  sourceContent: z.string(),
  renderedSvg: z.string().nullable().optional(),
  provider: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
  linkedRepoId: z.string().uuid().nullable().optional(),
  exportedPath: z.string().nullable().optional(),
  exportedCommitUrl: z.string().nullable().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type Artifact = z.infer<typeof ArtifactSchema>;

export const GenerateArtifactInputSchema = z.object({
  prompt: z.string().trim().min(1, 'Artifact prompt is required').max(4000),
  kind: z.enum(['auto', 'markdown_doc', 'mermaid_diagram']).default('auto'),
  title: z.string().trim().min(1).max(200).optional(),
  repoId: z.string().uuid().optional(),
  provider: ProviderIdSchema.optional(),
  model: ModelIdSchema.optional(),
});
export type GenerateArtifactInput = z.infer<typeof GenerateArtifactInputSchema>;

export const CommitArtifactInputSchema = z.object({
  repoId: z.string().uuid(),
  filePath: z
    .string()
    .trim()
    .min(1)
    .max(240)
    .regex(/^[a-z0-9._/\-]+$/i, 'Invalid repository file path')
    .optional(),
  branch: z.string().trim().min(1).max(120).optional(),
  commitMessage: z.string().trim().min(1).max(240).optional(),
  includeRenderedSvg: z.boolean().default(false),
});
export type CommitArtifactInput = z.infer<typeof CommitArtifactInputSchema>;

export const PersonalFileCategorySchema = z.enum(['cv', 'document', 'note']);
export type PersonalFileCategory = z.infer<typeof PersonalFileCategorySchema>;

export const PersonalFileSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  name: z.string(),
  category: PersonalFileCategorySchema,
  mimeType: z.string(),
  textContent: z.string(),
  version: z.number().int().positive(),
  updatedBy: z.enum(['user', 'codie']),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type PersonalFile = z.infer<typeof PersonalFileSchema>;

export const UploadPersonalFileInputSchema = z.object({
  name: z.string().trim().min(1, 'File name is required').max(180),
  category: PersonalFileCategorySchema.optional(),
  mimeType: z.string().trim().max(120).optional(),
  textContent: z.string().optional(),
  contentBase64: z.string().optional(),
});
export type UploadPersonalFileInput = z.infer<typeof UploadPersonalFileInputSchema>;

export const UpdatePersonalFileInputSchema = z.object({
  name: z.string().trim().min(1).max(180).optional(),
  category: PersonalFileCategorySchema.optional(),
  textContent: z.string().min(1).optional(),
});
export type UpdatePersonalFileInput = z.infer<typeof UpdatePersonalFileInputSchema>;

export const ExecutedToolStepSchema = z.object({
  tool: z.string(),
  summary: z.string(),
});
export type ExecutedToolStep = z.infer<typeof ExecutedToolStepSchema>;

// Phase 13: Email & Calendar Connectors
export const InboxChannelSchema = z.enum(['email', 'whatsapp']);
export type InboxChannel = z.infer<typeof InboxChannelSchema>;

export const InboxPrioritySchema = z.enum(['urgent', 'normal', 'low']);
export type InboxPriority = z.infer<typeof InboxPrioritySchema>;

export const InboxStatusSchema = z.enum([
  'unread',
  'read',
  'drafted',
  'needs_input',
  'sent',
  'archived',
]);
export type InboxStatus = z.infer<typeof InboxStatusSchema>;

export const InboxItemSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  channel: InboxChannelSchema,
  externalId: z.string(),
  sender: z.string(),
  senderEmail: z.string().nullable().optional(),
  subjectOrChat: z.string().nullable().optional(),
  snippet: z.string().nullable().optional(),
  summary: z.string(),
  priority: InboxPrioritySchema,
  draftSubject: z.string().nullable().optional(),
  draftReply: z.string().nullable().optional(),
  status: InboxStatusSchema,
  receivedAt: z.string().datetime(),
  sentAt: z.string().datetime().nullable().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type InboxItem = z.infer<typeof InboxItemSchema>;

export const CalendarEventSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  externalId: z.string(),
  title: z.string(),
  description: z.string().nullable().optional(),
  location: z.string().nullable().optional(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime().nullable().optional(),
  allDay: z.boolean().default(false),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type CalendarEvent = z.infer<typeof CalendarEventSchema>;

export const ConnectorStatusSchema = z.object({
  gmailOauthConfigured: z.boolean(),
  gmailConnected: z.boolean(),
  gmailEmail: z.string().nullable().optional(),
  calendarIcsConnected: z.boolean(),
});
export type ConnectorStatus = z.infer<typeof ConnectorStatusSchema>;

export const InboxDigestSchema = z.object({
  connectors: ConnectorStatusSchema,
  unreadCount: z.number().int().nonnegative(),
  urgentCount: z.number().int().nonnegative(),
  draftedCount: z.number().int().nonnegative(),
  items: z.array(InboxItemSchema),
  upcomingEvents: z.array(CalendarEventSchema),
});
export type InboxDigest = z.infer<typeof InboxDigestSchema>;

export const ConnectCalendarIcsInputSchema = z.object({
  icsUrl: z.string().trim().url('A valid https:// Google Calendar iCal URL is required'),
});
export type ConnectCalendarIcsInput = z.infer<typeof ConnectCalendarIcsInputSchema>;

export const SyncInboxInputSchema = z.object({
  includeEmail: z.boolean().default(true),
  includeCalendar: z.boolean().default(true),
  maxEmails: z.number().int().min(1).max(25).default(10),
  provider: ProviderIdSchema.optional(),
  model: ModelIdSchema.optional(),
});
export type SyncInboxInput = z.infer<typeof SyncInboxInputSchema>;

export const DraftEmailInputSchema = z.object({
  recipientEmail: z.string().trim().email('Valid recipient email is required'),
  recipientName: z.string().trim().max(180).optional(),
  subject: z.string().trim().min(1).max(240),
  instruction: z.string().trim().min(1).max(4000).optional(),
  bodyText: z.string().trim().min(1).max(20000).optional(),
  provider: ProviderIdSchema.optional(),
  model: ModelIdSchema.optional(),
});
export type DraftEmailInput = z.infer<typeof DraftEmailInputSchema>;

export const UpdateInboxDraftInputSchema = z.object({
  draftSubject: z.string().trim().min(1).max(240).optional(),
  draftReply: z.string().trim().min(1).max(20000).optional(),
  instruction: z.string().trim().min(1).max(4000).optional(),
  provider: ProviderIdSchema.optional(),
  model: ModelIdSchema.optional(),
});
export type UpdateInboxDraftInput = z.infer<typeof UpdateInboxDraftInputSchema>;

export const ApproveInboxReplyInputSchema = z.object({
  draftSubject: z.string().trim().min(1).max(240).optional(),
  draftReply: z.string().trim().min(1).max(20000).optional(),
  confirmed: z.literal(true, {
    errorMap: () => ({ message: 'Explicit user confirmation is required before sending' }),
  }),
});
export type ApproveInboxReplyInput = z.infer<typeof ApproveInboxReplyInputSchema>;

// Phase 14: WhatsApp Notification Ingestion & Catch-up Digest
export const IngestNotificationInputSchema = z.object({
  packageName: z.string().trim().min(1).max(120).default('com.whatsapp'),
  externalId: z.string().trim().max(240).optional(),
  sender: z.string().trim().min(1, 'Sender name is required').max(200),
  conversationTitle: z.string().trim().max(240).optional(),
  messageText: z.string().trim().min(1, 'Message text is required').max(4000),
  receivedAt: z.string().datetime().optional(),
  provider: ProviderIdSchema.optional(),
  model: ModelIdSchema.optional(),
});
export type IngestNotificationInput = z.infer<typeof IngestNotificationInputSchema>;

// Autonomous WhatsApp auto-reply configuration (per allowlisted contact/group)
export const AutomationSettingsSchema = z.object({
  whatsappAutoReplyEnabled: z.boolean().default(false),
  allowedSenders: z.array(z.string().trim().min(1).max(160)).max(100).default([]),
  confidenceThreshold: z.number().min(0.5).max(1.0).default(0.85),
  cooldownMinutes: z.number().int().min(1).max(1440).default(5),
});
export type AutomationSettings = z.infer<typeof AutomationSettingsSchema>;

export const UpdateAutomationSettingsInputSchema = AutomationSettingsSchema.partial();
export type UpdateAutomationSettingsInput = z.infer<
  typeof UpdateAutomationSettingsInputSchema
>;

export const WhatsAppAutoReplyDecisionSchema = z.enum([
  'auto_reply',
  'ask_user',
  'manual_only',
]);
export type WhatsAppAutoReplyDecision = z.infer<typeof WhatsAppAutoReplyDecisionSchema>;

export const AssistantChatResponseSchema = z.object({
  userMessage: AssistantMessageSchema,
  assistantMessage: AssistantMessageSchema,
  createdTask: TaskSchema.optional(),
  createdReminder: ReminderSchema.optional(),
  createdMemory: MemorySchema.optional(),
  createdArtifact: ArtifactSchema.optional(),
  updatedFile: PersonalFileSchema.optional(),
  draftedInboxItem: InboxItemSchema.optional(),
  executedSteps: z.array(ExecutedToolStepSchema).optional(),
});
export type AssistantChatResponse = z.infer<typeof AssistantChatResponseSchema>;
