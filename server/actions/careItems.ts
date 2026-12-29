/*
  Care items and their money: asking, pricing, approving, paying, proof, expenses, visit records and spending limits.
*/
import { elderList } from "../../src/data/elders.ts";
import { URGENT_ADVANCE_LIMIT } from "../../src/data/plans.ts";
import type { ElderId, LedgerLine } from "../../src/data/types.ts";
import { dayMonth, taka } from "../../src/lib/format.ts";
import { limitsFor } from "../database/index.ts";
import { today } from "../lib/dates.ts";
import { Failure } from "../lib/errors.ts";
import { amount, date, oneOf, text } from "../lib/input.ts";
import { addMedia, fileOf } from "../services/media.ts";
import { itemById } from "../services/state.ts";
import { elderOf, findItem, KINDS, move, receiptOf, total } from "./helpers.ts";
import type { Action, Input } from "./types.ts";

export const CARE_ITEM_ACTIONS: Record<string, Action> = {
  "item.ask": {
    roles: ["owner", "member"],
    async run({ store, family, profile, user, now }, input) {
      const title = text(input.title, 80, "Say what you need.");
      const due = date(input.due, "Choose a date, today or later.");
      if (due < today(now)) throw new Failure(400, "Choose a date, today or later.");
      const id = text(input.id, 60, "The request could not be understood.");
      if (await itemById(store, family, id)) return;
      await store.saveItem(family, {
        id,
        elder: elderOf(input.elder, profile),
        kind: oneOf(input.kind, KINDS),
        title,
        detail: text(input.detail, 1000) || title,
        state: "proposed",
        due,
        owner: profile.people.manager.name,
        source: "Your request, today",
        vendorCost: 0,
        fee: 0,
        feeNote: "",
        hours: 0,
        elderNote: "",
        awaitingQuote: true,
        history: [],
      });
      await store.addHistory(family, id, now, user.name, "Asked for help.");
      await store.audit(now, user.name, `${title}: Asked for help.`, family);
    },
  },
  "item.quote": {
    roles: ["carer"],
    async run({ store, family, user, now }, input) {
      const item = await findItem(store, family, input.id);
      if (!item.awaitingQuote) throw new Failure(409, "That item has already moved on. Refresh and try again.");
      const vendorCost = amount(input.vendorCost, "Enter the vendor price.");
      const fee = amount(input.fee || 0);
      const sum = vendorCost + fee;
      // FR-13: only costs above the family's limit wait for approval.
      const limit = limitsFor([item.elder], await store.setting<Record<ElderId, number>>(family, "limits"))[item.elder];
      const within = sum <= limit;
      await store.saveItem(family, {
        ...item,
        vendorCost,
        fee,
        awaitingQuote: false,
        feeNote: fee ? "Charged on your next invoice" : "Covered by your plan",
        state: within ? "approved" : item.state,
      });
      await store.addHistory(family, item.id, now, user.name, `Sent the price: ${taka(sum)}.`);
      if (within) await store.addHistory(family, item.id, now, "Shongeachi", `Within your limit of ${taka(limit)}, so no approval was needed.`);
      await store.audit(now, user.name, `${item.title}: Sent the price: ${taka(sum)}.`, family);
    },
  },
  "item.approve": {
    roles: ["owner", "member"],
    async run(context, input) {
      const item = await findItem(context.store, context.family, input.id);
      if (item.awaitingQuote) throw new Failure(409, "That item has no price yet.");
      await move(context, item, "approved", `Approved ${taka(total(item))}: vendor ${taka(item.vendorCost)}, our fee ${taka(item.fee)}.`);
    },
  },
  "item.decline": {
    roles: ["owner", "member"],
    async run(context, input) {
      const reason = text(input.reason, 300);
      await move(context, await findItem(context.store, context.family, input.id), "refused", `Declined${reason ? `: ${reason}` : "."}`, {
        refusedBy: undefined,
      });
    },
  },
  "item.verify": {
    roles: ["owner", "member"],
    async run(context, input) {
      await move(context, await findItem(context.store, context.family, input.id), "verified", "Checked and confirmed.");
    },
  },
  "item.pay": {
    roles: ["carer"],
    async run(context, input) {
      const item = await findItem(context.store, context.family, input.id);
      await move(context, item, "paid", `Paid the vendor ${taka(item.vendorCost)}.`);
    },
  },
  "item.book": {
    roles: ["carer"],
    async run(context, input) {
      const item = await findItem(context.store, context.family, input.id);
      if (item.awaitingQuote) throw new Failure(409, "That item has no price yet.");
      if (item.state === "approved" && total(item) > 0) throw new Failure(409, "Pay the vendor first.");
      await move(context, item, "arranged", "Booked.");
    },
  },
  "item.done": {
    roles: ["carer"],
    async run(context, input) {
      // FR-15: no completion without evidence.
      const proof = text(input.proof, 300, "Add a short note about the proof first.");
      await move(context, await findItem(context.store, context.family, input.id), "done", `Done. Proof: ${proof}`, { proof });
    },
  },
  "expense.add": {
    roles: ["carer"],
    async run({ store, family, profile, user, now }, input) {
      const clientId = text(input.clientId, 60, "The request could not be understood.");
      // A record saved offline may be sent twice. It is only counted once.
      if (await store.one("SELECT 1 FROM received WHERE client_id = ?", clientId)) return;
      const item = await findItem(store, family, input.itemId);
      const paid = amount(input.amount, "Choose the item and enter the amount.");
      if (paid <= 0) throw new Failure(400, "Choose the item and enter the amount.");
      const hasReceipt = input.hasReceipt === true;
      const why = text(input.why, 200);
      if (!hasReceipt && !why) throw new Failure(400, "Add a receipt photo, or say why there is none.");
      const advance = input.advance === true;
      const photo = fileOf(input.photo, "receipt");
      const limit = limitsFor([item.elder], await store.setting<Record<ElderId, number>>(family, "limits"))[item.elder];
      const approved = item.state === "proposed" ? 0 : total(item);
      // TC-10: above the limit, only the approved amount or a permitted urgent advance gets through.
      if (!advance && paid > limit && paid > approved)
        throw new Failure(409, `More than the family approved, and above their ${taka(limit)} limit. Wait for approval, or record an urgent advance.`);
      if (advance && paid > URGENT_ADVANCE_LIMIT) throw new Failure(409, `An urgent advance can't be more than ${taka(URGENT_ADVANCE_LIMIT)}.`);
      const line: LedgerLine = {
        id: `x-${clientId}`,
        date: today(now),
        what: advance ? `${item.title} (urgent advance)` : item.title,
        elder: item.elder,
        vendorCost: paid,
        fee: 0,
        approvedBy: advance ? "Urgent advance, flagged" : paid > limit ? profile.family.owner : "Within limit",
        receipt: receiptOf(input.receipt, paid),
        noReceipt: hasReceipt ? "Receipt photo attached." : why,
      };
      await store.run("DELETE FROM ledger WHERE family_id = ? AND id = ?", family, `l-${item.id}`);
      await store.addLedger(family, line);
      if (photo)
        await addMedia(store, {
          family,
          kind: "receipt",
          ref: line.id,
          elder: item.elder,
          about: `${line.what}, ${taka(paid)}`,
          by: user.name,
          at: now,
          file: photo,
        });
      await store.run("INSERT INTO received (client_id) VALUES (?)", clientId);
      await store.audit(now, user.name, `Recorded spending of ${taka(paid)}: ${item.title}`, family);
    },
  },
  "visit.save": {
    roles: ["carer"],
    async run({ store, family, user, now }, input) {
      const clientId = text(input.clientId, 60, "The request could not be understood.");
      if (await store.one("SELECT 1 FROM visit_records WHERE id = ?", `${family}:${clientId}`)) return;
      const serious = input.serious === true;
      const voice = fileOf(input.voice, "voice");
      await store.run(
        "INSERT INTO visit_records (family_id, id, saved_at, minutes, serious, answers, carer) VALUES (?,?,?,?,?,?,?)",
        family,
        `${family}:${clientId}`,
        text(input.savedAt, 16) || now,
        amount(input.minutes || 0),
        serious,
        JSON.stringify(input.answers ?? {}).slice(0, 4000),
        user.name,
      );
      if (voice)
        await addMedia(store, {
          family,
          kind: "voice",
          ref: `${family}:${clientId}`,
          elder: "",
          about: `Visit on ${dayMonth((text(input.savedAt, 16) || now).slice(0, 10))}, ${user.name}`,
          by: user.name,
          at: now,
          file: voice,
        });
      await store.audit(now, user.name, serious ? "Sent a visit record with a serious concern" : "Sent a visit record", family);
    },
  },
  "limits.set": {
    roles: ["owner"],
    async run({ store, family, profile, user, now }, input) {
      const message = "Enter an amount for each person. Use 0 to approve everything yourself.";
      // { limits: { id: amount } }; older pages sent { amma, abba }.
      const given = (input.limits && typeof input.limits === "object" ? input.limits : input) as Input;
      const people = elderList(profile.elders);
      const limits = Object.fromEntries(people.map((e) => [e.id, amount(given[e.id], message)])) as Record<ElderId, number>;
      await store.set(family, "limits", limits);
      await store.audit(now, user.name, `Set spending limits: ${people.map((e) => `${e.call} ${taka(limits[e.id])}`).join(", ")}`, family);
    },
  },
};
