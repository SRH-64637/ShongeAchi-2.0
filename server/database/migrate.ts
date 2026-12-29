/*
  Brings the tables up to date, using the numbered steps in migrations.ts.
*/
import { MIGRATIONS } from "./migrations.ts";
import type { Driver } from "./postgres.ts";

/** Applies the migrations not yet applied, in order. Several servers starting at once take turns. */
export async function migrate(driver: Driver) {
  await driver.transaction(async (query) => {
    await query("SELECT pg_advisory_xact_lock(7400)", []);
    await query("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())", []);
    const done = new Set((await query("SELECT version FROM schema_migrations", [])).rows.map((r) => Number(r.version)));
    for (const [i, statements] of MIGRATIONS.entries()) {
      if (done.has(i + 1)) continue;
      for (const statement of statements) await query(statement, []);
      await query("INSERT INTO schema_migrations (version) VALUES ($1)", [i + 1]);
    }
  });
}
