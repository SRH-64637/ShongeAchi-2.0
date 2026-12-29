/*
  Test accounts for a deployed site: an administrator, two family owners and two companions. Made by
  `TEST_PASSWORD=... npm run user -- test`, with a password you choose. Their emails (user@test.com...)
  cannot receive a sign-in code, so in production they sign in with the password alone, but only if the
  server has been told to allow it: ALLOW_TEST_ACCOUNTS=1 for the family and companion accounts, and a
  separate ALLOW_TEST_ADMIN=1 for the administrator, which can open every family's records.
  Keep the administrator switch off once real families use the site.
*/
import type { CompanionProfile } from "../../src/data/companions.ts";
import type { Role } from "../../src/data/rules.ts";
import type { Store } from "../database/index.ts";
import { hashPassword, IN_SUPABASE } from "./passwords.ts";
import type { AuthService } from "./supabaseAuth.ts";

type TestAccount = { id: string; name: string; contact: string; role: Role; title: string; profile?: CompanionProfile };

const companion = (profile: Partial<CompanionProfile>): CompanionProfile => ({
  phone: "+880 1756-283537",
  checks: "Test account. Nothing was checked.",
  level: "novice",
  joined: "2026-12-01",
  area: "Dhanmondi",
  languages: ["Bangla", "English"],
  priorYears: 0,
  skills: ["First aid"],
  availability: "Part time",
  ...profile,
});

export const TEST_ACCOUNTS: TestAccount[] = [
  { id: "testadmin", name: "Test Administrator", contact: "admin@test.com", role: "admin", title: "Test account: administrator" },
  { id: "testuser", name: "Test User", contact: "user@test.com", role: "owner", title: "Test account: family user (owner)" },
  { id: "testuser2", name: "Test User Two", contact: "user2@test.com", role: "owner", title: "Test account: second family user (owner)" },
  { id: "testcompanion", name: "Test Companion", contact: "companion@test.com", role: "carer", title: "Test account: companion (care manager)", profile: companion({}) },
  {
    id: "testcompanion2",
    name: "Test Companion Two",
    contact: "companion2@test.com",
    role: "carer",
    title: "Test account: second companion (care manager)",
    // Senior, so a family whose parents need a specialised companion has one to choose.
    profile: companion({ level: "senior", area: "Gulshan", priorYears: 6, skills: ["First aid", "Dementia care"], availability: "Full time" }),
  },
];

/** Sample accounts of the local demo, which also skip the code outside production. */
const SAMPLE_STAFF = ["admin", "imran"];

/*
  Addresses that can never receive mail: the reserved names (RFC 2606, RFC 6761) and test.com.
  Seeded and test accounts use them. The server is told whether to show their codes instead.
*/
const NO_INBOX = /@(?:[^@]+\.)?(?:[^@.]+\.(?:test|example|invalid|localhost)|example\.(?:com|net|org)|test\.com)$/i;

export const cannotReceiveMail = (contact: string) => NO_INBOX.test(contact.trim());

/** Whether this account signs in with the password alone, with no emailed code. */
export function skipsCode(id: string, env: NodeJS.ProcessEnv = process.env) {
  // Accounts made by server/cli/seedLocalUsers.ts (ids "seed-*") have @shongeachi.test emails that can't receive
  // a code, so they sign in with the password alone, here and in production. The app never makes such an id
  // itself (its accounts are "u-*", "c-*" or a UUID), so every new account still gets the emailed code.
  if (id.startsWith("seed-")) return true;
  const test = TEST_ACCOUNTS.find((a) => a.id === id);
  if (env.NODE_ENV !== "production") return !!test || SAMPLE_STAFF.includes(id);
  if (!test) return false;
  return test.role === "admin" ? env.ALLOW_TEST_ADMIN === "1" : env.ALLOW_TEST_ACCOUNTS === "1";
}

/**
 * Adds the test accounts, or resets their password and enables them again. With Supabase Auth the
 * password is kept there; without it the app keeps its own hash.
 */
export async function addTestAccounts(store: Store, { password, auth, stamp }: { password: string; auth: AuthService | null; stamp: string }) {
  for (const u of TEST_ACCOUNTS) {
    const authId = auth ? await auth.userFor(u.contact) : null;
    if (auth && authId) await auth.setPassword(authId, password);
    const hash = auth ? IN_SUPABASE : await hashPassword(password);
    await store.transaction(async () => {
      await store.run(
        `INSERT INTO users (id, name, contact, role, title, profile, username, password_hash, auth_id) VALUES (?,?,?,?,?,?,?,?,?)
         ON CONFLICT (id) DO UPDATE SET password_hash = excluded.password_hash, auth_id = COALESCE(excluded.auth_id, users.auth_id), disabled = false`,
        u.id,
        u.name,
        u.contact,
        u.role,
        u.title,
        JSON.stringify(u.profile ?? {}),
        u.id,
        hash,
        authId,
      );
      await store.audit(stamp, "Administrator (command line)", `Added or reset the test account ${u.contact}`);
    });
  }
  return TEST_ACCOUNTS;
}
