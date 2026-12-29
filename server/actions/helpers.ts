/*
  What several actions need: finding an item, moving it along, and reading parts of what was sent.
*/
import { elderIds } from "../../src/data/elders.ts";
import { TRANSITIONS } from "../../src/data/rules.ts";
import type { CareItem, ElderId, FamilyProfile, ItemState, Receipt } from "../../src/data/types.ts";
import { limitsFor, type Store } from "../database/index.ts";
import { today } from "../lib/dates.ts";
import { Failure } from "../lib/errors.ts";
import { oneOf, rows, text } from "../lib/input.ts";
import { itemById } from "../services/state.ts";
import type { Context, Input } from "./types.ts";

export const KINDS = ["medicine", "test", "appointment", "home", "repair", "errand"] as const;

/** One of this family's people, by id. */
export const elderOf = (v: unknown, profile: FamilyProfile): ElderId => oneOf(v, elderIds(profile.elders));
export const total = (item: CareItem) => item.vendorCost + item.fee;

export async function findItem(store: Store, family: string, id: unknown) {
  const item = await itemById(store, family, text(id, 80));
  if (!item) throw new Failure(404, "We can't find that item");
  return item;
}

/** Moves an item along, only by the changes the state machine allows (FR-11). */
export async function move({ store, family, profile, user, now }: Context, item: CareItem, to: ItemState, what: string, extra: Partial<CareItem> = {}) {
  if (!TRANSITIONS[item.state].includes(to)) throw new Failure(409, "That item has already moved on. Refresh and try again.");
  const next: CareItem = { ...item, ...extra, state: to };
  await store.saveItem(family, next);
  await store.addHistory(family, item.id, now, user.name, what);
  await store.audit(now, user.name, `${item.title}: ${what}`, family);
  // Money is written to the ledger when it is spent, not when it is approved.
  if (to === "paid" && total(next) > 0 && !(await store.one("SELECT 1 FROM ledger WHERE family_id = ? AND id = ?", family, `l-${item.id}`))) {
    const limits = limitsFor(elderIds(profile.elders), await store.setting<Record<ElderId, number>>(family, "limits"));
    await store.addLedger(family, {
      id: `l-${item.id}`,
      date: today(now),
      what: next.title,
      elder: next.elder,
      vendorCost: next.vendorCost,
      fee: next.fee,
      approvedBy: total(next) > limits[next.elder] ? profile.family.owner : "Within limit",
      noReceipt: "No receipt attached yet.",
    });
  }
}

export async function requireNotCancelled(store: Store, family: string) {
  if (await store.setting<boolean>(family, "cancelled")) throw new Failure(409, "The plan is cancelled. Keep it running first.");
}

/** A transcribed receipt sent with an expense: kept only if every part is sensible. */
export function receiptOf(value: unknown, paid: number): Receipt | undefined {
  if (!value || typeof value !== "object") return undefined;
  const r = value as Input;
  const lines = rows(r.lines)
    .map((l) => ({ label: text(l.label, 80), amount: Math.round(Number(l.amount)) || 0 }))
    .filter((l) => l.label && l.amount);
  // The family must see lines that add up to what was paid.
  const gap = paid - lines.reduce((sum, l) => sum + l.amount, 0);
  if (gap) lines.push({ label: lines.length ? "Not in the lines read (discount, tax or other)" : "Amount paid", amount: gap });
  const at = text(r.at, 10);
  return {
    vendor: text(r.vendor, 80) || "Vendor name not read",
    number: text(r.number, 40),
    at: /^\d{4}-\d{2}-\d{2}$/.test(at) ? at : "",
    lines,
    readBy: text(r.readBy, 60) || undefined,
  };
}

export const draftMedicine = (m: Input) => ({
  name: text(m.name, 90),
  dose: text(m.dose, 60),
  timing: text(m.timing, 120),
  duration: text(m.duration, 40),
  written: text(m.written, 160),
  unclear: m.unclear === true,
});

export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
