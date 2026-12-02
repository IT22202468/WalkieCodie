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
  githubRepoId: z.string().min(1),
  fullName: z.string().min(1),
  defaultBranch: z.string().min(1),
});
export type ConnectRepoInput = z.infer<typeof ConnectRepoInputSchema>;
