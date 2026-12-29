/*
  What a family starts with, and the defaults for anyone whose own setting is missing.
*/
import type { Role } from "../../src/data/rules.ts";
import type { ElderId } from "../../src/data/types.ts";

/** Staff who work with every family, one at a time. */
export const ALL_FAMILIES_ROLES: Role[] = ["desk", "lead", "admin"];

/** A person's spending limit until the owner sets one (FR-37), in taka. */
export const DEFAULT_LIMIT = 2000;

/** Each of the family's people's spending limit, with the default for anyone not set yet. */
export const limitsFor = (ids: ElderId[], limits: Record<ElderId, number> | undefined) =>
  Object.fromEntries(ids.map((id) => [id, limits?.[id] ?? DEFAULT_LIMIT])) as Record<ElderId, number>;

/** Each person's emergency card version; a card not replaced yet is version 1. */
export const cardVersionsFor = (ids: ElderId[], versions: Record<ElderId, number> | undefined) =>
  Object.fromEntries(ids.map((id) => [id, versions?.[id] ?? 1])) as Record<ElderId, number>;

/** What a new family starts with. */
export const DEFAULT_SETTINGS = {
  check: "unknown",
  limits: { amma: 2000, abba: 2000 },
  cardVersion: { amma: 1, abba: 1 },
  deadline: "09:00",
  grace: 30,
  activeDays: [true, true, true, true, true, true, true],
  plan: "pashe",
  nextPlan: null,
  cycle: "monthly",
  pausedFrom: null,
  cancelled: false,
  channels: { whatsapp: true, sms: true, email: false },
};
