/*
  The connection to PostgreSQL. The tests use PGlite, the same Postgres running inside Node, through the same Driver.
*/
import { readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

export type Value = string | number | boolean | null | Buffer;
type Result = { rows: Record<string, unknown>[]; count: number };
export type Query = (sql: string, values: Value[]) => Promise<Result>;

/** What the store needs from a database connection: pg's pool, or PGlite in the tests. */
export interface Driver {
  query: Query;
  transaction<T>(work: (query: Query) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

// BIGINT (millisecond times, counts) as plain numbers. They stay far below 2^53.
pg.types.setTypeParser(20, Number);

/**
 * pg's pool, for Supabase, Neon or any Postgres. Supabase signs its database certificates with
 * its own root (server/database/supabase-ca.pem, "Supabase Root 2021 CA"), so for a supabase.com address
 * that root is trusted and the certificate is still checked in full.
 */
export function postgres(url: string): Driver {
  const supabase = /@[^/]*\.supabase\.com[:/]/.test(url);
  // pg treats sslmode=require as verify-full already; saying so keeps that and stops its warning.
  const connectionString = supabase
    ? url.replace(/([?&])sslmode=[^&]*&?/, "$1").replace(/[?&]$/, "")
    : url.replace(/([?&]sslmode=)(require|prefer|verify-ca)\b/, "$1verify-full");
  const ssl = supabase ? { ca: readFileSync(join(import.meta.dirname, "supabase-ca.pem"), "utf8"), rejectUnauthorized: true } : undefined;
  const pool = new pg.Pool({
    connectionString,
    ssl,
    max: Number(process.env.DATABASE_POOL_SIZE) || 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
  pool.on("error", (error) => console.error("[db]", error.message));
  const run =
    (client: pg.Pool | pg.PoolClient): Query =>
    async (sql, values) => {
      const result = await client.query(sql, values);
      return { rows: result.rows, count: result.rowCount ?? 0 };
    };
  return {
    query: run(pool),
    async transaction(work) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work(run(client));
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}
