/*
  Signing in and out: a password with an emailed code, a code alone, a link, and the demo's one-click sign-in.
*/
import { randomBytes, timingSafeEqual } from "node:crypto";
import { IN_SUPABASE } from "../../auth/passwords.ts";
import { skipsCode } from "../../auth/testAccounts.ts";
import { sha, USERS } from "../../database/index.ts";
import { Failure } from "../../lib/errors.ts";
import { cookie, limit, send } from "../../lib/http.ts";
import { oneOf, text } from "../../lib/input.ts";
import { canMail, sendSignInCode, sendSignInLink } from "../../services/mail.ts";
import { stateFor } from "../../services/state.ts";
import { COOKIE, MINUTE, SECOND_STEP, type App } from "../app.ts";
import type { Routes } from "../request.ts";

export function authRoutes({ store, demo, mail, auth, sessionCookie, nowOf, accountOf, makeCode, holdSupabaseCode, authIdOf, cannotReceiveMail, shownNotSent, noInbox, passwordRight, emailSignIn, siteOf, signIn }: App): Routes {
  return {
    "/auth/password": async ({ req, res, from, input }) => {
      limit(`password:${from}`, 20);
      const contact = text(input.contact, 120, "Enter your email or username.").toLowerCase();
      // Not trimmed: spaces can be part of a password.
      const password = typeof input.password === "string" ? input.password.slice(0, 200) : "";
      if (!password) throw new Failure(400, "Enter your password.");
      limit(`password:${contact}`, 5);
      const account = await accountOf(contact);
      // Checked even when there is no account, so the answer takes as long either way.
      const right = await passwordRight(account, password);
      if (!account || !right) throw new Failure(401, "That email, username or password is not right.");
      if (!SECOND_STEP.includes(account.role) || skipsCode(account.id) || cannotReceiveMail(account.contact)) return signIn(req, res, account.id);
      // FR-09: owners and staff also type a code sent to their email.
      if (auth) {
        await holdSupabaseCode(account.id);
        if (shownNotSent(account)) return send(res, 200, { second: true, demoCode: (await auth.make(account.contact)).code });
        await emailSignIn(account.contact);
        return send(res, 200, { second: true });
      }
      const code = await makeCode(account.id);
      if (canMail(mail)) void sendSignInCode(mail, account.contact, code);
      else console.log(`[sign-in] code for ${account.contact}: ${code}`);
      return send(res, 200, { second: true, demoCode: demo ? code : undefined });
    },

    "/auth/verify": async ({ req, res, from, input }) => {
      limit(`verify:${from}`, 20);
      const contact = text(input.contact, 120).toLowerCase();
      const code = text(input.code, 10);
      const wrong = new Failure(401, "That code is not right, or it has expired.");
      if (auth) {
        const row = await store.one<{ user_id: string; contact: string; code_hash: string; expires_at: number; attempts: number }>(
          "SELECT c.user_id, u.contact, c.code_hash, c.expires_at, c.attempts FROM login_codes c JOIN users u ON u.id = c.user_id WHERE (u.contact = ? OR lower(u.username) = ?) AND NOT u.disabled",
          contact,
          contact,
        );
        if (!row || row.code_hash !== IN_SUPABASE || row.expires_at < Date.now() || row.attempts >= 5) throw wrong;
        if ((await auth.checkCode(row.contact, code)) !== row.contact.toLowerCase()) {
          await store.run("UPDATE login_codes SET attempts = attempts + 1 WHERE user_id = ?", row.user_id);
          throw wrong;
        }
        await store.run("DELETE FROM login_codes WHERE user_id = ?", row.user_id);
        return signIn(req, res, row.user_id, input.reset === true);
      }
      const userId = await store.transaction(async () => {
        const row = await store.one<{ user_id: string; code_hash: string; expires_at: number; attempts: number }>(
          "SELECT c.* FROM login_codes c JOIN users u ON u.id = c.user_id WHERE (u.contact = ? OR lower(u.username) = ?) AND NOT u.disabled FOR UPDATE OF c",
          contact,
          contact,
        );
        if (!row || row.expires_at < Date.now() || row.attempts >= 5) return null;
        const given = Buffer.from(sha(code));
        if (!timingSafeEqual(given, Buffer.from(row.code_hash))) {
          await store.run("UPDATE login_codes SET attempts = attempts + 1 WHERE user_id = ?", row.user_id);
          return null;
        }
        await store.run("DELETE FROM login_codes WHERE user_id = ?", row.user_id);
        return row.user_id;
      });
      if (!userId) throw wrong;
      // "Email me a code" (no password typed): for 15 minutes a new password may be set without the old one.
      return signIn(req, res, userId, input.reset === true);
    },

    // Sign in with only a code sent to the email: no password and no link. The code is typed on the sign-in page.
    "/auth/code": async ({ res, from, input }) => {
      limit(`code:${from}`, 10);
      const contact = text(input.contact, 120, "Enter your email or username.").toLowerCase();
      limit(`code:${contact}`, 3);
      const account = await accountOf(contact);
      let demoCode: string | undefined;
      if (account && auth) {
        await authIdOf(account);
        await holdSupabaseCode(account.id);
        if (shownNotSent(account)) demoCode = (await auth.make(account.contact)).code;
        else await emailSignIn(account.contact);
        if (cannotReceiveMail(account.contact)) noInbox("code", account, demoCode!);
      } else if (account) {
        const code = await makeCode(account.id);
        if (cannotReceiveMail(account.contact)) noInbox("code", account, code);
        else if (canMail(mail)) void sendSignInCode(mail, account.contact, code);
        else console.log(`[sign-in] code for ${account.contact}: ${code}`);
        if (demo || cannotReceiveMail(account.contact)) demoCode = code;
      }
      // The same answer either way, so nobody can find out who has an account.
      return send(res, 200, { sent: true, demoCode });
    },

    "/auth/link": async ({ req, res, from, input }) => {
      limit(`link:${from}`, 10);
      const contact = text(input.contact, 120, "Enter your email or username.").toLowerCase();
      limit(`link:${contact}`, 3);
      const account = await accountOf(contact);
      let demoLink: string | undefined;
      if (account && auth) {
        await authIdOf(account);
        if (shownNotSent(account)) demoLink = `${siteOf(req)}/#/signin/link/${(await auth.make(account.contact)).tokenHash}`;
        else await emailSignIn(account.contact);
        if (cannotReceiveMail(account.contact)) noInbox("link", account, demoLink!);
      } else if (account) {
        const token = randomBytes(32).toString("base64url");
        await store.run("INSERT INTO login_links (token_hash, user_id, expires_at) VALUES (?,?,?)", sha(token), account.id, Date.now() + 15 * MINUTE);
        const link = `${siteOf(req)}/#/signin/link/${token}`;
        if (demo || cannotReceiveMail(account.contact)) demoLink = link;
        // Not awaited, so the answer takes as long whether or not there is an account.
        if (cannotReceiveMail(account.contact)) noInbox("link", account, link);
        else void sendSignInLink(mail, account.contact, link);
      }
      // The same answer either way, so nobody can find out who has an account.
      return send(res, 200, { sent: true, demoLink });
    },

    "/auth/link/verify": async ({ req, res, from, input }) => {
      limit(`link-verify:${from}`, 20);
      const token = text(input.token, 64);
      if (auth) {
        const email = await auth.checkLink(token);
        const account = email ? await accountOf(email) : null;
        if (!account) throw new Failure(401, "That sign-in link has been used or has expired. Ask for a new one.");
        return signIn(req, res, account.id, true);
      }
      const userId = await store.transaction(async () => {
        const row = await store.one<{ user_id: string; expires_at: number }>(
          "SELECT l.user_id, l.expires_at FROM login_links l JOIN users u ON u.id = l.user_id WHERE l.token_hash = ? AND NOT u.disabled FOR UPDATE OF l",
          sha(token),
        );
        // A link works once.
        if (row) await store.run("DELETE FROM login_links WHERE token_hash = ?", sha(token));
        return row && row.expires_at >= Date.now() ? row.user_id : null;
      });
      if (!userId) throw new Failure(401, "That sign-in link has been used or has expired. Ask for a new one.");
      return signIn(req, res, userId, true);
    },

    // A link that went through Supabase's own page comes back with an access token.
    "/auth/supabase": async ({ req, res, from, input }) => {
      limit(`link-verify:${from}`, 20);
      if (!auth) throw new Failure(404, "Not found.");
      const email = await auth.checkAccessToken(text(input.accessToken, 4000, "No sign-in token."));
      const account = email ? await accountOf(email) : null;
      if (!account) throw new Failure(401, "That sign-in link has been used or has expired. Ask for a new one.");
      return signIn(req, res, account.id, true);
    },

    "/auth/demo": async ({ req, res, input }) => {
      if (!demo) throw new Failure(404, "Not found.");
      return signIn(
        req,
        res,
        oneOf(
          input.user,
          USERS.map((u) => u.id),
        ),
      );
    },

    "/auth/logout": async ({ req, res }) => {
      const token = cookie(req, COOKIE);
      if (token) await store.run("DELETE FROM sessions WHERE token_hash = ?", sha(token));
      return send(res, 200, { user: null, state: await stateFor(store, null, null), now: await nowOf(null), demo }, { "Set-Cookie": sessionCookie("", 0) });
    },
  };
}
