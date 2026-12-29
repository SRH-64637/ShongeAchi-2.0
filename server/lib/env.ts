/*
  Settings from .env.local, for the server and the command-line tools. A deployment sets them in the
  environment instead, and what is already set there wins.
*/
import { join } from "node:path";

/** The project folder. */
export const ROOT = join(import.meta.dirname, "..", "..");

export function loadLocalEnv() {
  try {
    process.loadEnvFile(join(ROOT, ".env.local"));
  } catch {
    /* no .env.local: settings from the environment */
  }
}

/** The database's connection string. A command-line tool stops with a message when there is none. */
export function requireDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (url) return url;
  console.error("Set DATABASE_URL first (see .env.example).");
  process.exit(1);
}
