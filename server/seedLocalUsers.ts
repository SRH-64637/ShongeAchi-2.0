/*
  Local testing only: adds several accounts for every role, each with its own random password, and
  writes them to LOCAL_USERS.md (kept out of git) so you can sign in as any of them.

  node server/seedLocalUsers.ts

  Running it again resets every seeded account's password and rewrites LOCAL_USERS.md. Family accounts
  join the sample families (rahman, chowdhury) and care managers become backups for both, so run it
  again after "Reset demo", which removes family links. These accounts sign in with the password alone,
  also in production (skipsCode in testAccounts.ts): their @shongeachi.test emails cannot get a code.
  Anyone with LOCAL_USERS.md can sign in as them, administrators included: disable them
  (npm run user -- disable <email>) before real families use the site.
*/
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CompanionProfile } from "../src/data/companions.ts";
import type { Role } from "../src/data/rules.ts";
import { supabaseFrom } from "./config.ts";
import { postgres, Store } from "./db.ts";
import { hashPassword, IN_SUPABASE } from "./passwords.ts";
import { supabaseAuth } from "./supabaseAuth.ts";

const root = join(import.meta.dirname, "..");
try {
  process.loadEnvFile(join(root, ".env.local"));
} catch {
  /* settings from the environment */
}
if (!process.env.DATABASE_URL) {
  console.error("Set DATABASE_URL first (see .env.example).");
  process.exit(1);
}

type Seed = { role: Role; name: string; title: string; families?: string[]; profile?: CompanionProfile };

const carer = (p: Partial<CompanionProfile>): CompanionProfile => ({
  phone: "+880 1700-000000",
  checks: "Seeded local test account. Nothing was checked.",
  level: "novice",
  joined: "2026-11-01",
  area: "Dhanmondi",
  languages: ["Bangla", "English"],
  priorYears: 0,
  skills: ["First aid"],
  availability: "Full time",
  ...p,
});

const SEEDS: Seed[] = [
  { role: "owner", name: "Arif Hossain", title: "Seeded owner (Rahman family)", families: ["rahman"] },
  { role: "owner", name: "Sadia Islam", title: "Seeded owner (Rahman family)", families: ["rahman"] },
  { role: "owner", name: "Kamrul Hasan", title: "Seeded owner (Chowdhury family)", families: ["chowdhury"] },
  { role: "owner", name: "Nusrat Jahan", title: "Seeded owner (Chowdhury family)", families: ["chowdhury"] },

  { role: "member", name: "Rafiq Ahmed", title: "Seeded member (Rahman family)", families: ["rahman"] },
  { role: "member", name: "Tania Sultana", title: "Seeded member (Rahman family)", families: ["rahman"] },
  { role: "member", name: "Mahmud Karim", title: "Seeded member (Chowdhury family)", families: ["chowdhury"] },
  { role: "member", name: "Farzana Akter", title: "Seeded member (Chowdhury family)", families: ["chowdhury"] },

  { role: "viewer", name: "Jamal Uddin", title: "Seeded viewer (Rahman family)", families: ["rahman"] },
  { role: "viewer", name: "Rokeya Begum", title: "Seeded viewer (Rahman family)", families: ["rahman"] },
  { role: "viewer", name: "Selim Reza", title: "Seeded viewer (Chowdhury family)", families: ["chowdhury"] },
  { role: "viewer", name: "Shamima Nasrin", title: "Seeded viewer (Chowdhury family)", families: ["chowdhury"] },

  { role: "carer", name: "Rehana Khatun", title: "Seeded care manager", families: ["rahman", "chowdhury"], profile: carer({ level: "senior", area: "Gulshan", priorYears: 7, skills: ["First aid", "Dementia care"] }) },
  { role: "carer", name: "Monira Akter", title: "Seeded care manager", families: ["rahman", "chowdhury"], profile: carer({ level: "experienced", area: "Mohammadpur", priorYears: 2, skills: ["First aid", "Stroke or bedridden care"] }) },
  { role: "carer", name: "Sultana Razia", title: "Seeded care manager", families: ["rahman", "chowdhury"], profile: carer({ area: "Uttara" }) },
  { role: "carer", name: "Hasina Parvin", title: "Seeded care manager", families: ["rahman", "chowdhury"], profile: carer({ area: "Mirpur", availability: "Part time" }) },

  { role: "desk", name: "Rakib Hasan", title: "Seeded desk operator" },
  { role: "desk", name: "Mithila Das", title: "Seeded desk operator" },
  { role: "desk", name: "Tanvir Alam", title: "Seeded desk operator" },

  { role: "lead", name: "Dr. Salma Khan", title: "Seeded care lead (nurse)" },
  { role: "lead", name: "Ayesha Siddiqa", title: "Seeded care lead (nurse)" },
  { role: "lead", name: "Nazmul Huda", title: "Seeded care lead (nurse)" },

  { role: "admin", name: "Seed Admin One", title: "Seeded administrator" },
  { role: "admin", name: "Seed Admin Two", title: "Seeded administrator" },
  { role: "admin", name: "Seed Admin Three", title: "Seeded administrator" },
];

const count: Partial<Record<Role, number>> = {};
const accounts = SEEDS.map((s) => {
  const n = (count[s.role] = (count[s.role] ?? 0) + 1);
  const username = `${s.role}${n}`;
  return { ...s, id: `seed-${username}`, username, contact: `${username}@shongeachi.test`, password: randomBytes(9).toString("base64url") };
});

const settings = supabaseFrom(process.env);
const auth = settings ? supabaseAuth(settings) : null;
const store = await Store.open(postgres(process.env.DATABASE_URL), { secret: process.env.APP_SECRET, sample: false });
const stamp = new Date(Date.now() + 6 * 3_600_000).toISOString().slice(0, 16);
const families = new Set((await store.all<{ id: string }>("SELECT id FROM families")).map((f) => f.id));
const skipped: string[] = [];

try {
  for (const a of accounts) {
    // With Supabase Auth the password lives there (as the app expects); without it, the app keeps the hash.
    const authId = auth ? await auth.userFor(a.contact) : null;
    if (auth && authId) await auth.setPassword(authId, a.password);
    const hash = auth ? IN_SUPABASE : await hashPassword(a.password);
    await store.transaction(async () => {
      await store.run(
        `INSERT INTO users (id, name, contact, role, title, profile, username, password_hash, auth_id) VALUES (?,?,?,?,?,?,?,?,?)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, role = excluded.role, title = excluded.title, profile = excluded.profile,
           username = excluded.username, password_hash = excluded.password_hash, auth_id = COALESCE(users.auth_id, excluded.auth_id), disabled = false`,
        a.id,
        a.name,
        a.contact,
        a.role,
        a.title,
        JSON.stringify(a.profile ?? {}),
        a.username,
        hash,
        authId,
      );
      for (const f of a.families ?? []) {
        if (!families.has(f)) {
          skipped.push(`${a.username} → ${f}`);
          continue;
        }
        if (a.role === "carer") await store.assignCarer(f, a.id, false, stamp.slice(0, 10));
        else await store.run("INSERT INTO family_members (family_id, user_id) VALUES (?,?) ON CONFLICT DO NOTHING", f, a.id);
      }
      await store.audit(stamp, "Administrator (command line)", `Added or reset the seeded local account ${a.contact}`);
    });
    console.log(`${a.contact.padEnd(30)} ${a.role.padEnd(7)} ${a.name}`);
  }
} finally {
  await store.close();
}

const ROLE_NAMES: Record<Role, string> = {
  owner: "Family owner",
  member: "Family member",
  viewer: "Family viewer",
  carer: "Care manager (companion)",
  desk: "Desk operator",
  lead: "Care lead (nurse)",
  admin: "Administrator",
};
const OPENS: Record<Role, string> = {
  owner: "#/family",
  member: "#/family",
  viewer: "#/family",
  carer: "#/care",
  desk: "#/desk",
  lead: "#/office",
  admin: "#/office",
};

let md = `# Local test accounts\n\nMade by \`node server/seedLocalUsers.ts\` on ${stamp.replace("T", " ")} (Dhaka time). **Local testing only. This file is kept out of git; never share it.**\n\n`;
md += `Sign in at http://localhost:4173/#/signin with the **username** (or email) and **password**. Use password sign-in: these emails can't receive codes, so these accounts skip the emailed code (locally and on the hosted site).\n\n`;
md += `Running the script again gives every account a new password and rewrites this file. "Reset demo" removes family links: run the script again afterwards.\n\n`;
for (const role of Object.keys(ROLE_NAMES) as Role[]) {
  const list = accounts.filter((a) => a.role === role);
  md += `## ${ROLE_NAMES[role]} (\`${role}\`, opens ${OPENS[role]})\n\n| Username | Password | Email | Name | Families |\n|---|---|---|---|---|\n`;
  for (const a of list) md += `| \`${a.username}\` | \`${a.password}\` | ${a.contact} | ${a.name} | ${a.families?.join(", ") || "all (chosen at the top)"} |\n`;
  md += "\n";
}
md += `## Parents' screen\n\nNo account: open http://localhost:4173/#/parents and type the family code. **482 913** (Rahman), **715 264** (Chowdhury).\n`;
writeFileSync(join(root, "LOCAL_USERS.md"), md);

console.log(`\nSeeded ${accounts.length} accounts. Usernames and passwords are in LOCAL_USERS.md.`);
if (skipped.length) console.warn(`Families not found, links skipped: ${skipped.join("; ")}`);
