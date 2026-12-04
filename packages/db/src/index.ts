import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema.js';

export * from './schema.js';
export { and, asc, desc, eq, gte, inArray, lte } from 'drizzle-orm';

export type DbClient = PostgresJsDatabase<typeof schema>;

export function createDbClient(databaseUrl: string): DbClient {
  const queryClient = postgres(databaseUrl);
  return drizzle(queryClient, { schema });
}
