/*
  `npm run migrate`        brings the database tables up to date (the server also does this on start).
  `npm run seed`           also adds the sample family and the sample and test accounts, for demo use.
                           Never run it on a database real families use.
*/
import { postgres, Store, USERS } from "../database/index.ts";
import { loadLocalEnv, requireDatabaseUrl } from "../lib/env.ts";

loadLocalEnv();
const url = requireDatabaseUrl();

const sample = process.argv.includes("--sample");
const store = await Store.open(postgres(url), { secret: process.env.APP_SECRET, sample });
const { n } = (await store.one<{ n: number }>("SELECT COUNT(*) AS n FROM users"))!;
console.log(`Database ready, with ${n} accounts.`);
if (sample) for (const u of USERS.filter((u) => u.id.startsWith("test"))) console.log(`  ${u.contact.padEnd(22)} role: ${u.role}`);
await store.close();
