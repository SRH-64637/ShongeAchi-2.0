/*
  The morning call (its times and pauses) and the emergency card.
*/
import { elderIds } from "../../src/data/elders.ts";
import type { CheckState, ElderId } from "../../src/data/types.ts";
import { cardVersionsFor, type Store } from "../database/index.ts";
import { today } from "../lib/dates.ts";
import { Failure } from "../lib/errors.ts";
import { date, oneOf, text } from "../lib/input.ts";
import { elderOf } from "./helpers.ts";
import type { Action } from "./types.ts";

const CHECKS: readonly CheckState[] = ["received", "waiting", "missed", "unknown"];

export const MORNING_CALL_ACTIONS: Record<string, Action> = {
  "checkin.save": {
    roles: ["owner", "member"],
    async run({ store, family, user, now }, input) {
      const deadline = text(input.deadline, 5);
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(deadline)) throw new Failure(400, "Choose a deadline time.");
      const grace = Number(oneOf(String(input.grace), ["15", "30", "45", "60"] as const));
      const days = Array.isArray(input.activeDays) && input.activeDays.length === 7 ? input.activeDays.map(Boolean) : null;
      if (!days) throw new Failure(400, "The request could not be understood.");
      await store.set(family, "deadline", deadline);
      await store.set(family, "grace", grace);
      await store.set(family, "activeDays", days);
      await store.audit(now, user.name, "Changed the morning call times", family);
    },
  },
  "pause.add": {
    roles: ["owner", "member"],
    async run({ store, family, now }, input) {
      const from = date(input.from, "Choose both dates.");
      const to = date(input.to, "Choose both dates.");
      if (from < today(now)) throw new Failure(400, "A pause can't start in the past.");
      if (to < from) throw new Failure(400, "The end date is before the start date.");
      await store.run("INSERT INTO pauses (family_id, from_date, to_date, reason) VALUES (?,?,?,?)", family, from, to, text(input.reason, 120) || "Travel");
    },
  },
  "pause.remove": {
    roles: ["owner", "member"],
    async run({ store, family, now }, input) {
      await store.run("DELETE FROM pauses WHERE family_id = ? AND id = ? AND to_date >= ?", family, Number(input.id) || 0, today(now));
    },
  },
  "card.replace": {
    roles: ["owner"],
    async run({ store, family, profile, user, now }, input) {
      const elder = elderOf(input.elder, profile);
      const versions = cardVersionsFor(elderIds(profile.elders), await store.setting<Record<ElderId, number>>(family, "cardVersion"));
      await store.set(family, "cardVersion", { ...versions, [elder]: versions[elder] + 1 });
      await store.registerCard(family, elder, versions[elder] + 1);
      await store.run("DELETE FROM card_views WHERE family_id = ? AND elder = ?", family, elder);
      await store.audit(now, user.name, `Replaced ${profile.elders[elder].name}'s emergency card`, family);
    },
  },
};

/** Changes the morning-call situation. Only offered in demo mode. */
export async function setDemoCheck(store: Store, family: string, value: unknown) {
  await store.set(family, "check", oneOf(value, CHECKS));
  await store.run("DELETE FROM desk_steps WHERE family_id = ?", family);
  await store.run("DELETE FROM desk_closed WHERE family_id = ?", family);
}
