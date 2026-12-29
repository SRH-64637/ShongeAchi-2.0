/*
  POST /api/actions/<name>: finds the change in server/actions, checks the person's role and family,
  and makes it in one transaction.
*/
import { ACTIONS, OFFICE_ACTIONS } from "../../actions/index.ts";
import { Failure } from "../../lib/errors.ts";
import { sendMail } from "../../services/mail.ts";
import type { App } from "../app.ts";
import type { ApiRequest } from "../request.ts";

const PREFIX = "/actions/";

export async function runAction({ store, mail, nowOf, openFamily, siteOf }: App, r: ApiRequest) {
  const name = r.path.startsWith(PREFIX) ? r.path.slice(PREFIX.length) : "";

  // Office changes are to the service as a whole, not to the family open.
  if (Object.hasOwn(OFFICE_ACTIONS, name)) {
    const action = OFFICE_ACTIONS[name];
    const user = r.need(...action.roles);
    const now = await nowOf(r.family);
    const outbox: [string, string, string][] = [];
    const notify = (to: string, subject: string, body: string) => void outbox.push([to, subject, body]);
    await store.transaction(() => action.run({ store, user, now, notify, site: siteOf(r.req) }, r.input));
    // Emails go only once the change is saved.
    for (const [to, subject, body] of outbox) void sendMail(mail, to, subject, body);
    r.family = await openFamily(r.user, r.family);
    return r.fresh();
  }

  if (!Object.hasOwn(ACTIONS, name)) throw new Failure(404, "Not found.");
  const action = ACTIONS[name];
  const user = r.need(...action.roles);
  // ?family= acts for another family this person may open (a companion's other families),
  // without changing the one open on screen.
  const other = r.query.get("family");
  if (other && !(await store.canOpen(user, other))) throw new Failure(403, "Your account can't open that family.");
  const family = other || r.needFamily();
  const now = await nowOf(family);
  const profile = await store.profile(family);
  await store.transaction(() => action.run({ store, family, profile, user, now }, r.input));
  return r.fresh();
}
