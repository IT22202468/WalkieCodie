import { config } from 'dotenv';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootEnvPath = resolve(__dirname, '../../../../.env');
if (existsSync(rootEnvPath)) {
  config({ path: rootEnvPath });
} else {
  config();
}

export const DEFAULT_DEV_JWT_SECRET = 'development_secret_key_change_in_production';
export const DEFAULT_DEV_ENCRYPTION_KEY = '12345678901234567890123456789012';
export const DEFAULT_DEV_DATABASE_URL =
  'postgres://postgres:postgres@localhost:5432/walkie_codie';

const envSchema = z
  .object({
    PORT: z.coerce.number().default(3000),
    HOST: z.string().default('0.0.0.0'),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    DATABASE_URL: z.string().default(DEFAULT_DEV_DATABASE_URL),
    JWT_SECRET: z.string().default(DEFAULT_DEV_JWT_SECRET),
    CREDENTIAL_ENCRYPTION_KEY: z.string().default(DEFAULT_DEV_ENCRYPTION_KEY),
    GITHUB_OAUTH_CLIENT_ID: z.string().optional(),
    GITHUB_OAUTH_CLIENT_SECRET: z.string().optional(),
    GITHUB_OAUTH_CALLBACK_URL: z
      .string()
      .url()
      .default('http://localhost:3000/auth/github/callback'),
    REDIS_URL: z.string().optional(),
    FIREBASE_SERVICE_ACCOUNT_KEY: z.string().optional(),
    TASK_CREATE_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
    TASK_CREATE_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
    ALLOWED_LOCAL_CLI_USERS: z.string().optional(),
    ALLOWED_CORS_ORIGINS: z.string().optional(),
    LOCAL_CLI_SANDBOX_IMAGE: z.string().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.NODE_ENV !== 'production') {
      return;
    }

    if (val.JWT_SECRET === DEFAULT_DEV_JWT_SECRET || val.JWT_SECRET.trim().length < 32) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_SECRET'],
        message:
          'JWT_SECRET must be at least 32 non-default characters when NODE_ENV=production',
      });
    }

    if (
      val.CREDENTIAL_ENCRYPTION_KEY === DEFAULT_DEV_ENCRYPTION_KEY ||
      val.CREDENTIAL_ENCRYPTION_KEY.trim().length < 32
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['CREDENTIAL_ENCRYPTION_KEY'],
        message:
          'CREDENTIAL_ENCRYPTION_KEY must be a non-default high-entropy secret (recommended 64 hex chars) when NODE_ENV=production',
      });
    }

    if (val.DATABASE_URL === DEFAULT_DEV_DATABASE_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_URL'],
        message: 'DATABASE_URL must be explicitly set when NODE_ENV=production',
      });
    }
  });

export function parseCsvSet(raw?: string): Set<string> {
  if (!raw) {
    return new Set();
  }
  return new Set(
    raw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
  );
}

export function parseAllowedLocalCliUsers(raw?: string): Set<string> {
  return new Set(Array.from(parseCsvSet(raw)).map((u) => u.toLowerCase()));
}

export function validateEnv(rawEnv: Record<string, string | undefined>) {
  return envSchema.parse(rawEnv);
}

export const env = validateEnv(process.env);
