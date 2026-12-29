/*
  Your own account: password, name and username, which family is open, and a companion's location while on duty.
*/
import { hashPassword, IN_SUPABASE, weakPassword } from "../../auth/passwords.ts";
import { sha } from "../../database/index.ts";
import { Failure } from "../../lib/errors.ts";
import { cookie, limit } from "../../lib/http.ts";
import { text } from "../../lib/input.ts";
import { shareLocation, stopSharing } from "../../services/locations.ts";
import { COOKIE, type App } from "../app.ts";
import type { Routes } from "../request.ts";

export function accountRoutes({ store, auth, nowOf, authIdOf, passwordRight }: App): Routes {
  return {
    "/account/password": async (r) => {
      const { req, input, need, fresh } = r;
      const who = need();
      limit(`account:${who.id}`, 10);
      const account = (await store.one<{ contact: string; password_hash: string | null }>("SELECT contact, password_hash FROM users WHERE id = ?", who.id))!;
      const next = typeof input.next === "string" ? input.next : "";
      const weak = weakPassword(next, account.contact);
      if (weak) throw new Failure(400, weak);
      // Signed in by a link in the last 15 minutes ("forgot my password"), or no password yet: the old one is not asked for.
      const resetting = (r.session?.resetUntil ?? 0) > Date.now() || !account.password_hash;
      if (!resetting && !(await passwordRight({ id: who.id, ...account }, typeof input.current === "string" ? input.current : "")))
        throw new Failure(401, "Your current password is not right.");
      if (auth) await auth.setPassword(await authIdOf({ id: who.id, contact: account.contact }), next);
      const hash = auth ? IN_SUPABASE : await hashPassword(next);
      await store.transaction(async () => {
        await store.run("UPDATE users SET password_hash = ? WHERE id = ?", hash, who.id);
        // Every other session of this account is signed out.
        await store.run("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?", who.id, sha(cookie(req, COOKIE)!));
        await store.run("UPDATE sessions SET reset_until = NULL WHERE token_hash = ?", sha(cookie(req, COOKIE)!));
        await store.audit(await nowOf(r.family), who.name, "Changed their password");
      });
      return fresh();
    },

    "/account/update": async (r) => {
      const { input, need, fresh } = r;
      const who = need();
      const name = text(input.name, 80, "Enter your full name.");
      if (name.length < 2) throw new Failure(400, "Enter your full name.");
      const username = text(input.username, 30, "Choose a username.").toLowerCase();
      if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username)) throw new Failure(400, "A username has 3 to 30 letters, numbers, dots, dashes or underscores.");
      await store.transaction(async () => {
        if (await store.one("SELECT 1 FROM users WHERE lower(username) = ? AND id <> ?", username, who.id))
          throw new Failure(409, "That username is taken. Choose another.");
        if (await store.one("SELECT 1 FROM users WHERE contact = ? AND id <> ?", username, who.id))
          throw new Failure(409, "That username is taken. Choose another.");
        await store.run("UPDATE users SET name = ?, username = ? WHERE id = ?", name, username, who.id);
        await store.audit(await nowOf(r.family), name, who.name === name ? "Changed their username" : `Changed their name from ${who.name}`);
      });
      r.user = { ...who, name };
      return fresh();
    },

    "/family/select": async (r) => {
      const { req, input, need, fresh } = r;
      const who = need();
      const id = text(input.id, 60, "Choose a family.");
      if (!(await store.canOpen(who, id))) throw new Failure(403, "Your account can't open that family.");
      await store.run("UPDATE sessions SET family_id = ? WHERE token_hash = ?", id, sha(cookie(req, COOKIE)!));
      r.family = id;
      return fresh();
    },

    // A companion on duty shares where they are; turning it off deletes it.
    "/location": async (r) => {
      const { input, need, fresh } = r;
      const who = need("carer");
      limit(`location:${who.id}`, 10);
      await shareLocation(store, who.id, input, await nowOf(r.family));
      return fresh();
    },

    "/location/stop": async (r) => {
      const { need, fresh } = r;
      const who = need("carer");
      await stopSharing(store, who.id);
      await store.audit(await nowOf(r.family), who.name, "Stopped sharing their location");
      return fresh();
    },
  };
}
