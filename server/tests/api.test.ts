/*
  NFR-27: permissions, the care item states, money rules and medicine confirmation. `npm test`
  Runs against PGlite (Postgres inside Node), so it never touches the real database.
  TEST_DATABASE_URL=... npm test runs it against a real Postgres instead. It empties that
  database and fills it with sample data: never point it at one real families use.
*/
import type { AuditRow } from "../../src/data/audit.ts";
import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import type { ParentScreen, ServerState } from "../../src/data/types.ts";
import { createApi } from "../api/index.ts";
import type { AuthService } from "../auth/supabaseAuth.ts";
import { postgres, SAMPLE_PASSWORD, Store, type Driver } from "../database/index.ts";
import { MIGRATIONS } from "../database/migrations.ts";
import { markOverdue } from "../services/overdue.ts";
import { addTestAccounts, TEST_ACCOUNTS } from "../auth/testAccounts.ts";
import { checkPassword } from "../auth/passwords.ts";
import { checkSource } from "../lib/http.ts";
import type { IncomingMessage } from "node:http";

/** PGlite in the shape the store expects. */
function pglite(): Driver {
  const db = new PGlite({ parsers: { 20: Number } });
  const run = (q: Pick<PGlite, "query">) => async (sql: string, values: unknown[]) => {
    const result = await q.query<Record<string, unknown>>(sql, values);
    return { rows: result.rows, count: result.affectedRows ?? 0 };
  };
  return { query: run(db), transaction: (work) => db.transaction((tx) => work(run(tx))), close: () => db.close() };
}

let store: Store;
let server: Server;
let base = "";
const cookies: Record<string, string> = {};

before(async () => {
  const url = process.env.TEST_DATABASE_URL;
  store = await Store.open(url ? postgres(url) : pglite(), { sample: true });
  await store.reset();
  const api = createApi({ store, reader: { key: "", model: "" }, demo: true, trustProxy: true });
  server = createServer((req, res) => api(req, res, () => res.writeHead(404).end()));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  for (const user of ["nadia", "tanvir", "shirin", "farhan", "rumana", "shahana", "imran", "nasrin", "admin"]) {
    const res = await fetch(`${base}/auth/demo`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ user }) });
    cookies[user] = res.headers.get("set-cookie")!.split(";")[0];
  }
});
after(async () => {
  server.close();
  await store.close();
});
beforeEach(() => store.reset());

async function call(path: string, as?: string, body?: object, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${path}`, {
    method: body ? "POST" : "GET",
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(as ? { Cookie: cookies[as] } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return {
    status: res.status,
    body: (await res.json()) as {
      state: ServerState;
      error?: string;
      demoCode?: string;
      demoLink?: string;
      second?: boolean;
      valid?: boolean;
      user?: { name: string } | null;
    },
  };
}
const act = (as: string | undefined, name: string, input: object = {}) => call(`/actions/${name}`, as, input);
const state = async (as: string) => (await call("/state", as)).body.state;
const item = async (id: string) => (await state("nadia")).items.find((i) => i.id === id)!;

test("each role sees only its own sections", async () => {
  assert.equal((await call("/state")).body.state.items.length, 0);
  assert.ok((await state("nadia")).medicines.amma.length > 0);
  assert.equal((await state("shirin")).medicines.amma.length, 0);
  assert.equal((await state("shirin")).ledger.length, 0);
  assert.equal((await state("admin")).items.length, 0);
  assert.ok((await state("admin")).audit.length > 0);
  assert.equal((await state("nadia")).audit.length, 0);
});

test("changes need a signed-in person with the right role", async () => {
  assert.equal((await act(undefined, "item.approve", { id: "meds-dec" })).status, 401);
  assert.equal((await act("shirin", "item.approve", { id: "meds-dec" })).status, 403);
  assert.equal((await act("rumana", "item.approve", { id: "meds-dec" })).status, 403);
  assert.equal((await act("tanvir", "limits.set", { amma: 1, abba: 1 })).status, 403);
  assert.equal((await item("meds-dec")).state, "proposed");
});

test("requests from another site are refused", async () => {
  const res = await call("/actions/item.approve", "nadia", { id: "meds-dec" }, { Origin: "http://evil.example" });
  assert.equal(res.status, 403);
});

test("care items move only through the allowed states, with proof and a ledger line", async () => {
  assert.equal((await act("rumana", "item.pay", { id: "meds-dec" })).status, 409);
  assert.equal((await act("nadia", "item.approve", { id: "meds-dec" })).status, 200);
  assert.equal((await act("rumana", "item.book", { id: "meds-dec" })).status, 409);
  assert.equal((await act("rumana", "item.pay", { id: "meds-dec" })).status, 200);
  assert.ok((await state("nadia")).ledger.some((l) => l.id === "l-meds-dec" && l.vendorCost === 2590));
  await act("rumana", "item.book", { id: "meds-dec" });
  assert.equal((await act("rumana", "item.done", { id: "meds-dec", proof: " " })).status, 400);
  await act("rumana", "item.done", { id: "meds-dec", proof: "Receipt" });
  await act("nadia", "item.verify", { id: "meds-dec" });
  const done = await item("meds-dec");
  assert.equal(done.state, "verified");
  assert.ok(done.history.some((h) => h.who === "Nadia Rahman" && h.what.startsWith("Approved ৳2,590")));
});

test("a quote within the limit needs no approval", async () => {
  await act("nadia", "item.ask", { id: "req-1", elder: "amma", kind: "errand", title: "Umbrella", due: "2026-12-08" });
  await act("rumana", "item.quote", { id: "req-1", vendorCost: 500, fee: 0 });
  assert.equal((await item("req-1")).state, "approved");
  assert.equal((await act("nadia", "item.ask", { id: "req-2", elder: "amma", kind: "errand", title: "Late", due: "2026-11-01" })).status, 400);
});

test("spending above the approval and the limit is refused, and a repeat counts once", async () => {
  const expense = { clientId: "e1", itemId: "grab-bar", amount: 3200, hasReceipt: true };
  assert.equal((await act("rumana", "expense.add", expense)).status, 409);
  assert.equal((await act("rumana", "expense.add", { ...expense, advance: true, amount: 6000 })).status, 409);
  assert.equal((await act("rumana", "expense.add", { ...expense, advance: true })).status, 200);
  await act("rumana", "expense.add", { ...expense, advance: true });
  assert.equal((await state("nadia")).ledger.filter((l) => l.id === "x-e1").length, 1);
});

test("a change that fails part way leaves nothing behind", async () => {
  const count = async () => (await store.one<{ n: number }>("SELECT COUNT(*) AS n FROM questions"))!.n;
  const before = await count();
  await assert.rejects(
    store.transaction(async () => {
      await store.run("INSERT INTO questions (family_id, elder, text) VALUES ('rahman', 'amma', 'half done')");
      throw new Error("stopped");
    }),
  );
  assert.equal(await count(), before);
});

test("only the care lead can make a medicine active, and an allergy needs a second tick", async () => {
  const medicine = { name: "Amoxicillin 500 mg", dose: "1 capsule", timing: "Morning", duration: "7 days", written: "x" };
  await act("nadia", "draft.create", { elder: "amma", date: "2026-12-03", medicines: [medicine], instructions: [] });
  const draft = (await state("nasrin")).drafts.at(-1)!;
  const confirm = { id: draft.id, medicines: [medicine], instructions: [], checked: true };
  assert.equal((await act("nadia", "draft.confirm", confirm)).status, 403);
  assert.ok(!(await state("nadia")).medicines.amma.some((m) => m.name.startsWith("Amoxicillin")));
  assert.equal((await act("nasrin", "draft.confirm", confirm)).status, 409);
  assert.equal((await act("nasrin", "draft.confirm", { ...confirm, allergyChecked: true })).status, 200);
  assert.ok((await state("nadia")).medicines.amma.some((m) => m.name.startsWith("Amoxicillin") && m.confirmedBy === "Nasrin Sultana"));
});

test("a handwritten prescription reaches the care lead marked as handwritten", async () => {
  const medicine = { name: "Napa 500 mg", dose: "1 tablet", timing: "Night", duration: "5 days", written: "1+0+1", unclear: true };
  await act("nadia", "draft.create", { elder: "abba", date: "2026-12-03", medicines: [medicine], instructions: [], handwritten: true });
  await act("nadia", "draft.create", { elder: "abba", date: "2026-12-03", medicines: [medicine], instructions: [] });
  const [handwritten, printed] = (await state("nasrin")).drafts.slice(-2);
  assert.equal(handwritten.handwritten, true);
  assert.equal(handwritten.medicines[0].unclear, true);
  assert.equal(printed.handwritten, false);
});

test("uploaded documents are stored in the database and only family and care staff can open them", async () => {
  const data = Buffer.from("%PDF-1.4 sample").toString("base64");
  assert.equal((await act("nadia", "document.add", { elder: "abba", name: "Scan.pdf", mimeType: "application/pdf", data })).status, 200);
  const doc = (await state("nadia")).documents.find((d) => d.name === "Scan.pdf")!;
  assert.ok(doc.hasFile);
  const open = (as: string) => fetch(`${base}/documents/${doc.id}/file`, { headers: { Cookie: cookies[as] } });
  const res = await open("nadia");
  assert.equal(res.status, 200);
  assert.equal(Buffer.from(await res.arrayBuffer()).toString(), "%PDF-1.4 sample");
  assert.equal((await open("shirin")).status, 403);
});

test("the emergency page works only with the current card code, and logs the view", async () => {
  const old = (await state("nadia")).cardTokens.amma;
  assert.equal(old.length, 22);
  assert.equal((await call(`/card/${old}`)).body.valid, true);
  assert.equal((await call("/card/amma-1-guess")).body.valid, false);
  await act("nadia", "card.replace", { elder: "amma" });
  assert.equal((await call(`/card/${old}`)).body.valid, false);
});

test("plans: upgrades at once, downgrades at renewal, owner only", async () => {
  assert.equal((await act("tanvir", "plan.change", { plan: "ashroy" })).status, 403);
  await act("nadia", "plan.change", { plan: "khobor" });
  assert.equal((await state("nadia")).plan, "pashe");
  assert.equal((await state("nadia")).nextPlan, "khobor");
  await act("nadia", "plan.change", { plan: "ashroy" });
  assert.equal((await state("nadia")).plan, "ashroy");
});

test("sign in with a password; owners and staff then type an emailed code", async () => {
  assert.equal((await call("/auth/password", undefined, { contact: "nadia@example.com", password: "not-her-password" })).status, 401);
  assert.equal((await call("/auth/password", undefined, { contact: "nobody@example.com", password: SAMPLE_PASSWORD })).status, 401);
  // The old code-only sign in is gone: a code is sent only after the password.
  assert.equal((await call("/auth/request", undefined, { contact: "nadia@example.com" })).status, 404);

  const first = await call("/auth/password", undefined, { contact: "nadia@example.com", password: SAMPLE_PASSWORD });
  assert.equal(first.body.second, true);
  assert.equal(first.body.user, undefined);
  const wrong = first.body.demoCode === "000000" ? "000001" : "000000";
  assert.equal((await call("/auth/verify", undefined, { contact: "nadia@example.com", code: wrong })).status, 401);
  const ok = await call("/auth/verify", undefined, { contact: "nadia@example.com", code: first.body.demoCode });
  assert.equal(ok.body.user?.name, "Nadia Rahman");
  // A code works once.
  assert.equal((await call("/auth/verify", undefined, { contact: "nadia@example.com", code: first.body.demoCode })).status, 401);

  // The README's two test accounts go straight in with the password, in demo mode.
  assert.equal((await call("/auth/password", undefined, { contact: "user@test.com", password: SAMPLE_PASSWORD })).body.user?.name, "Test User");
  assert.equal((await call("/auth/password", undefined, { contact: "companion@test.com", password: SAMPLE_PASSWORD })).body.user?.name, "Test Companion");
  // So do the sample administrator and desk operator. Another owner still types a code.
  assert.equal((await call("/auth/password", undefined, { contact: "admin@example.com", password: SAMPLE_PASSWORD })).body.user?.name, "Administrator");
  assert.equal((await call("/auth/password", undefined, { contact: "imran@example.com", password: SAMPLE_PASSWORD })).body.user?.name, "Imran");
  assert.equal((await call("/auth/password", undefined, { contact: "nasrin@example.com", password: SAMPLE_PASSWORD })).body.second, true);

  // A family member has no second step, and can use their username.
  const tanvir = await call("/auth/password", undefined, { contact: "tanvir", password: SAMPLE_PASSWORD });
  assert.equal(tanvir.body.user?.name, "Tanvir Rahman");
});

test("sign in with only a code sent by email: no link, no password; then set a new password", async () => {
  const people = (await call("/auth/code", undefined, { contact: "nobody@example.com" })).body;
  assert.equal(people.demoCode, undefined);
  assert.equal((await call("/auth/code", undefined, { contact: "tanvir@example.com" })).status, 200);
  const asked = await call("/auth/code", undefined, { contact: "user@test.com" });
  assert.match(asked.body.demoCode!, /^\d{6}$/);
  assert.equal(asked.body.demoLink, undefined);
  // A wrong code fails; the right one signs in once.
  assert.equal((await call("/auth/verify", undefined, { contact: "user@test.com", code: "000000" })).status, 401);
  const res = await fetch(`${base}/auth/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contact: "user@test.com", code: asked.body.demoCode, reset: true }),
  });
  assert.equal(res.status, 200);
  const signed = res.headers.get("set-cookie")!.split(";")[0];
  assert.equal((await call("/auth/verify", undefined, { contact: "user@test.com", code: asked.body.demoCode })).status, 401);
  // Signed in without a password: a new one may be set without the old one.
  const change = await fetch(`${base}/account/password`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: signed },
    body: JSON.stringify({ next: "a-new-long-password-1" }),
  });
  assert.equal(change.status, 200);
  await store.run("UPDATE users SET password_hash = NULL WHERE id = 'testuser'");
  await store.seedUsers();
});

test("sign in with a one-time link sent by email, then set a new password", async () => {
  assert.equal((await call("/auth/link", undefined, { contact: "nobody@example.com" })).body.demoLink, undefined);
  const asked = await call("/auth/link", undefined, { contact: "shirin@example.com" });
  const token = /#\/signin\/link\/([\w-]+)$/.exec(asked.body.demoLink!)![1];
  const res = await fetch(`${base}/auth/link/verify`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
  assert.equal(res.status, 200);
  const shirin = res.headers.get("set-cookie")!.split(";")[0];
  assert.equal(((await res.json()) as { user: { name: string } }).user.name, "Shirin Karim");
  // A link works once.
  assert.equal((await call("/auth/link/verify", undefined, { token })).status, 401);

  const change = (body: object) =>
    fetch(`${base}/account/password`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: shirin }, body: JSON.stringify(body) });
  assert.equal((await change({ next: "short" })).status, 400);
  // Signed in by a link a moment ago: the old password is not needed.
  assert.equal((await change({ next: "a-new-long-password" })).status, 200);
  // After that, it is.
  assert.equal((await change({ next: "another-password-9" })).status, 401);
  assert.equal((await call("/auth/password", undefined, { contact: "shirin", password: SAMPLE_PASSWORD })).status, 401);
  assert.equal((await call("/auth/password", undefined, { contact: "shirin", password: "a-new-long-password" })).body.user?.name, "Shirin Karim");
  await store.run("UPDATE users SET password_hash = NULL WHERE id = 'shirin'");
  await store.seedUsers();
});

test("everyone can change their own name and username, and nothing else of their account", async () => {
  assert.equal((await call("/account/update", "rumana", { name: "Rumana Akter Mitu", username: "tanvir" })).status, 409);
  assert.equal((await call("/account/update", "rumana", { name: "Rumana Akter Mitu", username: "a b" })).status, 400);
  const ok = await call("/account/update", "rumana", { name: "Rumana Akter Mitu", username: "rumana.a", contact: "x@example.com", role: "admin" });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user?.name, "Rumana Akter Mitu");
  assert.deepEqual(ok.body.state.account, { contact: "rumana@example.com", username: "rumana.a", hasPassword: true });
  assert.equal((await call("/account/password", "rumana", { current: "wrong-password", next: "a-new-long-password" })).status, 401);
  await store.run("UPDATE users SET name = 'Rumana Akter', username = 'rumana' WHERE id = 'rumana'");
});

test("a disabled account cannot sign in and is signed out", async () => {
  await store.run("UPDATE users SET disabled = true WHERE id = 'tanvir'");
  try {
    assert.equal((await act("tanvir", "item.approve", { id: "meds-dec" })).status, 401);
    assert.equal((await call("/auth/link", undefined, { contact: "tanvir@example.com" })).body.demoLink, undefined);
    assert.equal((await call("/auth/password", undefined, { contact: "tanvir@example.com", password: SAMPLE_PASSWORD })).status, 401);
  } finally {
    await store.run("UPDATE users SET disabled = false WHERE id = 'tanvir'");
  }
});

test("the audit log cannot be edited", async () => {
  await assert.rejects(store.run("UPDATE audit SET what = 'x'"));
  await assert.rejects(store.run("DELETE FROM audit"));
  await assert.rejects(store.run("TRUNCATE audit"));
});

test("the office sees each family's plan, what it used this month, and a plan change waiting for renewal", async () => {
  assert.equal((await act("nadia", "plan.change", { plan: "khobor" })).status, 200);
  const rahman = (await state("admin")).allFamilies.find((f) => f.name === "Rahman family")!;
  assert.equal(rahman.plan, "pashe");
  assert.equal(rahman.nextPlan, "khobor");
  assert.equal(rahman.cancelled, false);
  assert.equal(typeof rahman.usage, "object");
  for (const used of Object.values(rahman.usage)) assert.ok(used.visits >= 0 && used.hours >= 0);
  // A visit saved this month counts.
  const month = Object.keys(rahman.usage).sort().at(-1) ?? "";
  const before = rahman.usage[month]?.visits ?? 0;
  assert.equal((await act("rumana", "visit.save", { clientId: "plan-use-1", savedAt: `${month}-04T11:00`, minutes: 60, serious: false, answers: {} })).status, 200);
  assert.equal((await state("admin")).allFamilies.find((f) => f.name === "Rahman family")!.usage[month].visits, before + 1);
  assert.deepEqual((await state("nadia")).allFamilies, []);
});

test("the office reads the audit log by family, with each person's role and routine entries marked", async () => {
  assert.equal((await call("/audit", "nadia")).status, 403);
  assert.equal((await call("/audit", "nasrin")).status, 403);
  assert.equal((await act("nadia", "limits.set", { amma: 2500, abba: 2000 })).status, 200);
  await fetch(`${base}/auth/demo`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ user: "tanvir" }) });
  const answer = await call("/audit", "admin");
  assert.equal(answer.status, 200);
  const entries = (answer.body as unknown as { entries: AuditRow[] }).entries;
  const limits = entries.find((e) => e.what.startsWith("Set spending limits: Amma ৳2,500"))!;
  assert.equal(limits.family, "Rahman family");
  assert.equal(limits.actor, "Family owner");
  assert.equal(limits.essential, true);
  const signIn = entries.find((e) => e.what === "Signed in")!;
  assert.equal(signIn.essential, false);
  assert.equal(signIn.family, null);
  assert.ok(entries.every((e, i) => i === 0 || entries[i - 1].n > e.n), "newest first");
});

test("the database is built by numbered migrations, applied once", async () => {
  const { n } = (await store.one<{ n: number }>("SELECT COUNT(*) AS n FROM schema_migrations"))!;
  assert.equal(n, MIGRATIONS.length);
});

/* ---------- Many families ---------- */

const pick = (as: string, id: string) => call("/family/select", as, { id });

test("a family sees only its own records", async () => {
  const rahman = await state("nadia");
  const chowdhury = await state("farhan");
  assert.equal(rahman.familyId, "rahman");
  assert.equal(chowdhury.familyId, "chowdhury");
  assert.equal(chowdhury.profile?.family.name, "Chowdhury family");
  assert.ok(rahman.items.some((i) => i.id === "meds-dec") && !rahman.items.some((i) => i.id === "c-eye"));
  assert.ok(chowdhury.items.some((i) => i.id === "c-eye") && !chowdhury.items.some((i) => i.id === "meds-dec"));
  assert.ok(chowdhury.medicines.abba.some((m) => m.name.startsWith("Levodopa")));
  assert.ok(!rahman.medicines.abba.some((m) => m.name.startsWith("Levodopa")));
  assert.deepEqual(chowdhury.questions.amma, []);
  // One family can't open another, by choosing it or by guessing an item.
  assert.equal((await pick("farhan", "rahman")).status, 403);
  assert.equal((await act("farhan", "item.approve", { id: "meds-dec" })).status, 404);
  assert.equal((await item("meds-dec")).state, "proposed");
});

test("one care manager serves several families, and each family has one main care manager", async () => {
  const families = (await state("rumana")).families;
  assert.deepEqual(
    families.map((f) => [f.id, f.companion]),
    [
      ["rahman", "main"],
      ["chowdhury", "main"],
    ],
  );
  assert.deepEqual(
    (await state("shahana")).families.map((f) => f.companion),
    ["backup", "backup"],
  );
  // A change goes to the family that is open.
  assert.equal((await pick("rumana", "chowdhury")).status, 200);
  assert.equal((await act("rumana", "item.book", { id: "c-eye" })).status, 409);
  await act("farhan", "item.approve", { id: "c-eye" });
  assert.equal((await act("rumana", "item.pay", { id: "c-eye" })).status, 200);
  assert.ok((await state("farhan")).ledger.some((l) => l.id === "l-c-eye"));
  assert.ok(!(await state("nadia")).ledger.some((l) => l.id === "l-c-eye"));
  await pick("rumana", "rahman");
  // Making Shahana main for the Chowdhury family keeps Rumana on as backup.
  assert.equal((await act("admin", "carer.assign", { family: "chowdhury", user: "shahana", main: true })).status, 200);
  assert.equal((await state("farhan")).profile?.people.manager.name, "Shahana Parvin");
  const office = (await state("admin")).allFamilies.find((f) => f.id === "chowdhury")!;
  assert.deepEqual(
    office.companions.map((c) => [c.id, c.main]),
    [
      ["shahana", true],
      ["rumana", false],
      ["testcompanion", false],
    ],
  );
  await assert.rejects(store.run("UPDATE carer_assignments SET main = true WHERE family_id = 'chowdhury'"));
  // A care manager taken off a family can no longer open it.
  await act("admin", "carer.unassign", { family: "chowdhury", user: "rumana" });
  assert.deepEqual(
    (await state("rumana")).families.map((f) => f.id),
    ["rahman"],
  );
  assert.equal((await pick("rumana", "chowdhury")).status, 403);
  assert.equal((await act("rumana", "carer.assign", { family: "chowdhury", user: "rumana", main: true })).status, 403);
});

test("a companion sees every family's open items, grouped, and works one without opening it", async () => {
  const mine = await state("rumana");
  assert.equal(mine.familyId, "rahman");
  assert.deepEqual(
    mine.work.map((w) => w.familyId),
    ["rahman", "chowdhury"],
  );
  const chowdhury = mine.work.find((w) => w.familyId === "chowdhury")!;
  assert.ok(chowdhury.items.some((i) => i.id === "c-eye") && !chowdhury.items.some((i) => i.id === "meds-dec"));
  assert.ok(chowdhury.elders.amma && chowdhury.limits.amma > 0);
  // Families and the office don't get it.
  assert.deepEqual((await state("nadia")).work, []);
  assert.deepEqual((await state("admin")).work, []);
  // ?family= changes the Chowdhury item while the Rahman family stays open.
  await act("farhan", "item.approve", { id: "c-eye" });
  const paid = await call("/actions/item.pay?family=chowdhury", "rumana", { id: "c-eye" });
  assert.equal(paid.status, 200);
  assert.equal(paid.body.state.familyId, "rahman");
  assert.ok((await state("farhan")).ledger.some((l) => l.id === "l-c-eye"));
  // Only for a family this person may open.
  assert.equal((await call("/actions/item.approve?family=chowdhury", "nadia", { id: "c-eye" })).status, 403);
});

test("parents open their call screen with the family's code, which only the owner can change", async () => {
  const code = (await state("nadia")).parentCode;
  assert.equal(code, "482913");
  assert.equal((await state("farhan")).parentCode, "715264");
  // Viewers and staff don't see it.
  assert.equal((await state("shirin")).parentCode, "");
  assert.equal((await state("rumana")).parentCode, "");

  const parent = async (path: string, body?: object, jar = "") => {
    const res = await fetch(`${base}${path}`, {
      method: body ? "POST" : "GET",
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(jar ? { Cookie: jar } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = (await res.json()) as { signedIn: boolean; screen?: ParentScreen; error?: string };
    return { status: res.status, data, jar: res.headers.get("set-cookie")?.split(";")[0] ?? "" };
  };
  assert.equal((await parent("/parent")).data.signedIn, false);
  assert.equal((await parent("/parent/signin", { code: "000000" })).status, 400);
  const signed = await parent("/parent/signin", { code: "482 913" });
  assert.equal(signed.status, 200);
  const screen = signed.data.screen!;
  assert.equal(screen.family, "Rahman family");
  assert.equal(screen.calls[0].number, "999");
  assert.ok(screen.calls.some((c) => c.id === "helpline") && screen.calls.some((c) => c.id === "manager" && c.name?.startsWith("Rumana")));
  // Only who to call: nothing from the family's records.
  assert.ok(!JSON.stringify(screen).includes("Losartan") && !("items" in screen));
  assert.equal((await parent("/parent", undefined, signed.jar)).data.screen?.family, "Rahman family");

  // A new code signs the phone out; only the owner can make one.
  assert.equal((await act("tanvir", "parentCode.renew")).status, 403);
  assert.equal((await act("nadia", "parentCode.renew")).status, 200);
  const fresh = (await state("nadia")).parentCode;
  assert.ok(/^\d{6}$/.test(fresh) && fresh !== code);
  assert.equal((await parent("/parent", undefined, signed.jar)).data.signedIn, false);
  assert.equal((await parent("/parent/signin", { code })).status, 400);
});

test("the office adds a family with its owner, who then sees only that family", async () => {
  const input = {
    name: "Hossain family",
    city: "Sydney",
    home: "House 4, Road 9, Uttara, Dhaka",
    owner: { name: "Rafi Hossain", contact: "rafi@example.com" },
    amma: { name: "Jahanara Hossain", age: 70 },
    abba: { name: "Karim Hossain", age: 76 },
  };
  assert.equal((await act("nadia", "family.create", input)).status, 403);
  assert.equal((await act("admin", "family.create", input)).status, 200);
  const created = (await state("admin")).allFamilies.find((f) => f.name === "Hossain family")!;
  assert.deepEqual(
    created.members.map((m) => m.name),
    ["Rafi Hossain"],
  );
  assert.deepEqual(created.companions, []);
  // A new owner has no password yet: they sign in with a link, then choose one.
  const asked = await call("/auth/link", undefined, { contact: "rafi@example.com" });
  const token = asked.body.demoLink!.split("/").at(-1);
  const rafi = (await call("/auth/link/verify", undefined, { token })).body.state;
  assert.equal(rafi.account?.hasPassword, false);
  assert.equal(rafi.familyId, created.id);
  assert.equal(rafi.profile?.elders.amma.name, "Jahanara Hossain");
  assert.equal(rafi.items.length, 0);
  assert.equal(rafi.profile?.people.manager.name, "Not assigned yet");
});

test("each family's emergency cards open only that family's page", async () => {
  const rahman = (await state("nadia")).cardTokens.abba;
  const chowdhury = (await state("farhan")).cardTokens.abba;
  assert.notEqual(rahman, chowdhury);
  const page = (await call(`/card/${chowdhury}`)).body as unknown as { valid: boolean; person: { name: string }; medicines: { name: string }[] };
  assert.equal(page.person.name, "Mahbub Chowdhury");
  assert.ok(page.medicines.some((m) => m.name.startsWith("Levodopa")));
  assert.equal((await state("farhan")).cardViews.abba.length, 1);
  assert.equal((await state("nadia")).cardViews.abba.length, 1);
});

/* ---------- Becoming a companion ---------- */

/** A tiny picture, standing in for a photo of an ID card. */
const idPhoto = { mimeType: "image/png", data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHBkKcQAAAABJRU5ErkJggg==" };
const applicant = (interview: string, email = "rehana.applicant@example.com") => ({
  name: "Rehana Akter",
  nid: "1991 1234 56781",
  dob: "1990-02-11",
  gender: "Woman",
  phone: "+880 1700 000000",
  email,
  address: "House 2, Road 5, Mirpur 10, Dhaka",
  area: "Mirpur",
  languages: ["Bangla", "English"],
  education: "Diploma in nursing or health",
  background: "Four years at a clinic in Mirpur.",
  priorYears: 4,
  skills: ["First aid", "Dementia care", "Made up skill"],
  availability: "Full time",
  references: [
    { name: "Dr. A", relation: "Former employer", phone: "+880 1700 000001" },
    { name: "Ms. B", relation: "Course teacher", phone: "+880 1700 000002" },
  ],
  emergencyContact: { name: "Rafiq", phone: "+880 1700 000003" },
  why: "I want to help.",
  nidPhoto: idPhoto,
  interview,
});

test("anyone can apply to be a companion and choose a free interview time on a working day", async () => {
  const times = ((await call("/apply/times")).body as unknown as { times: string[] }).times;
  // Ten working days, three times a day, less the one a sample applicant holds.
  assert.equal(times.length, 29);
  // The demo day is Friday 4 December: the weekend (Friday, Saturday) has no interviews.
  assert.equal(times[0], "2026-12-06T10:00");
  assert.ok(times.every((t) => ![5, 6].includes(new Date(`${t.slice(0, 10)}T00:00:00Z`).getUTCDay())));
  // The sample applicant already has 8 December at 12:00.
  assert.ok(!times.includes("2026-12-08T12:00"));

  assert.equal((await call("/apply", undefined, { ...applicant(times[0]), nid: "123" })).status, 400);
  assert.equal((await call("/apply", undefined, { ...applicant(times[0]), references: [] })).status, 400);
  const noPhoto = await call("/apply", undefined, { ...applicant(times[0]), nidPhoto: undefined });
  assert.equal(noPhoto.status, 400);
  assert.match(noPhoto.body.error!, /photo of your national ID card/);
  assert.equal((await call("/apply", undefined, { ...applicant(times[0]), nidPhoto: { mimeType: "text/html", data: "PGI+" } })).status, 400);
  const ok = await call("/apply", undefined, applicant(times[0]));
  assert.equal(ok.status, 200);
  assert.match((ok.body as unknown as { ref: string }).ref, /^AP-\d+$/);
  // That time is now taken, and the same person cannot apply twice.
  assert.equal((await call("/apply", undefined, applicant(times[0], "other@example.com"))).status, 409);
  assert.equal((await call("/apply", undefined, applicant(times[1]))).status, 409);
  // The same national ID cannot apply again under another email, even at another time.
  const again = await call("/apply", undefined, applicant(times[1], "someone.else@example.com"));
  assert.equal(again.status, 409);
  assert.match(again.body.error!, /national ID/);

  const saved = (await state("admin")).applications.find((a) => a.data.name === "Rehana Akter")!;
  assert.equal(saved.status, "interview");
  assert.equal(saved.data.nid, "1991123456781");
  assert.deepEqual(saved.data.skills, ["First aid", "Dementia care"]);
  assert.equal((await state("nasrin")).applications.length, 0);

  // The photo is kept for the office alone.
  assert.equal(saved.idPhotos.length, 1);
  assert.equal(saved.idPhotos[0].who, "companion");
  const url = `${base}/id-photo/${saved.idPhotos[0].id}`;
  const opened = await fetch(url, { headers: { Cookie: cookies.admin } });
  assert.equal(opened.status, 200);
  assert.equal(opened.headers.get("content-type"), "image/png");
  assert.equal(Buffer.from(await opened.arrayBuffer()).toString("base64"), idPhoto.data);
  for (const who of ["nasrin", "nadia", "shahana"]) assert.equal((await fetch(url, { headers: { Cookie: cookies[who] } })).status, 403, who);
  assert.equal((await fetch(url)).status, 401);
});

test("only the office approves a companion, and only after every check", async () => {
  const times = ((await call("/apply/times")).body as unknown as { times: string[] }).times;
  await call("/apply", undefined, applicant(times[2]));
  const id = (await state("admin")).applications.find((a) => a.data.name === "Rehana Akter")!.id;

  assert.equal((await act("nasrin", "application.approve", { id })).status, 403);
  const early = await act("admin", "application.approve", { id });
  assert.equal(early.status, 409);
  assert.match(early.body.error!, /police clearance/);

  await act("admin", "application.check", { id, checks: { id: true, references: true, police: true, interview: true }, notes: "Good." });
  assert.equal((await state("admin")).applications.find((a) => a.id === id)!.status, "interviewed");
  assert.equal((await act("admin", "application.approve", { id, level: "experienced" })).status, 200);
  // Decided once.
  assert.equal((await act("admin", "application.reject", { id, reason: "x" })).status, 409);

  const carer = (await state("admin")).carers.find((c) => c.name === "Rehana Akter")!;
  assert.equal(carer.profile.level, "experienced");
  assert.equal(carer.profile.joined, "2026-12-04");
  assert.equal(carer.profile.area, "Mirpur");
  assert.equal(carer.username, "rehana");
  assert.deepEqual(carer.families, []);

  // The new companion signs in with an email link and sees no family until the office assigns one.
  const link = (await call("/auth/link", undefined, { contact: "rehana.applicant@example.com" })).body.demoLink!;
  const signed = await call("/auth/link/verify", undefined, { token: link.split("/").at(-1) });
  assert.equal(signed.body.user?.name, "Rehana Akter");
  assert.equal(signed.body.state.familyId, null);
  assert.equal(signed.body.state.items.length, 0);
});

test("the office can move an interview or decline an applicant, with a reason kept", async () => {
  const sample = (await state("admin")).applications.find((a) => a.ref === "AP-1002")!;
  const times = ((await call("/apply/times")).body as unknown as { times: string[] }).times;
  assert.equal((await act("admin", "application.reschedule", { id: sample.id, interview: "2026-12-05T10:00" })).status, 409);
  assert.equal((await act("admin", "application.reschedule", { id: sample.id, interview: times[5] })).status, 200);
  assert.equal((await act("admin", "application.reject", { id: sample.id })).status, 400);
  assert.equal((await act("admin", "application.reject", { id: sample.id, reason: "Did not come to the interview." })).status, 200);
  const after = (await state("admin")).applications.find((a) => a.ref === "AP-1002")!;
  assert.equal(after.status, "rejected");
  assert.match(after.notes, /Did not come/);
  assert.equal(after.decidedBy, "Administrator");
});

/* ---------- Booking care ---------- */

const parent = (name: string, extra: object = {}) => ({
  relation: "Mother",
  name,
  call: "",
  age: 74,
  phone: "+880 1800 000000",
  conditions: ["Diabetes"],
  otherConditions: "",
  allergies: "None",
  mobility: "Walks without help",
  memory: "No problems",
  assistance: ["Company and regular check-ins", "Medicines and refills"],
  careNeeds: "Likes to walk in the morning.",
  techLevel: 2,
  // Each parent gets their own number, from their name.
  nid: String(1950000000000 + [...name].reduce((sum, c) => sum * 31 + c.charCodeAt(0), 7) % 1_000_000_000),
  ...extra,
});
const mother = (extra: object = {}) => parent("Hasina Kabir", extra);
const father = (extra: object = {}) =>
  parent("Mahbub Kabir", { relation: "Father", conditions: ["Past stroke"], mobility: "Walks with a stick or a hand", ...extra });
/** An ID card photo for the owner and for each person booked. */
const photosFor = (people: number) => ({ owner: idPhoto, ...Object.fromEntries(Array.from({ length: people }, (_, i) => [`person-${i + 1}`, idPhoto])) });
const booking = (email = "selina@example.com", extra: { people?: object[] } & Record<string, unknown> = {}) => ({
  plan: "ashroy",
  cycle: "quarterly",
  owner: { name: "Selina Kabir", nid: "1990123456789", email, phone: "+44 7700 900000", city: "London", relation: "Daughter" },
  password: "a-long-booking-password",
  idPhotos: photosFor(extra.people?.length ?? 2),
  home: "House 7, Road 11",
  area: "Gulshan",
  landmark: "Behind the mosque",
  people: [mother(), father()],
  visitLength: "half",
  extraHours: 4,
  firstVisit: "2026-12-10",
  timeOfDay: "Morning, 9 am to 12 pm",
  companionGender: "Woman",
  specialised: false,
  decisionMaker: "",
  notes: "",
  ...extra,
});
async function book(body: object, ip?: string) {
  const res = await fetch(`${base}/book`, { method: "POST", headers: { "Content-Type": "application/json", ...(ip ? { "X-Forwarded-For": ip } : {}) }, body: JSON.stringify(body) });
  return { status: res.status, cookie: res.headers.get("set-cookie")?.split(";")[0] ?? "", body: (await res.json()) as { state: ServerState; error?: string } };
}

test("a family books care: their account is made and the request waits for the office", async () => {
  assert.equal((await book(booking("a@example.com", { password: "short" }))).status, 400);
  const advanced = await book(booking("b@example.com", { people: [parent("X", { memory: "Advanced dementia" }), father()] }));
  assert.equal(advanced.status, 400);
  assert.match(advanced.body.error!, /advanced dementia/);
  assert.equal((await book(booking("c@example.com", { people: [parent("X", { memory: "Mild dementia (diagnosed)" }), father()] }))).status, 400);
  assert.equal((await book(booking("d@example.com", { firstVisit: "2026-12-04" }))).status, 400);
  // Each of the three people has their own national ID number.
  const same = await book(booking("e@example.com", { people: [mother(), father({ nid: "1990123456789" })] }));
  assert.equal(same.status, 400);
  assert.match(same.body.error!, /own national ID/);

  // Each of the three needs a photo of their ID card.
  for (const who of ["owner", "person-1", "person-2"]) {
    const photos = { ...photosFor(2), [who]: undefined };
    const lacking = await book(booking("f@example.com", { idPhotos: photos }), "10.0.9.1");
    assert.equal(lacking.status, 400, who);
    assert.match(lacking.body.error!, /photo of .* national ID card/);
  }

  const ok = await book(booking());
  assert.equal(ok.status, 200);
  assert.equal(ok.body.state.familyId, null);
  // Until the office approves and a family is made, the account holds only its own request.
  const bare = ok.body.state;
  assert.equal(bare.profile, null);
  assert.equal(bare.bookings.length, 1);
  for (const key of ["media", "ledger", "candidates", "applications", "allMedia", "allLedger"] as const) assert.deepEqual(bare[key], [], key);
  const [mine] = ok.body.state.bookings;
  assert.equal(mine.status, "requested");
  // A past stroke means a specialised companion.
  assert.equal(mine.specialised, true);
  // Nobody is named mother or father by the form: the person booking says who each one is.
  assert.deepEqual(
    mine.data.people.map((p) => [p.relation, p.call]),
    [
      ["Mother", "Mother"],
      ["Father", "Father"],
    ],
  );
  assert.equal((await book(booking())).status, 409);
  // Only the office and the family's own account see it. The family's copy carries no photos.
  assert.equal((await state("admin")).bookings.length, 1);
  assert.deepEqual(mine.idPhotos, []);
  const kept = (await state("admin")).bookings[0].idPhotos;
  assert.deepEqual(kept.map((p) => p.who).sort(), ["owner", "person-1", "person-2"]);
  assert.equal((await fetch(`${base}/id-photo/${kept[0].id}`, { headers: { Cookie: ok.cookie } })).status, 403);
  assert.equal((await fetch(`${base}/id-photo/${kept[0].id}`, { headers: { Cookie: cookies.admin } })).status, 200);
  assert.equal((await state("nadia")).bookings.length, 0);
  // The new account can sign in with its password.
  assert.equal((await call("/auth/password", undefined, { contact: "selina@example.com", password: "a-long-booking-password" })).body.second, true);
});

test("the office confirms a booking with a companion who has room and the right training", async () => {
  // Accounts outlive the demo reset between tests, so each test books with its own email.
  const selina = (await book(booking("selina2@example.com"))).cookie;
  const id = (await state("admin")).bookings[0].id;
  assert.equal((await act("nadia", "booking.confirm", { id, carer: "shahana", visit: "2026-12-10T10:00" })).status, 403);
  // The test companion is a novice with no specialised training.
  const novice = await act("admin", "booking.confirm", { id, carer: "testcompanion", visit: "2026-12-10T10:00" });
  assert.equal(novice.status, 409);
  assert.match(novice.body.error!, /specialised/);
  assert.equal((await act("admin", "booking.confirm", { id, carer: "shahana", backup: "shahana", visit: "2026-12-10T10:00" })).status, 400);
  assert.equal(
    (await act("admin", "booking.confirm", { id, carer: "shahana", backup: "rumana", visit: "2026-12-10T10:00", note: "Shahana will call you." })).status,
    200,
  );
  assert.equal((await act("admin", "booking.decline", { id, reason: "x" })).status, 409);

  const res = await fetch(`${base}/state`, { headers: { Cookie: selina } });
  const family = ((await res.json()) as { state: ServerState }).state;
  assert.equal(family.profile?.family.name, "Kabir family");
  assert.equal(family.profile?.people.manager.name, "Shahana Parvin");
  assert.equal(family.profile?.people.backup.name, "Rumana Akter");
  assert.deepEqual(family.profile?.elders.e2.conditions, ["Past stroke"]);
  assert.deepEqual(family.profile?.elders.e1.allergies, []);
  assert.equal(family.profile?.elders.e2.relation, "Father");
  assert.equal(family.profile?.visits[0].date, "2026-12-10");
  assert.equal(family.plan, "ashroy");
  assert.equal(family.cycle, "quarterly");
  assert.equal(family.bookings[0].status, "confirmed");
  const shahana = (await state("admin")).carers.find((c) => c.id === "shahana")!;
  assert.equal(shahana.elders, 2);
});

test("a booking covers one person or several, each named by the family, and the family is made with all of them", async () => {
  // At least one person; the relation is the family's to give.
  assert.equal((await book(booking("none@example.com", { people: [] }), "10.0.7.3")).status, 400);
  const unnamed = await book(booking("unnamed@example.com", { people: [parent("Nur Begum", { relation: "" })] }), "10.0.7.4");
  assert.equal(unnamed.status, 400);
  assert.match(unnamed.body.error!, /who person 1 is to you/);

  // One person.
  cookies.solo = (await book(booking("solo@example.com", { people: [parent("Nur Begum", { relation: "Grandmother", call: "Nani" })] }), "10.0.7.1")).cookie;
  const solo = (await state("admin")).bookings.find((b) => b.data.owner.email === "solo@example.com")!;
  assert.deepEqual(solo.idPhotos.map((p) => p.who).sort(), ["owner", "person-1"]);
  assert.equal((await act("admin", "booking.confirm", { id: solo.id, carer: "shahana", visit: "2026-12-10T10:00" })).status, 200);
  const one = await state("solo");
  assert.deepEqual(Object.keys(one.profile!.elders), ["e1"]);
  assert.equal(one.profile!.elders.e1.relation, "Grandmother");
  assert.equal(one.profile!.elders.e1.call, "Nani");
  assert.deepEqual(Object.keys(one.limits), ["e1"]);
  assert.ok(one.cardTokens.e1);
  assert.equal((await state("admin")).carers.find((c) => c.id === "shahana")!.elders, 1);
  // Limits and requests are for the family's own people only.
  assert.equal((await act("solo", "limits.set", { limits: { e1: 500 } })).status, 200);
  assert.equal((await state("solo")).limits.e1, 500);
  const ask = { id: "solo-ask", kind: "errand", title: "New glasses", detail: "", due: "2026-12-12" };
  assert.equal((await act("solo", "item.ask", { ...ask, elder: "amma" })).status, 400);
  assert.equal((await act("solo", "item.ask", { ...ask, elder: "e1" })).status, 200);

  // Three people: each is kept, and a companion's places are counted in people.
  const aunt = parent("Rokeya Kabir", { relation: "Aunt" });
  cookies.three = (await book(booking("three@example.com", { people: [mother(), father({ conditions: ["Diabetes"], mobility: "Walks without help" }), aunt] }), "10.0.7.2"))
    .cookie;
  const three = (await state("admin")).bookings.find((b) => b.data.owner.email === "three@example.com")!;
  const before = (await state("admin")).carers.find((c) => c.id === "rumana")!.elders;
  assert.equal((await act("admin", "booking.confirm", { id: three.id, carer: "rumana", visit: "2026-12-10T10:00" })).status, 200);
  const all = await state("three");
  assert.deepEqual(
    Object.values(all.profile!.elders).map((e) => e.relation),
    ["Mother", "Father", "Aunt"],
  );
  assert.equal((await state("admin")).carers.find((c) => c.id === "rumana")!.elders, before + 3);
});

test("an approved family chooses a companion near them; full ones are hidden; the office then sets the schedule", async () => {
  cookies.selina3 = (await book(booking("selina4@example.com"))).cookie;
  const id = (await state("admin")).bookings[0].id;
  // Nothing to choose until the office approves.
  assert.equal((await state("selina3")).candidates.length, 0);
  assert.equal((await act("selina3", "booking.choose", { id, carer: "shahana" })).status, 409);
  assert.equal((await act("selina3", "booking.approve", { id })).status, 403);
  assert.equal((await act("admin", "booking.approve", { id })).status, 200);

  // Past stroke: only specialised companions are shown. A companion with 5 families (10 parents) is not.
  let names = (await state("selina3")).candidates.map((c) => c.id);
  assert.ok(names.includes("shahana"));
  assert.ok(!names.includes("testcompanion"));
  const mine = (await state("selina3")).candidates.find((c) => c.id === "shahana")!;
  assert.equal(Object.keys(mine).includes("phone"), false);
  assert.equal(Object.keys(mine).includes("nid"), false);
  for (let n = 1; n <= 5; n++) {
    await store.createFamily(`full-${n}`, (await store.profile("rahman")) as never);
    await store.assignCarer(`full-${n}`, "shahana", true, "2026-12-01");
  }
  names = (await state("selina3")).candidates.map((c) => c.id);
  assert.ok(!names.includes("shahana"));
  assert.equal((await act("selina3", "booking.choose", { id, carer: "shahana" })).status, 409);

  // Someone else cannot choose for this family.
  assert.equal((await act("nadia", "booking.choose", { id, carer: "rumana" })).status, 403);
  const pick = names[0];
  assert.equal((await act("selina3", "booking.choose", { id, carer: pick })).status, 200);
  const chosen = (await state("selina3")).bookings[0];
  assert.equal(chosen.status, "selected");
  assert.equal(chosen.carerId, pick);
  assert.equal((await state("selina3")).candidates.length, 0);

  // The office must set an interview before the first visit.
  assert.equal((await act("admin", "booking.confirm", { id, visit: "2026-12-10T10:00" })).status, 400);
  assert.equal((await act("admin", "booking.confirm", { id, visit: "2026-12-10T10:00", interview: "2026-12-11T10:00" })).status, 400);
  assert.equal((await act("admin", "booking.confirm", { id, visit: "2026-12-10T10:00", interview: "2026-12-08T10:00" })).status, 200);
  const done = (await state("selina3")).bookings[0];
  assert.equal(done.status, "confirmed");
  assert.equal(done.interview, "2026-12-08T10:00");
  assert.equal(done.carerId, pick);
});

test("a family's choice holds the companion's last free place until the office decides", async () => {
  // Rumana is main for 2 families. Two more leave her one place.
  for (const n of [1, 2]) {
    await store.createFamily(`held-${n}`, (await store.profile("rahman")) as never);
    await store.assignCarer(`held-${n}`, "rumana", true, "2026-12-01");
  }
  const plain = father({ conditions: ["Diabetes"], mobility: "Walks without help" });
  cookies.first = (await book(booking("first@example.com", { people: [mother(), plain] }), "10.0.0.1")).cookie;
  cookies.second = (await book(booking("second@example.com", { people: [parent("Rina Hasan"), plain] }), "10.0.0.2")).cookie;
  for (const who of ["first", "second"]) {
    const id = (await state(who)).bookings[0].id;
    assert.equal((await act("admin", "booking.approve", { id })).status, 200);
    assert.ok((await state(who)).candidates.some((c) => c.id === "rumana"), `${who} sees her at first`);
  }
  const firstId = (await state("first")).bookings[0].id;
  assert.equal((await act("first", "booking.choose", { id: firstId, carer: "rumana" })).status, 200);
  // Her last place is promised: the second family no longer sees her and cannot choose her.
  assert.ok(!(await state("second")).candidates.some((c) => c.id === "rumana"));
  const secondId = (await state("second")).bookings[0].id;
  assert.equal((await act("second", "booking.choose", { id: secondId, carer: "rumana" })).status, 409);
  // If the office declines the first, the place is free again.
  assert.equal((await act("admin", "booking.decline", { id: firstId, reason: "Not now." })).status, 200);
  assert.ok((await state("second")).candidates.some((c) => c.id === "rumana"));
});

test("a main care manager looks after at most 10 parents", async () => {
  // Rumana is main for 2 families (4 parents). Three more make 10.
  for (const n of [1, 2, 3]) {
    await store.createFamily(`extra-${n}`, (await store.profile("rahman")) as never);
    assert.equal((await act("admin", "carer.assign", { family: `extra-${n}`, user: "rumana", main: true })).status, 200);
  }
  assert.equal((await state("admin")).carers.find((c) => c.id === "rumana")!.elders, 10);
  await store.createFamily("extra-4", (await store.profile("rahman")) as never);
  const full = await act("admin", "carer.assign", { family: "extra-4", user: "rumana", main: true });
  assert.equal(full.status, 409);
  assert.match(full.body.error!, /limit is 10/);
  // As a backup she can still cover.
  assert.equal((await act("admin", "carer.assign", { family: "extra-4", user: "rumana", main: false })).status, 200);
  await book(booking("selina3@example.com"));
  const id = (await state("admin")).bookings[0].id;
  assert.equal((await act("admin", "booking.confirm", { id, carer: "rumana", visit: "2026-12-10T10:00" })).status, 409);
});

/* ---------- Voice notes and receipt photos ---------- */

test("a visit's voice note and a receipt photo are kept once, for the family and the office only", async () => {
  const voice = { mimeType: "audio/webm;codecs=opus", data: Buffer.from("OggS sample voice").toString("base64") };
  const visit = { clientId: "v-voice", savedAt: "2026-12-04T11:00", minutes: 60, serious: false, answers: {}, voice };
  assert.equal((await act("rumana", "visit.save", visit)).status, 200);
  // Sent twice from the offline queue: kept once.
  assert.equal((await act("rumana", "visit.save", visit)).status, 200);
  const notes = (await state("nadia")).media.filter((m) => m.kind === "voice");
  assert.equal(notes.length, 1);
  assert.equal(notes[0].mime, "audio/webm");

  const photo = { mimeType: "image/jpeg", data: Buffer.from("JPEG receipt").toString("base64") };
  assert.equal(
    (await act("rumana", "expense.add", { clientId: "e-photo", itemId: "grab-bar", amount: 3200, hasReceipt: true, advance: true, photo })).status,
    200,
  );
  const line = (await state("nadia")).ledger.find((l) => l.id === "x-e-photo")!;
  assert.ok(line.photo);
  // Only some files are kept, and not too large.
  const wrong = { ...photo, mimeType: "text/html" };
  assert.equal((await act("rumana", "expense.add", { clientId: "e-bad", itemId: "grab-bar", amount: 10, hasReceipt: true, photo: wrong })).status, 400);

  // The office finds both, for every family.
  const office = await state("admin");
  assert.ok(office.allMedia.some((m) => m.id === notes[0].id && m.family === "Rahman family"));
  assert.ok(office.allLedger.some((l) => l.id === "x-e-photo" && l.photo === line.photo && l.familyId === "rahman"));
  assert.ok(office.allLedger.some((l) => l.familyId === "chowdhury"));

  const open = (as: string | undefined, id: string, query = "") => fetch(`${base}/media/${id}${query}`, { headers: as ? { Cookie: cookies[as] } : {} });
  const played = await open("nadia", notes[0].id);
  assert.equal(played.status, 200);
  assert.equal(played.headers.get("content-type"), "audio/webm");
  assert.equal(Buffer.from(await played.arrayBuffer()).toString(), "OggS sample voice");
  assert.match(
    (await open("admin", line.photo!, "?download")).headers.get("content-disposition") ?? "",
    /^attachment; filename="Rahman-receipt-2026-12-04\.jpg"$/,
  );
  assert.equal((await open("imran", line.photo!)).status, 200);
  // Another family, the care lead for receipts, and nobody signed in: not found or not allowed.
  assert.equal((await open("farhan", notes[0].id)).status, 404);
  assert.equal((await open("nasrin", line.photo!)).status, 404);
  assert.equal((await open(undefined, notes[0].id)).status, 401);
  assert.ok((await state("admin")).audit.some((a) => a.what.startsWith("Played a voice note") && a.who === "Nadia Rahman"));
  // Another family's state never lists them.
  assert.equal((await state("farhan")).media.length, 0);
});

test("the office sees every family's parents, contacts and plan", async () => {
  const families = (await state("admin")).allFamilies;
  const rahman = families.find((f) => f.id === "rahman")!;
  assert.ok(rahman.profile.elders.amma.name && rahman.profile.family.home);
  assert.ok(["monthly", "quarterly", "yearly"].includes(rahman.cycle));
  assert.ok(rahman.members.every((m) => m.contact));
  assert.equal((await state("nadia")).allFamilies.length, 0);
});

/* ---------- Where companions are ---------- */

test("a companion shares their position while on duty; only the office sees it, and stopping deletes it", async () => {
  assert.equal((await call("/location", "rumana", { lat: 23.75123456, lng: 90.36789, accuracy: 18 })).status, 200);
  const office = await state("admin");
  const rumana = office.positions.find((p) => p.name === "Rumana Akter")!;
  // Kept to about 10 metres.
  assert.equal(rumana.lat, 23.7512);
  assert.equal((await state("rumana")).sharingSince !== "", true);
  assert.equal((await state("nadia")).positions.length, 0);
  assert.equal((await state("imran")).positions.length, 0);
  // Only companions share, with a real position.
  assert.equal((await call("/location", "nadia", { lat: 23.7, lng: 90.3 })).status, 403);
  assert.equal((await call("/location", "rumana", { lat: "north", lng: 90.3 })).status, 400);
  assert.equal((await call("/location/stop", "rumana", {})).status, 200);
  assert.ok(!(await state("admin")).positions.some((p) => p.name === "Rumana Akter"));
  assert.equal((await state("rumana")).sharingSince, "");
});

/* ---------- Profiles ---------- */

test("the family sees its care manager's experience, and the owner keeps contacts current but not health records", async () => {
  const before = await state("nadia");
  assert.ok(before.profile!.people.manager.level);
  assert.equal(
    (
      await act("nadia", "profile.update", {
        ownerPhone: "+1 416 555 0199",
        landmark: "Opposite the blue mosque",
        elders: { amma: { mobility: "Walks with a stick or a hand" } },
      })
    ).status,
    200,
  );
  const after = (await state("nadia")).profile!;
  assert.equal(after.people.daughter.phone, "+1 416 555 0199");
  assert.equal(after.landmark, "Opposite the blue mosque");
  assert.equal(after.elders.amma.mobility, "Walks with a stick or a hand");
  // Conditions and allergies stay as they were: the care lead confirms those.
  assert.deepEqual(after.elders.amma.allergies, before.profile!.elders.amma.allergies);
  assert.equal((await act("nadia", "profile.update", { elders: { amma: { mobility: "Flies" } } })).status, 400);
  assert.equal((await act("nadia", "profile.update", { ownerPhone: "call me" })).status, 400);
  // Members and care staff read it; only the owner changes it.
  assert.equal((await act("tanvir", "profile.update", { landmark: "x" })).status, 403);
  assert.equal((await act("rumana", "profile.update", { landmark: "x" })).status, 403);
  assert.ok((await state("admin")).audit.some((a) => a.what.startsWith("Updated the family profile")));
});

test("a companion asks the office for a new phone number; only the administrator changes it", async () => {
  const me = (await state("rumana")).me!;
  assert.equal(me.name, "Rumana Akter");
  assert.ok(me.families.length > 0);
  assert.equal((await state("nadia")).me, null);
  assert.equal((await act("rumana", "phone.request", { phone: "12345", reason: "New SIM" })).status, 400);
  assert.equal((await act("rumana", "phone.request", { phone: "01711-223344", reason: "New SIM" })).status, 200);
  assert.equal((await act("rumana", "phone.request", { phone: "01811-223344", reason: "Again" })).status, 409);
  const asked = (await state("admin")).requests.find((r) => r.name === "Rumana Akter" && r.status === "open")!;
  assert.equal(asked.phone, "01711-223344");
  assert.equal((await state("shahana")).requests.length, 0);
  // A companion cannot decide, nor change their record themselves.
  assert.equal((await act("rumana", "phone.approve", { id: asked.id })).status, 403);
  assert.equal((await act("rumana", "carer.update", { id: me.id, level: "senior", phone: me.profile.phone })).status, 403);
  assert.equal((await act("admin", "phone.approve", { id: asked.id })).status, 200);
  assert.equal((await state("rumana")).me!.profile.phone, "01711-223344");
  // Families see the new number.
  assert.equal((await state("nadia")).profile!.people.manager.phone, "01711-223344");
  assert.equal((await act("admin", "phone.approve", { id: asked.id })).status, 409);
  // A declined request keeps the reason.
  await act("rumana", "phone.request", { phone: "01911-000111", reason: "Second phone" });
  const second = (await state("rumana")).requests.find((r) => r.status === "open")!;
  assert.equal((await act("admin", "phone.decline", { id: second.id })).status, 400);
  assert.equal((await act("admin", "phone.decline", { id: second.id, note: "Families need one number." })).status, 200);
  assert.equal((await state("rumana")).requests.find((r) => r.id === second.id)!.note, "Families need one number.");
});

test("the administrator keeps the rest of a companion's record", async () => {
  const shahana = (await state("admin")).carers.find((c) => c.name.startsWith("Shahana"))!;
  const input = {
    id: shahana.id,
    level: "senior",
    phone: shahana.profile.phone,
    area: "Mirpur",
    availability: "Part time",
    skills: ["First aid"],
    checks: "ID and police clearance",
  };
  assert.equal((await act("admin", "carer.update", input)).status, 200);
  const changed = (await state("admin")).carers.find((c) => c.id === shahana.id)!;
  assert.equal(changed.profile.level, "senior");
  assert.equal(changed.profile.area, "Mirpur");
  assert.deepEqual(changed.profile.skills, ["First aid"]);
  assert.equal((await act("admin", "carer.update", { ...input, level: "master" })).status, 400);
  assert.ok((await state("admin")).audit.some((a) => a.what.startsWith(`Changed ${shahana.name}'s record`)));
});

/* ---------- Visit reports ---------- */

test("a visit reaches the family only after the care lead approves it, without private notes", async () => {
  const answers = {
    food: { answer: "fine", note: "", private: false },
    mood: { answer: "watch", note: "Quieter than usual", private: false },
    money: { answer: "concern", note: "", private: true },
  };
  assert.equal((await act("rumana", "visit.save", { clientId: "r-test-1", savedAt: "2026-12-04T11:40", minutes: 70, answers })).status, 200);
  assert.equal((await state("nadia")).reports.length, 0);
  const waiting = (await state("nasrin")).reportsToCheck.find((r) => r.id === "rahman:r-test-1")!;
  assert.equal(waiting.carer, "Rumana Akter");
  assert.equal(waiting.checklist.find((c) => c.area === "Money worries")!.rating, "private");
  // Only the care lead approves, and with a line for the family.
  assert.equal((await act("nadia", "report.approve", { id: waiting.id, summary: "x" })).status, 403);
  assert.equal((await act("admin", "report.approve", { id: waiting.id, summary: "x" })).status, 403);
  assert.equal((await act("nasrin", "report.approve", { id: waiting.id })).status, 400);
  assert.equal((await act("nasrin", "report.approve", { id: waiting.id, summary: "A good visit. Amma was a little quiet." })).status, 200);
  assert.equal((await act("nasrin", "report.approve", { id: waiting.id, summary: "again" })).status, 409);
  const [report] = (await state("nadia")).reports;
  assert.equal(report.summary, "A good visit. Amma was a little quiet.");
  assert.equal(report.minutes, 70);
  assert.equal(report.checklist!.find((c) => c.area === "Mood")!.note, "Quieter than usual");
  assert.equal(report.checklist!.find((c) => c.area === "Money worries")!.note, "");
  // Another family does not see it, nor does the care manager's state carry family reports.
  assert.equal((await state("farhan")).reports.length, 0);
  assert.equal(
    (await state("nasrin")).reportsToCheck.some((r) => r.id === waiting.id),
    false,
  );
});

/* ---------- Overdue ---------- */

test("a late care item is marked overdue on its own, and the family is told", async () => {
  const sent: string[] = [];
  // The Chowdhurys' stair rail is due on 8 December, the Rahmans' eye check-up on 10 December.
  assert.equal(await markOverdue(store, "2026-12-08T09:00", (to) => sent.push(to)), 0);
  assert.equal(await markOverdue(store, "2026-12-11T09:00", (to) => sent.push(to)), 2);
  const eye = await item("eye");
  assert.equal(eye.state, "overdue");
  assert.ok(eye.history.at(-1)!.what.startsWith("Marked overdue"));
  assert.ok(sent.includes("nadia@example.com") && sent.includes("tanvir@example.com") && sent.includes("farhan@example.com"));
  assert.ok(!sent.includes("shirin@example.com"));
  // Once only.
  assert.equal(await markOverdue(store, "2026-12-12T09:00"), 0);
});

test("the emergency facts are checked again after a medicine changes, and every 90 days", async () => {
  const rahman = async () => (await state("admin")).allFamilies.find((f) => f.id === "rahman")!;
  assert.equal((await rahman()).medicinesChanged, "");
  const medicine = { name: "Omeprazole 20 mg", dose: "1 capsule", timing: "Morning", duration: "14 days", written: "1+0+0" };
  await act("nadia", "draft.create", { elder: "abba", date: "2026-12-03", medicines: [medicine], instructions: [] });
  const draft = (await state("nasrin")).drafts.at(-1)!;
  assert.equal((await act("nasrin", "draft.confirm", { id: draft.id, medicines: [medicine], instructions: [], checked: true })).status, 200);
  const changed = await rahman();
  assert.ok(changed.medicinesChanged > changed.profile.emergency.confirmed);
  assert.equal((await act("nadia", "emergency.confirm", { family: "rahman" })).status, 403);
  assert.equal((await act("admin", "emergency.confirm", { family: "rahman" })).status, 200);
  const { confirmed, reviewBy } = (await rahman()).profile.emergency;
  assert.equal(confirmed, changed.medicinesChanged);
  assert.equal(Date.parse(reviewBy) - Date.parse(confirmed), 90 * 86_400_000);
});

test("a neighbour is in the morning-call plan only once they agreed, and a new neighbour must agree again", async () => {
  const neighbour = async () => (await state("nadia")).profile!.people.neighbour;
  assert.equal((await neighbour()).agreed, "2026-10-02");
  // The same person, still agreed: the date stays.
  await act("nadia", "profile.update", { neighbour: { name: "Selina Haque", phone: "+880 1820-268712", where: "Flat 3B", agreed: true } });
  assert.equal((await neighbour()).agreed, "2026-10-02");
  // Someone new: agreed today, or not at all.
  await act("nadia", "profile.update", { neighbour: { name: "Rafiq Ahmed", phone: "01711-000111", where: "Flat 2A" } });
  assert.equal((await neighbour()).agreed, "");
  await act("nadia", "profile.update", { neighbour: { name: "Rafiq Ahmed", phone: "01711-000111", where: "Flat 2A", agreed: true } });
  assert.equal((await neighbour()).agreed, "2026-12-04");
});

/* ---------- Sign-in through Supabase Auth (a stand-in for Supabase) ---------- */

function standInSupabase() {
  const users = new Map<string, { id: string; password?: string }>();
  const codes = new Map<string, string>();
  const links = new Map<string, string>();
  const sent: string[] = [];
  const service: AuthService = {
    async userFor(email) {
      if (!users.has(email)) users.set(email, { id: `auth-${users.size + 1}` });
      return users.get(email)!.id;
    },
    async passwordOk(email, password) {
      return users.get(email)?.password === password;
    },
    async setPassword(id, password) {
      for (const u of users.values()) if (u.id === id) u.password = password;
    },
    async send(email) {
      sent.push(email);
    },
    async make(email) {
      const code = String(10_000_000 + codes.size + links.size);
      codes.set(email, code);
      links.set(`hash-${code}`, email);
      return { code, tokenHash: `hash-${code}` };
    },
    async checkCode(email, code) {
      if (codes.get(email) !== code) return null;
      codes.delete(email);
      return email;
    },
    async checkLink(tokenHash) {
      const email = links.get(tokenHash) ?? null;
      links.delete(tokenHash);
      return email;
    },
    async checkAccessToken(token) {
      return token === "token-from-supabase" ? "tanvir@example.com" : null;
    },
  };
  return { service, users, sent };
}

test("outside production, accounts at addresses that can't receive mail get no email: no code to type, and codes and links shown", async () => {
  const supa = standInSupabase();
  const api = createApi({ store, reader: { key: "", model: "" }, demo: false, auth: supa.service, testInboxes: true });
  const server2 = createServer((req, res) => api(req, res, () => res.writeHead(404).end()));
  await new Promise<void>((done) => server2.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(server2.address() as AddressInfo).port}/api`;
  const post = async (path: string, body: object) => {
    const res = await fetch(`${url}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: res.status, data: (await res.json()) as { user?: { name: string }; second?: boolean; demoCode?: string; demoLink?: string } };
  };
  const nadia = (await store.one<{ password_hash: string | null; auth_id: string | null }>("SELECT password_hash, auth_id FROM users WHERE id = 'nadia'"))!;
  try {
    await store.run(
      `INSERT INTO users (id, name, contact, role, title) VALUES
       ('u-seed', 'Seed Admin', 'admin1@shongeachi.test', 'admin', 'Administrator'),
       ('u-inbox', 'Real Owner', 'owner@shongeachi.com', 'owner', 'Daughter')`,
    );
    // An owner at example.com goes straight in with the password: no code is emailed.
    assert.equal((await post("/auth/password", { contact: "nadia@example.com", password: SAMPLE_PASSWORD })).data.user?.name, "Nadia Rahman");
    // "Email me a code" and "a link" for a .test address: shown, never sent, and the code works.
    const code = await post("/auth/code", { contact: "admin1@shongeachi.test" });
    assert.ok(code.data.demoCode);
    assert.equal((await post("/auth/verify", { contact: "admin1@shongeachi.test", code: code.data.demoCode! })).data.user?.name, "Seed Admin");
    assert.ok((await post("/auth/link", { contact: "admin1@shongeachi.test" })).data.demoLink);
    assert.deepEqual(supa.sent, []);
    // A real address is still emailed, and nothing is shown.
    assert.equal((await post("/auth/code", { contact: "owner@shongeachi.com" })).data.demoCode, undefined);
    assert.deepEqual(supa.sent, ["owner@shongeachi.com"]);
  } finally {
    server2.close();
    await store.run("UPDATE users SET password_hash = ?, auth_id = ? WHERE id = 'nadia'", nadia.password_hash, nadia.auth_id);
    await store.run("DELETE FROM sessions WHERE user_id IN ('u-seed', 'u-inbox')");
    await store.run("DELETE FROM login_codes WHERE user_id IN ('u-seed', 'u-inbox')");
    await store.run("DELETE FROM users WHERE id IN ('u-seed', 'u-inbox')");
  }
});

test("with Supabase Auth: passwords move over on first use, and codes and links come from Supabase", async () => {
  const supa = standInSupabase();
  const api = createApi({ store, reader: { key: "", model: "" }, demo: true, auth: supa.service });
  const server2 = createServer((req, res) => api(req, res, () => res.writeHead(404).end()));
  await new Promise<void>((done) => server2.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(server2.address() as AddressInfo).port}/api`;
  const post = async (path: string, body: object, jar = "") => {
    const res = await fetch(`${url}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(jar ? { Cookie: jar } : {}) },
      body: JSON.stringify(body),
    });
    const data = (await res.json()) as { user?: { name: string }; second?: boolean; demoCode?: string; demoLink?: string; error?: string };
    return { status: res.status, data, jar: res.headers.get("set-cookie")?.split(";")[0] ?? jar };
  };
  const before = await store.all<{ id: string; password_hash: string | null }>(`SELECT id, password_hash FROM users WHERE id IN ('nadia', 'tanvir')`);
  try {
    // The first sign-in checks the old password here and gives it to Supabase.
    assert.equal((await post("/auth/password", { contact: "nadia@example.com", password: "wrong-password" })).status, 401);
    const first = await post("/auth/password", { contact: "nadia@example.com", password: SAMPLE_PASSWORD });
    assert.equal(first.data.second, true);
    assert.equal(supa.users.get("nadia@example.com")?.password, SAMPLE_PASSWORD);
    assert.equal((await store.one<{ password_hash: string }>("SELECT password_hash FROM users WHERE id = 'nadia'"))!.password_hash, "supabase");
    // A sample account's code is shown, not emailed. The code comes from Supabase and works once.
    assert.match(first.data.demoCode ?? "", /^\d{8}$/);
    assert.equal(supa.sent.length, 0);
    assert.equal((await post("/auth/verify", { contact: "nadia@example.com", code: "99999999" })).status, 401);
    const ok = await post("/auth/verify", { contact: "nadia@example.com", code: first.data.demoCode! });
    assert.equal(ok.data.user?.name, "Nadia Rahman");
    assert.equal((await post("/auth/verify", { contact: "nadia@example.com", code: first.data.demoCode! })).status, 401);
    // Without the password step there is nothing to verify, even with a code Supabase made.
    const stray = await supa.service.make("nadia@example.com");
    assert.equal((await post("/auth/verify", { contact: "nadia@example.com", code: stray.code })).status, 401);

    // Now Supabase alone knows the password; changing it changes it there.
    const again = await post("/auth/password", { contact: "nadia", password: SAMPLE_PASSWORD });
    const signed = await post("/auth/verify", { contact: "nadia", code: again.data.demoCode! });
    assert.equal((await post("/account/password", { current: SAMPLE_PASSWORD, next: "A-new-password-2026" }, signed.jar)).status, 200);
    assert.equal(supa.users.get("nadia@example.com")?.password, "A-new-password-2026");
    assert.equal((await post("/auth/password", { contact: "nadia", password: SAMPLE_PASSWORD })).status, 401);

    // A link: a sample account's is shown, and it works once.
    const asked = await post("/auth/link", { contact: "tanvir" });
    const token = asked.data.demoLink!.split("/").at(-1)!;
    assert.equal((await post("/auth/link/verify", { token })).data.user?.name, "Tanvir Rahman");
    assert.equal((await post("/auth/link/verify", { token })).status, 401);
    // A link that came back through Supabase's own page.
    assert.equal((await post("/auth/supabase", { accessToken: "token-from-supabase" })).data.user?.name, "Tanvir Rahman");
    assert.equal((await post("/auth/supabase", { accessToken: "made-up" })).status, 401);

    // A code alone: a sample account's is shown, a real account's is emailed by Supabase.
    const alone = await post("/auth/code", { contact: "tanvir" });
    assert.ok(alone.data.demoCode);
    assert.equal((await post("/auth/verify", { contact: "tanvir", code: "00000000" })).status, 401);
    assert.equal((await post("/auth/verify", { contact: "tanvir", code: alone.data.demoCode! })).data.user?.name, "Tanvir Rahman");
    assert.equal((await post("/auth/verify", { contact: "tanvir", code: alone.data.demoCode! })).status, 401);

    // A real account (not a sample one) is emailed by Supabase, and nothing is shown on screen.
    await store.run("INSERT INTO users (id, name, contact, role, title) VALUES ('u-real', 'Real Person', 'real@family.test', 'member', 'Son')");
    const real = await post("/auth/link", { contact: "real@family.test" });
    assert.equal(real.data.demoLink, undefined);
    assert.deepEqual(supa.sent, ["real@family.test"]);
    const realCode = await post("/auth/code", { contact: "real@family.test" });
    assert.equal(realCode.data.demoCode, undefined);
    assert.deepEqual(supa.sent, ["real@family.test", "real@family.test"]);
    // Nobody: the same answer, and nothing sent.
    assert.equal((await post("/auth/code", { contact: "nobody-here@example.com" })).status, 200);
    assert.equal((await post("/auth/link", { contact: "nobody-here@example.com" })).status, 200);
    assert.deepEqual(supa.sent, ["real@family.test", "real@family.test"]);
  } finally {
    await store.run("DELETE FROM users WHERE id = 'u-real'");
    for (const b of before) await store.run("UPDATE users SET password_hash = ?, auth_id = NULL WHERE id = ?", b.password_hash, b.id);
    await store.run("DELETE FROM login_codes");
    server2.close();
  }
});

test("test accounts: an administrator, two families and two companions, signing in without a code only when the server allows it", async () => {
  const made = await addTestAccounts(store, { password: "a-test-password-1", auth: null, stamp: "2026-12-04T10:00" });
  assert.deepEqual(
    made.map((u) => u.id),
    ["testadmin", "testuser", "testuser2", "testcompanion", "testcompanion2"],
  );
  assert.equal(made.filter((u) => u.role === "owner").length, 2);
  assert.equal(made.filter((u) => u.role === "carer").length, 2);
  // Their own password, not the sample one; running it again only resets the password.
  const row = await store.one<{ password_hash: string; role: string }>("SELECT password_hash, role FROM users WHERE id = 'testuser2'");
  assert.ok(await checkPassword("a-test-password-1", row!.password_hash));
  assert.equal(await checkPassword(SAMPLE_PASSWORD, row!.password_hash), false);
  await addTestAccounts(store, { password: "a-second-password-2", auth: null, stamp: "2026-12-04T10:00" });
  assert.equal((await store.one<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE id LIKE 'test%'"))!.n, 5);
  // The second companion is senior, so a family that needs specialised care can choose her.
  assert.equal(TEST_ACCOUNTS.find((a) => a.id === "testcompanion2")!.profile!.level, "senior");

  // Each sign-in comes from its own address, so the per-address limit of the whole suite is not reached.
  let from = 0;
  const alone = (body: object) => call("/auth/password", undefined, body, { "X-Forwarded-For": `10.2.0.${++from}` });
  const signIn = async (contact: string) => (await alone({ contact, password: "a-second-password-2" })).body;
  const env = { node: process.env.NODE_ENV, test: process.env.ALLOW_TEST_ACCOUNTS, admin: process.env.ALLOW_TEST_ADMIN };
  const restore = (key: string, value: string | undefined) => (value === undefined ? delete process.env[key] : (process.env[key] = value));
  try {
    process.env.NODE_ENV = "production";
    delete process.env.ALLOW_TEST_ACCOUNTS;
    delete process.env.ALLOW_TEST_ADMIN;
    // In production, nothing skips the code unless the server says so.
    for (const who of ["user2@test.com", "companion2@test.com", "admin@test.com"]) assert.equal((await signIn(who)).second, true, who);
    process.env.ALLOW_TEST_ACCOUNTS = "1";
    assert.equal((await signIn("user2@test.com")).user?.name, "Test User Two");
    assert.equal((await signIn("companion2@test.com")).user?.name, "Test Companion Two");
    // The test administrator needs its own switch, and the sample administrator never skips the code there.
    assert.equal((await signIn("admin@test.com")).second, true);
    assert.equal((await alone({ contact: "admin@example.com", password: SAMPLE_PASSWORD })).body.second, true);
    process.env.ALLOW_TEST_ADMIN = "1";
    assert.equal((await signIn("admin@test.com")).user?.name, "Test Administrator");
    assert.equal((await alone({ contact: "admin@example.com", password: SAMPLE_PASSWORD })).body.second, true);
  } finally {
    restore("NODE_ENV", env.node);
    restore("ALLOW_TEST_ACCOUNTS", env.test);
    restore("ALLOW_TEST_ADMIN", env.admin);
    await store.run("DELETE FROM sessions WHERE user_id LIKE 'test%'");
    await store.run("DELETE FROM users WHERE id IN ('testadmin', 'testuser2', 'testcompanion2')");
    // The sample test user and companion get the sample password back.
    await store.run("UPDATE users SET password_hash = NULL WHERE id IN ('testuser', 'testcompanion')");
    await store.seedUsers();
  }
});

test("a phone on the same network may use the API; other sites may not", () => {
  const req = (host: string, origin?: string) => ({ method: "POST", headers: { host, origin, "content-type": "application/json" } }) as unknown as IncomingMessage;
  assert.doesNotThrow(() => checkSource(req("192.168.1.20:5173", "http://192.168.1.20:5173"), null));
  assert.doesNotThrow(() => checkSource(req("10.0.0.5:4173", "http://10.0.0.5:4173"), null));
  assert.doesNotThrow(() => checkSource(req("app.example.org", "https://app.example.org"), "https://app.example.org"));
  // A domain name could be pointed at this computer by someone else's page: refused unless it is PUBLIC_URL.
  assert.throws(() => checkSource(req("evil.example:5173", "http://evil.example:5173"), null));
  assert.throws(() => checkSource(req("192.168.1.20:5173", "http://evil.example"), null));
  assert.throws(() => checkSource(req("8.8.8.8", "http://8.8.8.8"), null));
});
