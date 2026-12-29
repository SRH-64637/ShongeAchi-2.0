/*
  The HTTP API. Used three ways: by `npm start`, and inside Vite's dev and preview servers.

  GET  /api/state                     what this person may see of the family they have open
  POST /api/family/select             open another family this person may open
  POST /api/actions/<name>            make a change (see server/actions); ?family=<id> for another of your families
  POST /api/auth/password            sign in with email or username and password; owners and
                                      staff then get a 6-digit code by email (FR-09)
  POST /api/auth/verify               the code from the email (6 digits; with Supabase Auth, as many as it sends)
  POST /api/auth/supabase             a link that came back through Supabase's own page, with its access token
  POST /api/auth/code, /auth/verify   passwordless: a code by email, typed on the sign-in page
  POST /api/auth/link, link/verify    (older) a one-time sign-in link by email
  POST /api/account/password, update  your own password, name and username
  POST /api/location, location/stop   a companion on duty shares where they are, or stops
  POST /api/auth/logout               sign out
  GET  /api/parent                    the parents' screen, for a phone signed in with the family's code
  POST /api/parent/signin, /signout   a parent's phone signs in with the 6-digit code, or out
  GET  /api/card/<token>              public emergency page, logged
  POST /api/leads                     public joining request
  GET  /api/apply/times, POST /apply  public: free interview times, and applying to be a companion
  POST /api/book                      public: book care, making the family's account (then signed in)
  GET  /api/documents/<id>/file       an uploaded file
  GET  /api/media/<id>                a voice note or receipt photo (?download for a file)
  GET  /api/id-photo/<id>             a photo of an ID card, for the office only
  GET  /api/export                    the family's data
  POST /api/read-document             read a prescription or receipt (services/documents.ts)
  Demo mode only:
  POST /api/auth/demo                 sign in as a sample person
  POST /api/demo/check, demo/reset    demo-mode controls

  How a request is answered: createApi finds the address in one of the files in routes/, request.ts
  works out who is asking, and the route answers or throws a Failure.
*/
import type { IncomingMessage, ServerResponse } from "node:http";
import { Failure } from "../lib/errors.ts";
import { checkSource, limit, readJson, send } from "../lib/http.ts";
import { readDocument } from "../services/documents.ts";
import { createApp, type ApiOptions } from "./app.ts";
import { readRequest, type Routes } from "./request.ts";
import { accountRoutes } from "./routes/account.ts";
import { runAction } from "./routes/actions.ts";
import { authRoutes } from "./routes/auth.ts";
import { demoRoutes } from "./routes/demo.ts";
import { parentRoutes } from "./routes/parents.ts";
import { publicRoutes } from "./routes/public.ts";
import { fileRoutes, readRoutes } from "./routes/reads.ts";

export { LONGEST_SESSION, type ApiOptions } from "./app.ts";

const MB = 1024 * 1024;
/** These carry documents, receipt photos, ID photos and voice notes as base64 inside the JSON. */
const WITH_FILES = ["/actions/document.add", "/actions/expense.add", "/actions/visit.save", "/book", "/apply"];

export function createApi(options: ApiOptions) {
  const app = createApp(options);
  const gets = readRoutes(app);
  const files = fileRoutes(app);
  const posts: Routes = {
    ...authRoutes(app),
    ...accountRoutes(app),
    ...parentRoutes(app),
    ...publicRoutes(app),
    ...demoRoutes(app),
  };

  async function answer(req: IncomingMessage, res: ServerResponse, path: string, query: URLSearchParams) {
    checkSource(req, app.publicUrl);
    await app.checkOverdue();
    const request = await readRequest(app, req, res, path, query);

    if (req.method === "GET") {
      if (Object.hasOwn(gets, path)) return gets[path](request);
      for (const [pattern, route] of files) {
        const match = pattern.exec(path);
        if (match) return route(match[1])(request);
      }
      throw new Failure(404, "Not found.");
    }
    if (req.method !== "POST") throw new Failure(405, "Not allowed.");

    // Who is asking is checked before a large photo is read.
    if (path === "/read-document") {
      const who = request.need("owner", "member", "carer");
      limit(`read:${who.id}`, 10);
      return send(res, 200, await readDocument(app.reader, await readJson(req, 9 * MB)));
    }

    request.input = await readJson(req, WITH_FILES.includes(path) ? 9 * MB : MB);
    return Object.hasOwn(posts, path) ? posts[path](request) : runAction(app, request);
  }

  /** Connect-style middleware: anything outside /api is passed on. */
  return function api(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (!url.pathname.startsWith("/api/")) return next();
    answer(req, res, url.pathname.slice(4), url.searchParams).catch((error: unknown) => {
      if (res.headersSent) return res.end();
      if (error instanceof Failure) return send(res, error.status, { error: error.message });
      // Never log request bodies: they can hold health details (NFR-16).
      console.error("[api]", (error as Error).message);
      send(res, 500, { error: "Something went wrong on the server." });
    });
  };
}
