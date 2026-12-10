import {
  pgTable,
  uuid,
  text,
  timestamp,
  bigint,
  jsonb,
  integer,
  doublePrecision,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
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
export const repos = pgTable(
  'repos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    githubRepoId: bigint('github_repo_id', { mode: 'bigint' }).notNull(),
    fullName: text('full_name').notNull(), // "owner/repo"
    defaultBranch: text('default_branch').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('repos_user_repo_uidx').on(table.userId, table.githubRepoId)]
);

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
  mode: text('mode').notNull().default('edit'), // 'edit' | 'ask'
  effort: text('effort').notNull().default('medium'), // 'low' | 'medium' | 'high'
  model: text('model'),
  prompt: text('prompt').notNull(),
  prUrl: text('pr_url'),
  inputTokens: integer('input_tokens').default(0).notNull(),
  outputTokens: integer('output_tokens').default(0).notNull(),
  cacheReadTokens: integer('cache_read_tokens').default(0).notNull(),
  thinkingTokens: integer('thinking_tokens').default(0).notNull(),
  totalTokens: integer('total_tokens').default(0).notNull(),
  costUsd: doublePrecision('cost_usd').default(0).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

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
  mode: text('mode').notNull().default('edit'),
  effort: text('effort').notNull().default('medium'),
  status: text('status').notNull(),
  prUrl: text('pr_url'),
  activityLog: jsonb('activity_log').$type<unknown[]>().default([]).notNull(),
  inputTokens: integer('input_tokens').default(0).notNull(),
  outputTokens: integer('output_tokens').default(0).notNull(),
  cacheReadTokens: integer('cache_read_tokens').default(0).notNull(),
  thinkingTokens: integer('thinking_tokens').default(0).notNull(),
  totalTokens: integer('total_tokens').default(0).notNull(),
  costUsd: doublePrecision('cost_usd').default(0).notNull(),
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

export const cliRunsRelations = relations(cliRuns, ({ one }) => ({
  user: one(users, {
    fields: [cliRuns.userId],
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
