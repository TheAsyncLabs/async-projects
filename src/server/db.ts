import { attachDatabasePool } from "@vercel/functions";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { databaseUrl } from "./env";
import * as schema from "./schema";

const globals = globalThis as unknown as { pool?: Pool };

function createPool() {
  const pool = new Pool({ connectionString: databaseUrl(), max: 10, idleTimeoutMillis: 5_000 });
  // An idle connection dropped by the server must not crash the process.
  pool.on("error", (error) => console.error("Database connection lost:", error.message));
  if (process.env.VERCEL) attachDatabasePool(pool);
  return pool;
}

export const pool = (globals.pool ??= createPool());
export const db = drizzle(pool, { schema });

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type DbOrTx = Db | Tx;
