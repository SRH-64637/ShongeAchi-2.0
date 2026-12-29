/*
  Every GET address: the screens' state, public pages, stored files and downloads.
*/
import type { ElderId } from "../../../src/data/types.ts";
import { documentFile } from "../../actions/health.ts";
import { Failure } from "../../lib/errors.ts";
import { cookie, limit, send, sendFile } from "../../lib/http.ts";
import { auditLog } from "../../services/audit.ts";
import { idPhotoFile } from "../../services/idPhotos.ts";
import { mediaFile } from "../../services/media.ts";
import { PARENT_COOKIE, parentFamily } from "../../services/parents.ts";
import { openTimes } from "../../services/recruitment.ts";
import { stateFor } from "../../services/state.ts";
import type { App } from "../app.ts";
import type { Route, Routes } from "../request.ts";

export function readRoutes({ store, demo, nowOf, parentAnswer }: App): Routes {
  return {
    "/state": ({ fresh }) => fresh(),

    "/apply/times": async ({ res, from }) => {
      limit(`times:${from}`, 30);
      return send(res, 200, { times: await openTimes(store, await nowOf(null)) });
    },

    "/parent": async ({ req, res }) => send(res, 200, await parentAnswer(await parentFamily(store, cookie(req, PARENT_COOKIE)))),

    "/audit": async ({ res, need }) => {
      need("admin");
      return send(res, 200, { entries: await auditLog(store) });
    },

    "/export": async ({ res, need, needFamily }) => {
      const who = need("owner");
      const open = needFamily();
      const state = await stateFor(store, who, open);
      await store.audit(await nowOf(open), who.name, "Downloaded the family's data", open);
      return send(res, 200, { sample: demo, careItems: state.items, ledger: state.ledger, questions: state.questions, medicines: state.medicines });
    },

    // The link on a card, for the demo controls only.
    "/demo/card": async ({ res, needFamily }) => {
      if (!demo) throw new Failure(404, "Not found.");
      const open = needFamily();
      const first = Object.keys((await store.profile(open)).elders)[0];
      const versions = await store.setting<Record<ElderId, number>>(open, "cardVersion");
      return send(res, 200, { token: store.cardToken(open, first, versions?.[first] ?? 1) });
    },
  };
}

/** Addresses with a code or number in them. */
export function fileRoutes({ store, nowOf, emergencyPage }: App): [RegExp, (id: string) => Route][] {
  return [
    [
      /^\/card\/(.*)$/,
      (token) =>
        async ({ res, from }) => {
          limit(`card:${from}`, 30);
          res.setHeader("X-Robots-Tag", "noindex");
          send(res, 200, await emergencyPage(token));
        },
    ],
    [
      /^\/documents\/(\d+)\/file$/,
      (id) =>
        async ({ res, need, needFamily }) => {
          const who = need("owner", "member", "carer", "lead");
          const open = needFamily();
          const { body, mime } = await documentFile(store, open, Number(id));
          await store.audit(await nowOf(open), who.name, "Opened a health document", open);
          res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline" });
          res.end(body);
        },
    ],
    [
      /^\/media\/(m-[a-f0-9-]{1,20})$/,
      (id) =>
        async ({ res, query, family, need }) => sendFile(res, await mediaFile(store, need(), id, await nowOf(family)), query.has("download")),
    ],
    [
      /^\/id-photo\/(i-[a-f0-9-]{1,20})$/,
      (id) =>
        async ({ res, need }) => sendFile(res, await idPhotoFile(store, need("admin"), id, await nowOf(null))),
    ],
  ];
}
