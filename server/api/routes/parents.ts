/*
  The parents' screen: a phone signs in with the family's code, or out.
*/
import { Failure } from "../../lib/errors.ts";
import { cookie, limit, send } from "../../lib/http.ts";
import { checkWrongCodes, noteWrongCode, PARENT_COOKIE, PARENT_IDLE, parentSignIn, parentSignOut, readCode } from "../../services/parents.ts";
import type { App } from "../app.ts";
import type { Routes } from "../request.ts";

export function parentRoutes({ store, parentCookie, parentAnswer, nowOf }: App): Routes {
  return {
    "/parent/signin": async ({ res, from, input }) => {
      // Few tries: a code is short, so guessing must be slow.
      limit(`parent:${from}`, 5);
      checkWrongCodes(from);
      const signed = await parentSignIn(store, readCode(input.code));
      if (!signed) {
        noteWrongCode(from);
        throw new Failure(400, "That code didn't match. Check it with your family.");
      }
      await store.audit(await nowOf(signed.family), "Parents' phone", "Signed in to the parents' screen with the family code", signed.family);
      return send(res, 200, await parentAnswer(signed.family), { "Set-Cookie": parentCookie(signed.token, PARENT_IDLE / 1000) });
    },

    "/parent/signout": async ({ req, res }) => {
      await parentSignOut(store, cookie(req, PARENT_COOKIE));
      return send(res, 200, await parentAnswer(null), { "Set-Cookie": parentCookie("", 0) });
    },
  };
}
