/*
  One request, as the routes see it: who is asking, which family they have open, and what they sent.
*/
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Role } from "../../src/data/rules.ts";
import type { Input, User } from "../actions/types.ts";
import { Failure } from "../lib/errors.ts";
import { clientIp, send } from "../lib/http.ts";
import { stateFor } from "../services/state.ts";
import type { App } from "./app.ts";

export interface ApiRequest {
  req: IncomingMessage;
  res: ServerResponse;
  /** The address after /api, such as "/auth/password". */
  path: string;
  query: URLSearchParams;
  /** The caller's address, for rate limits. */
  from: string;
  session: Awaited<ReturnType<App["sessionUser"]>>;
  user: User | null;
  /** The family this person has open. */
  family: string | null;
  /** What was sent. Empty until the body has been read. */
  input: Input;
  /** The signed-in person, if they have one of these roles (any role when none is given); otherwise refuses. */
  need: (...roles: Role[]) => User;
  /** The open family, or refuses. */
  needFamily: () => string;
  /** Answers with everything this person may see, read again after a change. */
  fresh: () => Promise<void>;
}

/** Answers one address. The keys of `Routes` are the addresses after /api. */
export type Route = (request: ApiRequest) => Promise<void> | void;
export type Routes = Record<string, Route>;

export async function readRequest(app: App, req: IncomingMessage, res: ServerResponse, path: string, query: URLSearchParams): Promise<ApiRequest> {
  const session = await app.sessionUser(req);
  const user = session && { id: session.id, name: session.name, role: session.role, title: session.title };
  const request: ApiRequest = {
    req,
    res,
    path,
    query,
    from: clientIp(req, app.trustProxy),
    session,
    user,
    family: await app.openFamily(user, session?.family ?? null),
    input: {},
    need(...roles) {
      if (!request.user) throw new Failure(401, "Please sign in.");
      if (roles.length && !roles.includes(request.user.role)) throw new Failure(403, "Your account is not allowed to do this.");
      return request.user;
    },
    needFamily() {
      if (!request.family) throw new Failure(409, "No family is open. Choose a family first.");
      return request.family;
    },
    async fresh() {
      const { user, family } = request;
      send(res, 200, { user, state: await stateFor(app.store, user, family), now: await app.nowOf(family), demo: app.demo });
    },
  };
  return request;
}
