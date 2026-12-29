/*
  The desk operator's cases: what was done, and how each one ended.
*/
import { Failure } from "../lib/errors.ts";
import { text } from "../lib/input.ts";
import type { Action } from "./types.ts";

export const DESK_ACTIONS: Record<string, Action> = {
  "desk.record": {
    roles: ["desk"],
    async run({ store, family, user, now }, input) {
      const caseId = text(input.caseId, 60, "The request could not be understood.");
      if (await store.one("SELECT 1 FROM desk_closed WHERE family_id = ? AND case_id = ?", family, caseId))
        throw new Failure(409, "That case is already closed.");
      const what = text(input.text, 300, "Write what happened first.");
      await store.run("INSERT INTO desk_steps (family_id, case_id, text) VALUES (?,?,?)", family, caseId, what);
      await store.audit(now, user.name, `Desk case ${caseId}: ${what}`, family);
    },
  },
  "desk.close": {
    roles: ["desk"],
    async run({ store, family, user, now }, input) {
      const caseId = text(input.caseId, 60, "The request could not be understood.");
      const outcome = text(input.outcome, 200, "Choose what happened");
      if (await store.one("SELECT 1 FROM desk_closed WHERE family_id = ? AND case_id = ?", family, caseId))
        throw new Failure(409, "That case is already closed.");
      await store.run("INSERT INTO desk_closed (family_id, case_id, outcome) VALUES (?,?,?)", family, caseId, outcome);
      await store.audit(now, user.name, `Closed desk case ${caseId}: ${outcome}`, family);
    },
  },
};
