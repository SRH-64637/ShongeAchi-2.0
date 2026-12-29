/*
  Everything the app reads and writes goes through a Store: queries, transactions, and the records every feature shares
  (families, settings, cards, care items, the ledger and the audit log).
  Money is stored as integer paisa. History and the audit log can only be added to (SRS 7.3).
*/
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { ELDERS_PER_FAMILY, type CompanionProfile } from "../../src/data/companions.ts";
import type { Role } from "../../src/data/rules.ts";
import type { CareItem, CarerAdmin, Cycle, ElderId, FamilyAdmin, FamilyChoice, FamilyProfile, LedgerLine } from "../../src/data/types.ts";
import { migrate } from "./migrate.ts";
import type { Driver, Query, Value } from "./postgres.ts";
import { seedData, seedUsers } from "./seedSample.ts";
import { ALL_FAMILIES_ROLES, cardVersionsFor, DEFAULT_SETTINGS, limitsFor } from "./settings.ts";

/** The tables `reset()` empties. Families are deleted after, which empties the rest. */
const DATA_TABLES = [
  "history",
  "care_items",
  "ledger",
  "medicines",
  "drafts",
  "documents",
  "questions",
  "pauses",
  "complaints",
  "invites",
  "visit_records",
  "media",
  "locations",
  "staff_requests",
  "received",
  "card_views",
  "desk_steps",
  "desk_closed",
  "leads",
  "id_photos",
  "applications",
  "bookings",
  "audit",
  "settings",
];

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export const paisa = (taka: number) => Math.round(taka * 100);
export const sha = (value: string) => createHash("sha256").update(value).digest("hex");
/** SQLite-style `?` placeholders become Postgres `$1, $2...`. No SQL here has a literal question mark. */
const numbered = (sql: string) => {
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
};

export class Store {
  private driver: Driver;
  private secret: Buffer;
  /** The open transaction, if this call is inside one. */
  private tx = new AsyncLocalStorage<Query>();

  private constructor(driver: Driver, secret: Buffer) {
    this.driver = driver;
    this.secret = secret;
  }

  /**
   * Connects and brings the tables up to date. `sample` adds the sample families, staff and test
   * accounts to a database that has no families yet (demo mode and `npm run seed`).
   */
  static async open(driver: Driver, { secret, sample }: { secret?: string; sample: boolean }) {
    await migrate(driver);
    const store = new Store(driver, Buffer.alloc(0));
    store.secret = secret ? Buffer.from(secret, "utf8") : await store.storedSecret();
    if (sample)
      await store.transaction(async () => {
        await seedUsers(store);
        if (!(await store.one("SELECT 1 FROM families LIMIT 1"))) await seedData(store);
      });
    return store;
  }

  /*
    Without APP_SECRET (local use), one is made once and kept in the database. A deployment sets
    APP_SECRET, so a copy of the database alone cannot make emergency card codes.
  */
  private async storedSecret() {
    await this.run("INSERT INTO server_secret (id, value) VALUES (1, ?) ON CONFLICT (id) DO NOTHING", randomBytes(32).toString("base64"));
    return Buffer.from((await this.one<{ value: string }>("SELECT value FROM server_secret WHERE id = 1"))!.value, "base64");
  }

  private get query(): Query {
    return this.tx.getStore() ?? this.driver.query;
  }

  async run(sql: string, ...values: Value[]) {
    return { changes: (await this.query(numbered(sql), values)).count };
  }
  async one<T = Record<string, unknown>>(sql: string, ...values: Value[]) {
    return (await this.query(numbered(sql), values)).rows[0] as T | undefined;
  }
  async all<T = Record<string, unknown>>(sql: string, ...values: Value[]) {
    return (await this.query(numbered(sql), values)).rows as T[];
  }

  /**
   * Runs `work` in one transaction. Changes are made one at a time (an advisory lock), like the
   * single writer SQLite had, so every rule check sees the latest data. Nested calls join the outer one.
   */
  async transaction<T>(work: () => Promise<T>): Promise<T> {
    if (this.tx.getStore()) return work();
    return this.driver.transaction(async (query) => {
      await query("SELECT pg_advisory_xact_lock(7401)", []);
      return this.tx.run(query, work);
    });
  }

  close() {
    return this.driver.close();
  }

  /* ---------- Families and who may open them ---------- */

  /** The families this person may open, in a fixed order. A companion's main families come first. */
  async familiesFor(user: { id: string; role: Role }): Promise<FamilyChoice[]> {
    type Row = { id: string; name: string; profile: string; main: boolean | null };
    const rows = ALL_FAMILIES_ROLES.includes(user.role)
      ? await this.all<Row>("SELECT id, name, profile, NULL AS main FROM families ORDER BY n")
      : user.role === "carer"
        ? await this.all<Row>(
            "SELECT f.id, f.name, f.profile, a.main FROM carer_assignments a JOIN families f ON f.id = a.family_id WHERE a.user_id = ? ORDER BY a.main DESC, f.n",
            user.id,
          )
        : await this.all<Row>(
            "SELECT f.id, f.name, f.profile, NULL AS main FROM family_members m JOIN families f ON f.id = m.family_id WHERE m.user_id = ? ORDER BY f.n",
            user.id,
          );
    return rows.map((r) => {
      const profile = JSON.parse(r.profile) as FamilyProfile;
      const next = profile.visits.filter((v) => v.status === "scheduled").sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`))[0];
      return {
        id: r.id,
        name: r.name,
        area: areaOf(profile.family.home),
        ...(r.main === null ? {} : { companion: r.main ? ("main" as const) : ("backup" as const) }),
        ...(next ? { nextVisit: `${next.date}T${next.time}` } : {}),
      };
    });
  }

  /** Whether this person may open this family. */
  async canOpen(user: { id: string; role: Role }, family: string) {
    return (await this.familiesFor(user)).some((f) => f.id === family);
  }

  /** A family's profile, with its companions as they are linked now. */
  async profile(family: string): Promise<FamilyProfile> {
    const row = await this.one<{ profile: string }>("SELECT profile FROM families WHERE id = ?", family);
    if (!row) throw new Error("No such family");
    const profile = JSON.parse(row.profile) as FamilyProfile;
    const companions = await this.all<{ name: string; main: boolean; since: string; profile: string }>(
      "SELECT u.name, a.main, a.since, u.profile FROM carer_assignments a JOIN users u ON u.id = a.user_id WHERE a.family_id = ? AND NOT u.disabled ORDER BY a.main DESC, a.since, u.name",
      family,
    );
    const contact = (c: (typeof companions)[number], role: string, since: string) => {
      const extra = JSON.parse(c.profile) as Partial<CompanionProfile>;
      return {
        name: c.name,
        role,
        since,
        checks: extra.checks ?? "",
        phone: extra.phone || profile.people.desk.phone,
        level: extra.level ?? "novice",
        joined: extra.joined ?? c.since,
        skills: extra.skills ?? [],
      };
    };
    const main = companions.find((c) => c.main);
    const backup = companions.find((c) => !c.main);
    const month = (date: string) => MONTHS[Number(date.slice(5, 7)) - 1] ?? "";
    profile.people.manager = main
      ? contact(main, "Care manager", `With your family since ${month(main.since)}`)
      : { name: "Not assigned yet", role: "Care manager", since: "We are choosing your care manager", checks: "", phone: profile.people.desk.phone };
    if (backup) profile.people.backup = contact(backup, "Backup care manager", main ? `Covers when ${main.name.split(" ")[0]} is away` : "Covers your family");
    return profile;
  }

  /** Every family with its people, for the office. */
  async familiesForOffice(): Promise<FamilyAdmin[]> {
    const families = await this.all<{ id: string; name: string; profile: string }>("SELECT id, name, profile FROM families ORDER BY n");
    const members = await this.all<{ family_id: string; id: string; name: string; contact: string; role: string }>(
      "SELECT m.family_id, u.id, u.name, u.contact, u.role FROM family_members m JOIN users u ON u.id = m.user_id ORDER BY u.name",
    );
    const companions = await this.all<{ family_id: string; id: string; name: string; main: boolean; since: string }>(
      "SELECT a.family_id, u.id, u.name, a.main, a.since FROM carer_assignments a JOIN users u ON u.id = a.user_id ORDER BY a.main DESC, u.name",
    );
    const settings = await this.all<{ family_id: string; key: string; value: string }>(
      "SELECT family_id, key, value FROM settings WHERE key IN ('plan', 'cycle', 'medicinesChanged', 'nextPlan', 'pausedFrom', 'cancelled')",
    );
    const setting = <T>(family: string, key: string, fallback: T) => {
      const row = settings.find((s) => s.family_id === family && s.key === key);
      return row ? (JSON.parse(row.value) as T) : fallback;
    };
    const visits = await this.all<{ family_id: string; n: number; last: string }>(
      "SELECT family_id, count(*)::int AS n, max(saved_at) AS last FROM visit_records GROUP BY family_id",
    );
    // What each family used of its plan, month by month: visits recorded, and flexible hours of finished care items.
    const usage: Record<string, Record<string, { visits: number; hours: number }>> = {};
    const month = (family: string, key: string) => ((usage[family] ??= {})[key] ??= { visits: 0, hours: 0 });
    const visitMonths = await this.all<{ family_id: string; month: string; n: number }>(
      "SELECT family_id, substr(saved_at, 1, 7) AS month, count(*)::int AS n FROM visit_records GROUP BY family_id, substr(saved_at, 1, 7)",
    );
    for (const v of visitMonths) month(v.family_id, v.month).visits = Number(v.n);
    const done = await this.all<{ family_id: string; due: string; data: string }>(
      "SELECT family_id, due, data FROM care_items WHERE state IN ('done', 'verified')",
    );
    for (const i of done) month(i.family_id, i.due.slice(0, 7)).hours += Number((JSON.parse(i.data) as { hours?: number }).hours ?? 0);
    return families.map((f) => ({
      id: f.id,
      name: f.name,
      city: (JSON.parse(f.profile) as FamilyProfile).family.city,
      plan: setting(f.id, "plan", DEFAULT_SETTINGS.plan),
      nextPlan: setting<string | null>(f.id, "nextPlan", null),
      pausedFrom: setting<string | null>(f.id, "pausedFrom", null),
      cancelled: setting(f.id, "cancelled", false),
      usage: usage[f.id] ?? {},
      cycle: setting<Cycle>(f.id, "cycle", "monthly"),
      medicinesChanged: setting(f.id, "medicinesChanged", ""),
      profile: JSON.parse(f.profile) as FamilyProfile,
      visits: visits.find((v) => v.family_id === f.id)?.n ?? 0,
      lastVisit: visits.find((v) => v.family_id === f.id)?.last ?? "",
      members: members.filter((m) => m.family_id === f.id).map((m) => ({ id: m.id, name: m.name, contact: m.contact, role: m.role })),
      companions: companions.filter((c) => c.family_id === f.id).map((c) => ({ id: c.id, name: c.name, main: c.main, since: c.since })),
    }));
  }

  /** Every active companion with their record and families, for the office; or one, for themself. */
  async carersForOffice(only?: string): Promise<CarerAdmin[]> {
    const carers = await this.all<{ id: string; name: string; contact: string; username: string | null; profile: string; created_at: Date }>(
      `SELECT id, name, contact, username, profile, created_at FROM users WHERE role = 'carer' AND NOT disabled ${only ? "AND id = ?" : ""} ORDER BY name`,
      ...(only ? [only] : []),
    );
    const links = await this.all<{ user_id: string; id: string; name: string; main: boolean }>(
      "SELECT a.user_id, f.id, f.name, a.main FROM carer_assignments a JOIN families f ON f.id = a.family_id ORDER BY a.main DESC, f.n",
    );
    // How many people each family has: a family may have one person or several.
    const counts = await this.all<{ id: string; n: number }>(
      "SELECT f.id, (SELECT COUNT(*) FROM jsonb_object_keys((f.profile::jsonb) -> 'elders'))::int AS n FROM families f",
    );
    const people = new Map(counts.map((c) => [c.id, Number(c.n)]));
    return carers.map((c) => {
      const families = links.filter((l) => l.user_id === c.id).map((l) => ({ id: l.id, name: l.name, main: l.main }));
      return {
        id: c.id,
        name: c.name,
        contact: c.contact,
        username: c.username ?? "",
        profile: companionProfile(c.profile, new Date(c.created_at).toISOString().slice(0, 10)),
        families,
        elders: families.filter((f) => f.main).reduce((sum, f) => sum + (people.get(f.id) ?? ELDERS_PER_FAMILY), 0),
      };
    });
  }

  /** Adds a family with its starting settings and emergency cards. Medicines are kept in their own table. */
  async createFamily(id: string, profile: FamilyProfile, settings: Partial<typeof DEFAULT_SETTINGS> = {}) {
    const ids = Object.keys(profile.elders);
    const elders = Object.fromEntries(ids.map((e) => [e, { ...profile.elders[e], medicines: [] }]));
    await this.run("INSERT INTO families (id, name, profile) VALUES (?,?,?)", id, profile.family.name, JSON.stringify({ ...profile, elders }));
    // A spending limit and an emergency card for each of the family's people.
    const start = { ...DEFAULT_SETTINGS, limits: limitsFor(ids, undefined), cardVersion: cardVersionsFor(ids, undefined), ...settings };
    for (const [key, value] of Object.entries(start)) await this.set(id, key, value);
    for (const elder of ids) await this.registerCard(id, elder, 1);
  }

  /** Links a companion to a family. A new main companion replaces the old one, who stays on as backup. */
  async assignCarer(family: string, userId: string, main: boolean, since: string) {
    if (main) await this.run("UPDATE carer_assignments SET main = false WHERE family_id = ? AND main AND user_id <> ?", family, userId);
    await this.run(
      "INSERT INTO carer_assignments (family_id, user_id, main, since) VALUES (?,?,?,?) ON CONFLICT (family_id, user_id) DO UPDATE SET main = excluded.main",
      family,
      userId,
      main,
      since,
    );
  }

  /* ---------- Settings, cards and records of one family ---------- */

  async setting<T>(family: string, key: string): Promise<T> {
    const row = await this.one<{ value: string }>("SELECT value FROM settings WHERE family_id = ? AND key = ?", family, key);
    return (row ? JSON.parse(row.value) : DEFAULT_SETTINGS[key as keyof typeof DEFAULT_SETTINGS]) as T;
  }
  async settings(family: string) {
    const rows = await this.all<{ key: string; value: string }>("SELECT key, value FROM settings WHERE family_id = ?", family);
    return { ...DEFAULT_SETTINGS, ...Object.fromEntries(rows.map((r) => [r.key, JSON.parse(r.value)])) } as typeof DEFAULT_SETTINGS & Record<string, unknown>;
  }
  async set(family: string, key: string, value: unknown) {
    await this.run(
      "INSERT INTO settings (family_id, key, value) VALUES (?, ?, ?) ON CONFLICT (family_id, key) DO UPDATE SET value = excluded.value",
      family,
      key,
      JSON.stringify(value),
    );
  }

  /*
    NFR-14: the code on a card is 128 bits that cannot be guessed. It is derived from a secret
    that stays on the server. Only its hash is stored, to find the family when the card is opened.
  */
  cardToken(family: string, elder: ElderId, version: number) {
    return createHmac("sha256", this.secret).update(`card:${family}:${elder}:${version}`).digest("base64url").slice(0, 22);
  }
  async registerCard(family: string, elder: ElderId, version: number) {
    await this.run(
      "INSERT INTO cards (token_hash, family_id, elder, version) VALUES (?,?,?,?) ON CONFLICT (token_hash) DO NOTHING",
      sha(this.cardToken(family, elder, version)),
      family,
      elder,
      version,
    );
  }
  /** The family and parent a card code belongs to, if it is the current card. */
  async findCard(token: string) {
    const card = await this.one<{ family_id: string; elder: ElderId; version: number }>(
      "SELECT family_id, elder, version FROM cards WHERE token_hash = ?",
      sha(token),
    );
    if (!card) return null;
    const current = cardVersionsFor([card.elder], await this.setting<Record<ElderId, number>>(card.family_id, "cardVersion"))[card.elder];
    return current === card.version ? { family: card.family_id, elder: card.elder } : null;
  }

  async saveItem(family: string, item: CareItem, position?: number) {
    const { id, elder, kind, state, due, vendorCost, fee, history: _history, ...rest } = item;
    const at =
      position ??
      (await this.one<{ p: number }>("SELECT position AS p FROM care_items WHERE family_id = ? AND id = ?", family, id))?.p ??
      (await this.first(family, "care_items"));
    await this.run(
      `INSERT INTO care_items (family_id, id, elder, kind, state, due, vendor_paisa, fee_paisa, data, position) VALUES (?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT (family_id, id) DO UPDATE SET state = excluded.state, due = excluded.due, vendor_paisa = excluded.vendor_paisa, fee_paisa = excluded.fee_paisa, data = excluded.data`,
      family,
      id,
      elder,
      kind,
      state,
      due,
      paisa(vendorCost),
      paisa(fee),
      JSON.stringify(rest),
      at,
    );
  }

  /** A position before everything already in the table, so new rows are listed first. */
  async first(family: string, table: "care_items" | "ledger" | "complaints") {
    return (await this.one<{ p: number }>(`SELECT COALESCE(MIN(position), 0) - 1 AS p FROM ${table} WHERE family_id = ?`, family))!.p;
  }

  async addHistory(family: string, itemId: string, at: string, who: string, what: string) {
    await this.run("INSERT INTO history (family_id, item_id, at, who, what) VALUES (?,?,?,?,?)", family, itemId, at, who, what);
  }

  async addLedger(family: string, line: LedgerLine, position?: number) {
    await this.run(
      "INSERT INTO ledger (family_id, id, date, what, elder, vendor_paisa, fee_paisa, approved_by, receipt, no_receipt, position) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
      family,
      line.id,
      line.date,
      line.what,
      line.elder,
      paisa(line.vendorCost),
      paisa(line.fee),
      line.approvedBy,
      line.receipt ? JSON.stringify(line.receipt) : null,
      line.noReceipt ?? null,
      position ?? (await this.first(family, "ledger")),
    );
  }

  async audit(at: string, who: string, what: string, family: string | null = null) {
    await this.run("INSERT INTO audit (at, who, what, family_id) VALUES (?,?,?,?)", at, who, what, family);
  }

  /** Demo mode only: puts the sample families back. Accounts and sessions stay, so nobody is signed out. */
  async reset() {
    await this.transaction(async () => {
      // The append-only rule on the audit log lets this one transaction through.
      await this.run("SELECT set_config('app.allow_reset', 'on', true)");
      await this.run(`TRUNCATE ${DATA_TABLES.join(", ")} RESTART IDENTITY`);
      // Deleted, not truncated: sessions keep going, with no family chosen.
      await this.run("DELETE FROM families");
      await seedUsers(this);
      await seedData(this);
    });
  }

  /** Removes sign-in codes and sessions nobody can use any more. */
  async sweep(idleMs: number) {
    await this.run("DELETE FROM login_codes WHERE expires_at < ?", Date.now());
    await this.run("DELETE FROM login_links WHERE expires_at < ?", Date.now());
    await this.run("DELETE FROM sessions WHERE seen_at < ?", Date.now() - idleMs);
    // A parent's phone stays signed in for 180 days of not being used (parents.ts).
    await this.run("DELETE FROM parent_sessions WHERE seen_at < ?", Date.now() - 180 * 24 * 60 * 60_000);
  }

  /** Adds any missing sample or test account (see seedSample.ts). */
  seedUsers() {
    return seedUsers(this);
  }
}

/** A companion's stored record, with what older accounts lack filled in. */
export function companionProfile(json: string, created: string): CompanionProfile {
  const p = JSON.parse(json || "{}") as Partial<CompanionProfile>;
  return { phone: "", checks: "", ...p, level: p.level ?? "novice", joined: p.joined ?? created };
}

/** "Flat 5A, Road 27, Dhanmondi, Dhaka (sample address)" → "Dhanmondi". */
const areaOf = (home: string) =>
  home
    .replace(/\s*\(.*\)$/, "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .at(-2) ?? "";
