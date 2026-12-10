/**
 * One-off utility to re-encrypt stored GitHub OAuth & provider credentials when
 * rotating `CREDENTIAL_ENCRYPTION_KEY` (e.g., upgrading to a 64-hex / 256-bit key).
 *
 * Usage:
 *   OLD_ENCRYPTION_KEY=... NEW_ENCRYPTION_KEY=... npx tsx apps/backend/src/scripts/rotate-encryption-key.ts
 */
import { config } from 'dotenv';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDbClient, eq, userCredentials, users } from '@walkie-codie/db';
import { decryptSecret, encryptSecret } from '../utils/crypto.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootEnvPath = resolve(__dirname, '../../../../.env');
if (existsSync(rootEnvPath)) {
  config({ path: rootEnvPath });
} else {
  config();
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  const oldKey = process.env.OLD_ENCRYPTION_KEY;
  const newKey = process.env.NEW_ENCRYPTION_KEY;

  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }
  if (!oldKey || !newKey) {
    throw new Error('Both OLD_ENCRYPTION_KEY and NEW_ENCRYPTION_KEY must be provided');
  }
  if (newKey.trim().length < 32) {
    throw new Error('NEW_ENCRYPTION_KEY must be at least 32 characters (recommended 64 hex)');
  }
  if (oldKey === newKey) {
    console.log('OLD_ENCRYPTION_KEY equals NEW_ENCRYPTION_KEY; nothing to rotate.');
    return;
  }

  const db = createDbClient(databaseUrl);

  const result = await db.transaction(async (tx) => {
    let rotatedUsers = 0;
    let rotatedCredentials = 0;

    const userRows = await tx
      .select({
        id: users.id,
        encryptedGithubToken: users.encryptedGithubToken,
      })
      .from(users);

    for (const row of userRows) {
      if (!row.encryptedGithubToken) continue;
      const plaintext = decryptSecret(row.encryptedGithubToken, oldKey);
      const reEncrypted = encryptSecret(plaintext, newKey);
      await tx
        .update(users)
        .set({ encryptedGithubToken: reEncrypted })
        .where(eq(users.id, row.id));
      rotatedUsers += 1;
    }

    const credRows = await tx
      .select({
        id: userCredentials.id,
        encryptedSecret: userCredentials.encryptedSecret,
      })
      .from(userCredentials);

    for (const row of credRows) {
      const plaintext = decryptSecret(row.encryptedSecret, oldKey);
      const reEncrypted = encryptSecret(plaintext, newKey);
      await tx
        .update(userCredentials)
        .set({ encryptedSecret: reEncrypted })
        .where(eq(userCredentials.id, row.id));
      rotatedCredentials += 1;
    }

    return { rotatedUsers, rotatedCredentials };
  });

  console.log(
    `Key rotation completed: re-encrypted ${result.rotatedUsers} GitHub tokens and ${result.rotatedCredentials} provider credentials.`
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Key rotation failed:', err);
    process.exit(1);
  });
