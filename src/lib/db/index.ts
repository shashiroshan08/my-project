import "server-only";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import { getServerEnv } from "@/lib/env";
import * as schema from "@/lib/db/schema";

type RoomieFlowDb = PostgresJsDatabase<typeof schema>;

declare global {
  // Reuse connection pool across both Next.js dev HMR reloads and warm production workers
  var __roomieflowSql: Sql | undefined;
  var __roomieflowDb: RoomieFlowDb | undefined;
}

function isLocalPostgresHost(databaseUrl: string): boolean {
  try {
    const parsed = new URL(databaseUrl);
    return (
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "::1"
    );
  } catch {
    return false;
  }
}

/**
 * Lazily creates and caches the Neon PostgreSQL Drizzle client in both dev and production.
 * Always enforces TLS for remote hosts and uses bounded pooling safe for Neon PgBouncer.
 */
export function getDb(): RoomieFlowDb {
  if (globalThis.__roomieflowDb) return globalThis.__roomieflowDb;

  const { DATABASE_URL } = getServerEnv();
  const isLocalHost = isLocalPostgresHost(DATABASE_URL);

  const sql =
    globalThis.__roomieflowSql ??
    postgres(DATABASE_URL, {
      ssl: isLocalHost ? false : "require",
      // Moderate pool sizing safe for Neon PgBouncer transaction pooler across serverless Lambdas
      // while preventing queueing on parallel Dashboard reads (previously starved at max: 5).
      max: process.env.NODE_ENV === "production" ? 8 : 3,
      idle_timeout: 20,
      connect_timeout: 10,
      prepare: false, // Safe with Neon PgBouncer transaction pooler
    });

  const db = drizzle(sql, { schema });

  globalThis.__roomieflowSql = sql;
  globalThis.__roomieflowDb = db;

  return db;
}

export { schema };
