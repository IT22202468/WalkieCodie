import { z } from 'zod';

export const RepoSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
  githubRepoId: z.string(), // bigint serialized as string
  fullName: z.string(), // "owner/repo"
  defaultBranch: z.string(),
  createdAt: z.string().datetime(),
});
export type Repo = z.infer<typeof RepoSchema>;

export const GitHubRepoSummarySchema = z.object({
  githubRepoId: z.string(),
  name: z.string(),
  owner: z.string(),
  fullName: z.string(),
  defaultBranch: z.string(),
  isPrivate: z.boolean(),
  description: z.string().nullable().optional(),
  htmlUrl: z.string().url(),
  updatedAt: z.string().nullable().optional(),
});
export type GitHubRepoSummary = z.infer<typeof GitHubRepoSummarySchema>;

export const GitHubBranchSchema = z.object({
  name: z.string(),
  isProtected: z.boolean(),
});
export type GitHubBranch = z.infer<typeof GitHubBranchSchema>;

export const ConnectRepoInputSchema = z.object({
  githubRepoId: z.string().trim().min(1).regex(/^\d+$/, 'Invalid GitHub repo id'),
  fullName: z
    .string()
    .trim()
    .min(3)
    .max(200)
    .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, 'Expected repository "owner/repo"'),
  defaultBranch: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^(?!-)(?!.*\.\.)(?!.*[\s:~^?*[\\\x00-\x1f]).+$/, 'Invalid default branch name'),
});
export type ConnectRepoInput = z.infer<typeof ConnectRepoInputSchema>;

export const DeploymentStateSchema = z.enum([
  'pending',
  'queued',
  'in_progress',
  'success',
  'failure',
  'error',
  'inactive',
  'unknown',
]);
export type DeploymentState = z.infer<typeof DeploymentStateSchema>;

export const DeploymentItemSchema = z.object({
  id: z.string(),
  environment: z.string(),
  ref: z.string(),
  sha: z.string(),
  state: DeploymentStateSchema,
  description: z.string().nullable().optional(),
  previewUrl: z.string().nullable().optional(),
  logUrl: z.string().nullable().optional(),
  creator: z.string().nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DeploymentItem = z.infer<typeof DeploymentItemSchema>;

export const CheckRunItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.string(),
  conclusion: z.string().nullable().optional(),
  htmlUrl: z.string().nullable().optional(),
  startedAt: z.string().nullable().optional(),
  completedAt: z.string().nullable().optional(),
});
export type CheckRunItem = z.infer<typeof CheckRunItemSchema>;

export const DeploymentViewResponseSchema = z.object({
  repoFullName: z.string(),
  ref: z.string().nullable().optional(),
  prNumber: z.number().int().positive().nullable().optional(),
  deployments: z.array(DeploymentItemSchema),
  checks: z.array(CheckRunItemSchema),
});
export type DeploymentViewResponse = z.infer<typeof DeploymentViewResponseSchema>;
