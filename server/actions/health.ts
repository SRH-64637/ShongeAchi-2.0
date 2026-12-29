/*
  The health record: questions for the doctor, uploaded documents, and prescriptions read by software and confirmed by the care lead.
*/
import { allergyWarning, drugKey } from "../../src/data/rules.ts";
import type { Draft } from "../../src/data/types.ts";
import { dayMonth } from "../../src/lib/format.ts";
import type { Store } from "../database/index.ts";
import { today } from "../lib/dates.ts";
import { Failure } from "../lib/errors.ts";
import { date, oneOf, rows, text } from "../lib/input.ts";
import { capital, draftMedicine, elderOf, KINDS } from "./helpers.ts";
import type { Action } from "./types.ts";

export const HEALTH_ACTIONS: Record<string, Action> = {
  "question.add": {
    roles: ["owner", "member"],
    async run({ store, family, profile }, input) {
      await store.run(
        "INSERT INTO questions (family_id, elder, text) VALUES (?,?,?)",
        family,
        elderOf(input.elder, profile),
        text(input.text, 300, "Write your question first."),
      );
    },
  },
  "document.add": {
    roles: ["owner", "member", "carer"],
    async run({ store, family, profile, user, now }, input) {
      const mime = oneOf(input.mimeType, ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf"] as const);
      const data = typeof input.data === "string" ? Buffer.from(input.data, "base64") : Buffer.alloc(0);
      if (!data.length || data.length > 6 * 1024 * 1024) throw new Failure(400, "That file is too large. Use one under 6 MB.");
      const name = text(input.name, 120, "Choose a JPG, PNG, WebP or PDF file.");
      const elder = elderOf(input.elder, profile);
      await store.run("INSERT INTO documents (family_id, elder, name, date, mime, body) VALUES (?,?,?,?,?,?)", family, elder, name, today(now), mime, data);
      await store.audit(now, user.name, `Added a document to ${profile.elders[elder].name}'s record`, family);
    },
  },
  "draft.create": {
    roles: ["owner", "member", "carer"],
    async run({ store, family, profile, user, now }, input) {
      const elder = elderOf(input.elder, profile);
      const documentDate = /^\d{4}-\d{2}-\d{2}$/.test(text(input.date, 10)) ? text(input.date, 10) : "";
      const image = typeof input.image === "string" && input.image.startsWith("data:image/jpeg;base64,") && input.image.length < 700_000 ? input.image : "";
      const draft: Draft = {
        id: `d-${crypto.randomUUID().slice(0, 8)}`,
        elder,
        date: documentDate,
        doctor: text(input.doctor, 80),
        patientName: text(input.patientName, 80),
        medicines: rows(input.medicines)
          .map(draftMedicine)
          .filter((m) => m.name),
        instructions: rows(input.instructions)
          .map((i) => ({ text: text(i.text, 200), kind: oneOf(i.kind, KINDS), due: date(i.due, "Choose a date, today or later.") }))
          .filter((i) => i.text),
        warnings: rows(input.warnings, 10)
          .map((w) => text(w, 300))
          .filter(Boolean),
        image,
        handwritten: input.handwritten === true,
      };
      if (!draft.medicines.length && !draft.instructions.length) throw new Failure(400, "Nothing was kept to send.");
      await store.run("INSERT INTO drafts (family_id, id, elder, data) VALUES (?,?,?,?)", family, draft.id, elder, JSON.stringify(draft));
      await store.run(
        "INSERT INTO documents (family_id, elder, name, date) VALUES (?,?,?,?)",
        family,
        elder,
        `Prescription, ${draft.doctor || "doctor not read"}`,
        draft.date || today(now),
      );
      await store.audit(now, user.name, `Sent a prescription draft for ${profile.elders[elder].name} to the care lead`, family);
    },
  },
  "draft.discard": {
    roles: ["lead"],
    async run({ store, family, user, now }, input) {
      const removed = await store.run("DELETE FROM drafts WHERE family_id = ? AND id = ?", family, text(input.id, 40));
      if (removed.changes) await store.audit(now, user.name, "Discarded a prescription draft", family);
    },
  },
  /** FR-47: only here does anything read from a prescription become active, with a named person. */
  "draft.confirm": {
    roles: ["lead"],
    async run(context, input) {
      const { store, family, profile, user, now } = context;
      const row = await store.one<{ data: string }>("SELECT data FROM drafts WHERE family_id = ? AND id = ?", family, text(input.id, 40));
      if (!row) throw new Failure(404, "That draft has already been dealt with.");
      const draft = JSON.parse(row.data) as Draft;
      if (input.checked !== true) throw new Failure(400, "Tick that you have checked it against the paper.");
      const medicines = rows(input.medicines).map(draftMedicine);
      const instructions = rows(input.instructions).map((i) => ({
        text: text(i.text, 200),
        kind: oneOf(i.kind, KINDS),
        due: date(i.due, "Choose a date, today or later."),
      }));
      if (medicines.some((m) => !m.name || !m.dose || !m.timing) || instructions.some((i) => !i.text))
        throw new Failure(400, "Fill in the name, dose and timing of each medicine you keep, and a date for each instruction.");
      if (!medicines.length && !instructions.length) throw new Failure(400, "Nothing was kept to confirm.");
      if (input.allergyChecked !== true && medicines.some((m) => allergyWarning(m.name, profile.elders[draft.elder].allergies)))
        throw new Failure(409, "A medicine may clash with the recorded allergy. Confirm it with the doctor, or leave it out.");

      const source = draft.date ? `Prescription, ${dayMonth(draft.date)}` : "Prescription, date not read";
      const active = await store.all<{ n: number; name: string }>(
        "SELECT n, name FROM medicines WHERE family_id = ? AND elder = ? AND active",
        family,
        draft.elder,
      );
      for (const m of medicines) {
        // A newer line for the same drug replaces the old one. The old one is kept, marked stopped.
        for (const old of active.filter((a) => drugKey(a.name) === drugKey(m.name))) await store.run("UPDATE medicines SET active = false WHERE n = ?", old.n);
        const timing = capital([m.timing, /^continue$/i.test(m.duration) ? "" : m.duration].filter(Boolean).join(", for "));
        await store.run(
          "INSERT INTO medicines (family_id, elder, name, dose, timing, source, confirmed_by) VALUES (?,?,?,?,?,?,?)",
          family,
          draft.elder,
          m.name,
          m.dose,
          timing,
          source,
          user.name,
        );
      }

      for (const [i, line] of instructions.entries()) {
        const id = `rx-${draft.id}-${i}`;
        await store.saveItem(family, {
          id,
          elder: draft.elder,
          kind: line.kind,
          title: line.text.length > 60 ? `${line.text.slice(0, 57).trimEnd()}...` : line.text,
          detail: line.text,
          state: "proposed",
          due: line.due,
          owner: profile.people.manager.name,
          source: `${source}, confirmed by ${user.name}`,
          vendorCost: 0,
          fee: 0,
          feeNote: "",
          hours: 0,
          elderNote: "",
          awaitingQuote: true,
          history: [],
        });
        await store.addHistory(family, id, now, user.name, "Checked against the prescription and added.");
      }

      await store.run("DELETE FROM drafts WHERE family_id = ? AND id = ?", family, draft.id);
      // FR-35: a medicine change means the emergency facts are checked again.
      if (medicines.length) await store.set(family, "medicinesChanged", today(now));
      await store.audit(now, user.name, `Confirmed ${medicines.length} medicines and ${instructions.length} instructions from a prescription`, family);
      // TC-11: keep a record of what the person changed from what software read.
      for (const m of medicines) {
        const read = draft.medicines.find((r) => r.written === m.written);
        if (!read) continue;
        const was = `${read.name}, ${read.dose}, ${read.timing}`;
        const is = `${m.name}, ${m.dose}, ${m.timing}`;
        if (was !== is) await store.audit(now, user.name, `Corrected "${was}" to "${is}"`, family);
      }
    },
  },
};

/** A stored file, only from the family the person has open. */
export async function documentFile(store: Store, family: string, id: number) {
  const row = await store.one<{ body: Buffer | Uint8Array | null; mime: string | null }>(
    "SELECT body, mime FROM documents WHERE family_id = ? AND id = ?",
    family,
    id,
  );
  if (!row?.body || !row.mime) throw new Failure(404, "There is no file for this document.");
  return { body: Buffer.from(row.body), mime: row.mime };
}
