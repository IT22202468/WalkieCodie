import { pgTable, uuid, text, timestamp, bigint, jsonb, integer, boolean } from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';

// Users table
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  githubUserId: bigint('github_user_id', { mode: 'bigint' }).unique().notNull(),
  githubUsername: text('github_username').notNull(),
  avatarUrl: text('avatar_url'),
  encryptedGithubToken: text('encrypted_github_token'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// User credentials (encrypted tokens / PATs per provider)
export const userCredentials = pgTable('user_credentials', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(), // 'github_copilot' | 'claude_routine' | 'gemini_antigravity'
  encryptedSecret: text('encrypted_secret').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Repositories connected by users
export const repos = pgTable('repos', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  githubRepoId: bigint('github_repo_id', { mode: 'bigint' }).unique().notNull(),
  fullName: text('full_name').notNull(), // "owner/repo"
  defaultBranch: text('default_branch').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Tasks delegated to AI agent providers
export const tasks = pgTable('tasks', {
  id: uuid('id').primaryKey().defaultRandom(),
  repoId: uuid('repo_id')
    .notNull()
    .references(() => repos.id, { onDelete: 'cascade' }),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(), // 'github_copilot' | 'claude_routine' | 'gemini_antigravity'
  providerTaskId: text('provider_task_id').notNull(),
  status: text('status').notNull(), // queued | in_progress | awaiting_review | completed | failed | timed_out | cancelled
  prompt: text('prompt').notNull(),
  prUrl: text('pr_url'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Events logged per task
export const taskEvents = pgTable('task_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  taskId: uuid('task_id')
    .notNull()
    .references(() => tasks.id, { onDelete: 'cascade' }),
  type: text('type').notNull(), // prompt_submitted | status_change | activity | followup | pr_opened | error
  payload: jsonb('payload').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Registered mobile push notification tokens (FCM/APNs)
export const devicePushTokens = pgTable('device_push_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  token: text('token').unique().notNull(),
  platform: text('platform').notNull(), // 'ios' | 'android'
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Table relations
export const usersRelations = relations(users, ({ many }) => ({
  credentials: many(userCredentials),
  repos: many(repos),
  tasks: many(tasks),
  deviceTokens: many(devicePushTokens),
  cliRuns: many(cliRuns),
  assistantMessages: many(assistantMessages),
  reminders: many(reminders),
  memories: many(memories),
  artifacts: many(artifacts),
  personalFiles: many(personalFiles),
}));

export const userCredentialsRelations = relations(userCredentials, ({ one }) => ({
  user: one(users, {
    fields: [userCredentials.userId],
    references: [users.id],
  }),
}));

export const reposRelations = relations(repos, ({ one, many }) => ({
  user: one(users, {
    fields: [repos.userId],
    references: [users.id],
  }),
  tasks: many(tasks),
}));

export const tasksRelations = relations(tasks, ({ one, many }) => ({
  repo: one(repos, {
    fields: [tasks.repoId],
    references: [repos.id],
  }),
  user: one(users, {
    fields: [tasks.userId],
    references: [users.id],
  }),
  events: many(taskEvents),
}));

export const taskEventsRelations = relations(taskEvents, ({ one }) => ({
  task: one(tasks, {
    fields: [taskEvents.taskId],
    references: [tasks.id],
  }),
}));

export const devicePushTokensRelations = relations(devicePushTokens, ({ one }) => ({
  user: one(users, {
    fields: [devicePushTokens.userId],
    references: [users.id],
  }),
}));

// Persisted local CLI runs (`agy`, `claude`) so runs & workspaces survive backend restarts
export const cliRuns = pgTable('cli_runs', {
  id: text('id').primaryKey(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(), // 'claude_routine' | 'gemini_antigravity'
  repoFullName: text('repo_full_name').notNull(),
  baseBranch: text('base_branch').notNull(),
  branchName: text('branch_name').notNull(),
  repoDir: text('repo_dir').notNull(),
  sessionId: text('session_id'),
  model: text('model'),
  status: text('status').notNull(),
  prUrl: text('pr_url'),
  activityLog: jsonb('activity_log').$type<unknown[]>().default([]).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Codie conversational chat history & tool call metadata
export const assistantMessages = pgTable('assistant_messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  role: text('role').notNull(), // 'user' | 'assistant' | 'system'
  intent: text('intent').notNull(), // 'chat' | 'coding' | 'reminder' | 'memory' | 'artifact' | 'inbox'
  content: text('content').notNull(),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Personal plans, deadlines & proactive briefings
export const reminders = pgTable('reminders', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  notes: text('notes'),
  dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
  recurrenceRule: text('recurrence_rule'),
  status: text('status').notNull().default('pending'), // 'pending' | 'notified' | 'completed' | 'snoozed'
  source: text('source').notNull().default('manual'), // 'manual' | 'assistant' | 'calendar' | 'email' | 'whatsapp'
  notifiedAt: timestamp('notified_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Long-term personal preferences, facts & project context
export const memories = pgTable('memories', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  category: text('category').notNull().default('preference'), // 'preference' | 'plan' | 'contact' | 'project'
  content: text('content').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// Generated Markdown documentation & Mermaid/SVG architecture diagrams (Phase 12)
export const artifacts = pgTable('artifacts', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(), // 'markdown_doc' | 'mermaid_diagram'
  title: text('title').notNull(),
  prompt: text('prompt').notNull(),
  sourceContent: text('source_content').notNull(),
  renderedSvg: text('rendered_svg'),
  provider: text('provider'),
  model: text('model'),
  linkedRepoId: uuid('linked_repo_id').references(() => repos.id, {
    onDelete: 'set null',
  }),
  exportedPath: text('exported_path'),
  exportedCommitUrl: text('exported_commit_url'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// User-uploaded personal documents & CVs that Codie can read and update
export const personalFiles = pgTable('personal_files', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  category: text('category').notNull().default('document'), // 'cv' | 'document' | 'note'
  mimeType: text('mime_type').notNull().default('text/plain'),
  textContent: text('text_content').notNull(),
  version: integer('version').default(1).notNull(),
  updatedBy: text('updated_by').notNull().default('user'), // 'user' | 'codie'
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Sanitized inbox items from Gmail OAuth & future WhatsApp capture (Phases 13-14)
export const inboxItems = pgTable('inbox_items', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  channel: text('channel').notNull().default('email'), // 'email' | 'whatsapp'
  externalId: text('external_id').notNull(),
  sender: text('sender').notNull(),
  senderEmail: text('sender_email'),
  subjectOrChat: text('subject_or_chat'),
  snippet: text('snippet'),
  summary: text('summary').notNull(),
  priority: text('priority').notNull().default('normal'), // 'urgent' | 'normal' | 'low'
  draftSubject: text('draft_subject'),
  draftReply: text('draft_reply'),
  status: text('status').notNull().default('unread'), // 'unread' | 'read' | 'drafted' | 'sent' | 'archived'
  receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Synced Google Calendar .ics events (Phase 13)
export const calendarEvents = pgTable('calendar_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  externalId: text('external_id').notNull(),
  title: text('title').notNull(),
  description: text('description'),
  location: text('location'),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }),
  allDay: boolean('all_day').default(false).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const cliRunsRelations = relations(cliRuns, ({ one }) => ({
  user: one(users, {
    fields: [cliRuns.userId],
    references: [users.id],
  }),
}));

export const assistantMessagesRelations = relations(assistantMessages, ({ one }) => ({
  user: one(users, {
    fields: [assistantMessages.userId],
    references: [users.id],
  }),
}));

export const remindersRelations = relations(reminders, ({ one }) => ({
  user: one(users, {
    fields: [reminders.userId],
    references: [users.id],
  }),
}));

export const memoriesRelations = relations(memories, ({ one }) => ({
  user: one(users, {
    fields: [memories.userId],
    references: [users.id],
  }),
}));

export const artifactsRelations = relations(artifacts, ({ one }) => ({
  user: one(users, {
    fields: [artifacts.userId],
    references: [users.id],
  }),
  linkedRepo: one(repos, {
    fields: [artifacts.linkedRepoId],
    references: [repos.id],
  }),
}));

export const personalFilesRelations = relations(personalFiles, ({ one }) => ({
  user: one(users, {
    fields: [personalFiles.userId],
    references: [users.id],
  }),
}));

export const inboxItemsRelations = relations(inboxItems, ({ one }) => ({
  user: one(users, {
    fields: [inboxItems.userId],
    references: [users.id],
  }),
}));

export const calendarEventsRelations = relations(calendarEvents, ({ one }) => ({
  user: one(users, {
    fields: [calendarEvents.userId],
    references: [users.id],
  }),
}));

export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;
export type UserCredentialRow = typeof userCredentials.$inferSelect;
export type NewUserCredentialRow = typeof userCredentials.$inferInsert;
export type RepoRow = typeof repos.$inferSelect;
export type NewRepoRow = typeof repos.$inferInsert;
export type TaskRow = typeof tasks.$inferSelect;
export type NewTaskRow = typeof tasks.$inferInsert;
export type TaskEventRow = typeof taskEvents.$inferSelect;
export type NewTaskEventRow = typeof taskEvents.$inferInsert;
export type DevicePushTokenRow = typeof devicePushTokens.$inferSelect;
export type NewDevicePushTokenRow = typeof devicePushTokens.$inferInsert;
export type CliRunRow = typeof cliRuns.$inferSelect;
export type NewCliRunRow = typeof cliRuns.$inferInsert;
export type AssistantMessageRow = typeof assistantMessages.$inferSelect;
export type NewAssistantMessageRow = typeof assistantMessages.$inferInsert;
export type ReminderRow = typeof reminders.$inferSelect;
export type NewReminderRow = typeof reminders.$inferInsert;
export type MemoryRow = typeof memories.$inferSelect;
export type NewMemoryRow = typeof memories.$inferInsert;
export type ArtifactRow = typeof artifacts.$inferSelect;
export type NewArtifactRow = typeof artifacts.$inferInsert;
export type PersonalFileRow = typeof personalFiles.$inferSelect;
export type NewPersonalFileRow = typeof personalFiles.$inferInsert;
export type InboxItemRow = typeof inboxItems.$inferSelect;
export type NewInboxItemRow = typeof inboxItems.$inferInsert;
export type CalendarEventRow = typeof calendarEvents.$inferSelect;
export type NewCalendarEventRow = typeof calendarEvents.$inferInsert;
