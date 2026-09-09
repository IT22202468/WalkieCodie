import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().default(3000),
  HOST: z.string().default('0.0.0.0'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z
    .string()
    .default('postgres://postgres:postgres@localhost:5432/walkie_codie'),
  JWT_SECRET: z.string().default('development_secret_key_change_in_production'),
  CREDENTIAL_ENCRYPTION_KEY: z.string().default('12345678901234567890123456789012'), // 32 chars for AES-256
  GITHUB_OAUTH_CLIENT_ID: z.string().optional(),
  GITHUB_OAUTH_CLIENT_SECRET: z.string().optional(),
  REDIS_URL: z.string().optional(),
  FIREBASE_SERVICE_ACCOUNT_KEY: z.string().optional(),
});

export const env = envSchema.parse(process.env);
