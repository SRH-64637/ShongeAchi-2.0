/*
  What the routes share: the settings the API was made with, sign-in codes, sessions and cookies, and the public card page.
  createApi (index.ts) makes one of these; each file in routes/ takes from it what it needs.
*/
import { randomBytes, randomInt } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { FAMILY_ROLES, type Role } from "../../src/data/rules.ts";
import { TODAY } from "../../src/data/seed.ts";
import type { CheckState } from "../../src/data/types.ts";
import type { User } from "../actions/types.ts";
import { checkPassword, IN_SUPABASE } from "../auth/passwords.ts";
import { supabaseAuth, type AuthService, type SupabaseConfig } from "../auth/supabaseAuth.ts";
import { cannotReceiveMail as noInboxAddress } from "../auth/testAccounts.ts";
import { sha, USERS, type Store } from "../database/index.ts";
import { dhakaNow } from "../lib/dates.ts";
import { Failure } from "../lib/errors.ts";
import { cookie, send } from "../lib/http.ts";
import type { ReaderConfig } from "../services/documents.ts";
import { sendMail, type MailConfig } from "../services/mail.ts";
import { markOverdue } from "../services/overdue.ts";
import { PARENT_COOKIE, parentScreen } from "../services/parents.ts";
import { medicinesFor, stateFor } from "../services/state.ts";

export interface ApiOptions {
  store: Store;
  reader: ReaderConfig;
  /** Shows sign-in codes on screen and offers the demo controls. Never on for real use. */
  demo: boolean;
  /** The site's address. Only its pages may use the API; https makes the cookie Secure. */
  publicUrl?: string | null;
  trustProxy?: boolean;
  mail?: MailConfig;
  /** Sign-in through Supabase Auth. Without it, passwords, codes and links are kept here. */
  supabase?: SupabaseConfig | null;
  /** Instead of `supabase`: a stand-in, for the tests. */
  auth?: AuthService | null;
  /**
   * Never on in production. Accounts at addresses that can't receive mail (such as @example.com or
   * @something.test) skip the emailed code, and their codes and links are shown instead of sent.
   */
  testInboxes?: boolean;
}

export const COOKIE = "sh_session";
export const MINUTE = 60_000;
/** NFR-15: staff are signed out after 30 minutes idle. Families stay for a week. */
const idleLimit = (role: Role) => (FAMILY_ROLES.includes(role) ? 7 * 24 * 60 * MINUTE : 30 * MINUTE);
export const LONGEST_SESSION = 7 * 24 * 60 * MINUTE;
/** FR-09: these roles confirm a password sign-in with a code sent to their email. */
export const SECOND_STEP: Role[] = ["owner", "carer", "desk", "lead", "admin"];

/** The demo day is fixed; its time of day follows the chosen morning-call situation. */
const CLOCK: Record<CheckState, string> = { received: "09:14", waiting: "08:20", missed: "09:46", unknown: "09:30" };

export function createApp({ store, reader, demo, publicUrl = null, trustProxy = false, mail = { brevoKey: "", from: "" }, supabase, auth: given, testInboxes = false }: ApiOptions) {
  const auth = given ?? (supabase?.url && supabase.anonKey && supabase.serviceKey ? supabaseAuth(supabase) : null);
  const secure = publicUrl?.startsWith("https://") ? "; Secure" : "";
  const parentCookie = (token: string, maxAge: number) => `${PARENT_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/${secure}; Max-Age=${maxAge}`;
  /** The parents' screen for this phone, or signedIn: false. */
  const parentAnswer = async (family: string | null) =>
    family ? { signedIn: true, screen: await parentScreen(store, family, await nowOf(family)) } : { signedIn: false, desk: await deskPhone() };
  const sessionCookie = (token: string, maxAge?: number) =>
    `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/${secure}${maxAge === undefined ? "" : `; Max-Age=${maxAge}`}`;
  /** In demo mode the time of day follows the open family's morning-call situation. */
  const nowOf = async (family: string | null) =>
    demo ? `${TODAY}T${CLOCK[family ? await store.setting<CheckState>(family, "check") : "received"]}` : dhakaNow();

  /** The family this person has open: the one they chose, if they may still open it, else their first. */
  async function openFamily(user: User | null, chosen: string | null) {
    if (!user) return null;
    const families = await store.familiesFor(user);
    return (families.find((f) => f.id === chosen) ?? families[0])?.id ?? null;
  }

  /** An active account, by email or username. */
  const accountOf = (contact: string) =>
    store.one<{ id: string; contact: string; role: Role; password_hash: string | null }>(
      "SELECT id, contact, role, password_hash FROM users WHERE (contact = ? OR lower(username) = ?) AND NOT disabled",
      contact,
      contact,
    );

  /** A new 6-digit code for this account, replacing any earlier one. It lasts 10 minutes. */
  async function makeCode(userId: string) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    await store.run(
      "INSERT INTO login_codes (user_id, code_hash, expires_at, attempts) VALUES (?,?,?,0) ON CONFLICT (user_id) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0",
      userId,
      sha(code),
      Date.now() + 10 * MINUTE,
    );
    return code;
  }

  /** With Supabase, which makes and checks the codes: this row only says a code was asked for, valid for 10 minutes. */
  const holdSupabaseCode = (userId: string) =>
    store.run(
      "INSERT INTO login_codes (user_id, code_hash, expires_at, attempts) VALUES (?,?,?,0) ON CONFLICT (user_id) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0",
      userId,
      IN_SUPABASE,
      Date.now() + 10 * MINUTE,
    );

  /** The account's Supabase user, linked the first time it is needed. */
  async function authIdOf(account: { id: string; contact: string }) {
    const row = await store.one<{ auth_id: string | null }>("SELECT auth_id FROM users WHERE id = ?", account.id);
    if (row?.auth_id) return row.auth_id;
    const id = await auth!.userFor(account.contact);
    await store.run("UPDATE users SET auth_id = ? WHERE id = ?", id, account.id);
    return id;
  }

  /** Sample and test accounts in demo mode: their codes and links are shown on screen, never emailed. */
  const sampleAccount = (id: string) => demo && USERS.some((u) => u.id === id);
  /** An account whose address can't receive mail, when the server is told to allow for them. */
  const cannotReceiveMail = (contact: string) => testInboxes && noInboxAddress(contact);
  /** Codes and links that are shown on screen and in the terminal, never emailed. */
  const shownNotSent = (account: { id: string; contact: string }) => sampleAccount(account.id) || cannotReceiveMail(account.contact);
  const noInbox = (what: string, account: { contact: string }, value: string) =>
    console.log(`[sign-in] ${account.contact} can't receive mail; ${what}: ${value}`);

  /** Whether the password is right. With Supabase, a password set before the move is checked here once, then kept there. */
  async function passwordRight(account: { id: string; contact: string; password_hash: string | null } | null | undefined, password: string) {
    if (!auth || !account) return checkPassword(password, account?.password_hash);
    await authIdOf(account);
    if (await auth.passwordOk(account.contact, password)) return true;
    if (!(await checkPassword(password, account.password_hash))) return false;
    await auth.setPassword(await authIdOf(account), password);
    await store.run("UPDATE users SET password_hash = ? WHERE id = ?", IN_SUPABASE, account.id);
    return true;
  }

  /** Supabase emails the code and link. Its own email service sends only a few an hour, so a refusal is said plainly. */
  async function emailSignIn(contact: string) {
    try {
      await auth!.send(contact);
    } catch (error) {
      console.error("[sign-in]", (error as Error).message);
      throw new Failure(503, "We couldn't send the email just now. Wait a few minutes and try again.");
    }
  }

  /** The address the person is using, for links in emails. checkSource has already checked the host. */
  const siteOf = (req: IncomingMessage) => publicUrl ?? `http://${req.headers.host ?? "localhost"}`;

  async function sessionUser(req: IncomingMessage): Promise<(User & { family: string | null; resetUntil: number | null }) | null> {
    const token = cookie(req, COOKIE);
    if (!token) return null;
    const row = await store.one<User & { seen_at: number; family_id: string | null; reset_until: number | null }>(
      "SELECT u.id, u.name, u.role, u.title, s.seen_at, s.family_id, s.reset_until FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND NOT u.disabled",
      sha(token),
    );
    if (!row) return null;
    if (Date.now() - row.seen_at > idleLimit(row.role)) {
      await store.run("DELETE FROM sessions WHERE token_hash = ?", sha(token));
      return null;
    }
    // Written at most once a minute, not on every request.
    if (Date.now() - row.seen_at > MINUTE) await store.run("UPDATE sessions SET seen_at = ? WHERE token_hash = ?", Date.now(), sha(token));
    return { id: row.id, name: row.name, role: row.role, title: row.title, family: row.family_id, resetUntil: row.reset_until };
  }

  /** `byLink`: for 15 minutes this session may set a new password without the old one. */
  async function signIn(req: IncomingMessage, res: ServerResponse, userId: string, byLink = false) {
    const old = cookie(req, COOKIE);
    if (old) await store.run("DELETE FROM sessions WHERE token_hash = ?", sha(old));
    const token = randomBytes(32).toString("base64url");
    await store.run(
      "INSERT INTO sessions (token_hash, user_id, created_at, seen_at, reset_until) VALUES (?,?,?,?,?)",
      sha(token),
      userId,
      Date.now(),
      Date.now(),
      byLink ? Date.now() + 15 * MINUTE : null,
    );
    const user = (await store.one<User>("SELECT id, name, role, title FROM users WHERE id = ?", userId))!;
    const family = await openFamily(user, null);
    await store.run("UPDATE sessions SET family_id = ? WHERE token_hash = ?", family, sha(token));
    const now = await nowOf(family);
    await store.audit(now, user.name, byLink ? "Signed in with an email link" : "Signed in");
    // Families keep the cookie for a week; staff get one that ends with the browser.
    const maxAge = FAMILY_ROLES.includes(user.role) ? idleLimit(user.role) / 1000 : undefined;
    send(res, 200, { user: { ...user }, state: await stateFor(store, user, family), now }, { "Set-Cookie": sessionCookie(token, maxAge) });
  }

  /** The public page behind a card: only what a neighbour or doctor needs, and only for a current card. */
  async function emergencyPage(token: string) {
    const card = /^[\w-]{22}$/.test(token) ? await store.findCard(token) : null;
    // Revoked and made-up codes get the same answer, which reveals nothing about anyone.
    if (!card) return { valid: false, desk: await deskPhone() };
    const { family, elder } = card;
    const profile = await store.profile(family);
    const { medicines: _medicines, ...person } = profile.elders[elder];
    // FR-33: every view is recorded and the family is told.
    const at = await nowOf(family);
    const place = "Opened in a web browser";
    await store.transaction(async () => {
      if (await store.one("SELECT 1 FROM card_views WHERE family_id = ? AND elder = ? AND at = ? AND place = ?", family, elder, at, place)) return;
      await store.run("INSERT INTO card_views (family_id, elder, at, place) VALUES (?,?,?,?)", family, elder, at, place);
      await store.audit(at, "Public", `Opened ${person.name}'s emergency page`, family);
    });
    return {
      valid: true,
      elder,
      person,
      emergency: profile.emergency,
      contacts: { family: profile.people.daughter, neighbour: profile.people.neighbour },
      desk: profile.people.desk.phone,
      medicines: (await medicinesFor(store, family, elder)).map((m) => ({ name: m.name, timing: m.timing })),
    };
  }

  /** The desk number for a page that has no family: the first family's, which is the service's. */
  async function deskPhone() {
    const first = await store.one<{ id: string }>("SELECT id FROM families ORDER BY n LIMIT 1");
    return first ? (await store.profile(first.id)).people.desk.phone : "";
  }

  /** FR-14: late care items are marked overdue, checked at most every 10 minutes. */
  let overdueChecked = 0;
  async function checkOverdue() {
    if (Date.now() - overdueChecked < 10 * MINUTE) return;
    overdueChecked = Date.now();
    await markOverdue(store, await nowOf(null), (to, subject, body) => void sendMail(mail, to, subject, body)).catch((error: Error) =>
      console.error("[overdue]", error.message),
    );
  }

  return {
    store,
    reader,
    demo,
    publicUrl,
    trustProxy,
    mail,
    auth,
    parentCookie,
    parentAnswer,
    sessionCookie,
    nowOf,
    openFamily,
    accountOf,
    makeCode,
    holdSupabaseCode,
    authIdOf,
    cannotReceiveMail,
    shownNotSent,
    noInbox,
    passwordRight,
    emailSignIn,
    siteOf,
    sessionUser,
    signIn,
    emergencyPage,
    checkOverdue,
  };
}

export type App = ReturnType<typeof createApp>;
