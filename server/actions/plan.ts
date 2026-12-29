/*
  The family's plan: changing, pausing, cancelling and how often it is paid.
*/
import { PLANS, renewalAfter } from "../../src/data/plans.ts";
import { today } from "../lib/dates.ts";
import { Failure } from "../lib/errors.ts";
import { oneOf } from "../lib/input.ts";
import { requireNotCancelled } from "./helpers.ts";
import type { Action } from "./types.ts";

/** The first day of next month, when a plan period renews. */
const renewal = (now: string) => renewalAfter(today(now));

export const PLAN_ACTIONS: Record<string, Action> = {
  "plan.change": {
    roles: ["owner"],
    async run({ store, family, user, now }, input) {
      await requireNotCancelled(store, family);
      const next = PLANS.find((p) => p.id === input.plan);
      const plan = await store.setting<string>(family, "plan");
      const current = PLANS.find((p) => p.id === plan)!;
      if (!next || next.id === current.id) throw new Failure(400, "The request could not be understood.");
      // BR-03: upgrades apply at once, downgrades at renewal.
      if (next.price > current.price) {
        await store.set(family, "plan", next.id);
        await store.set(family, "nextPlan", null);
      } else await store.set(family, "nextPlan", next.id);
      await store.audit(now, user.name, `Chose the ${next.name} plan`, family);
    },
  },
  "plan.stay": {
    roles: ["owner"],
    async run({ store, family }) {
      await store.set(family, "nextPlan", null);
    },
  },
  "plan.cycle": {
    roles: ["owner"],
    async run({ store, family }, input) {
      await store.set(family, "cycle", oneOf(input.cycle, ["monthly", "quarterly", "yearly"] as const));
    },
  },
  "plan.pause": {
    roles: ["owner"],
    async run({ store, family, user, now }) {
      await requireNotCancelled(store, family);
      await store.set(family, "pausedFrom", renewal(now));
      await store.audit(now, user.name, "Paused the plan from the next renewal", family);
    },
  },
  "plan.cancel": {
    roles: ["owner"],
    async run({ store, family, user, now }) {
      await store.set(family, "cancelled", true);
      await store.set(family, "nextPlan", null);
      await store.set(family, "pausedFrom", null);
      await store.audit(now, user.name, "Cancelled the plan", family);
    },
  },
  "plan.resume": {
    roles: ["owner"],
    async run({ store, family, user, now }) {
      await store.set(family, "cancelled", false);
      await store.set(family, "pausedFrom", null);
      await store.audit(now, user.name, "Kept the plan running", family);
    },
  },
};
