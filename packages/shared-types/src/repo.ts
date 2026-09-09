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
