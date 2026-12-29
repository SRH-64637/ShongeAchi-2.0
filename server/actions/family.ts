/*
  The family itself: members, complaints, how to reach them, the parents' screen code and the family profile.
*/
import { ASSISTANCE, MEMORY, MOBILITY } from "../../src/data/booking.ts";
import { elderIds } from "../../src/data/elders.ts";
import type { FamilyProfile } from "../../src/data/types.ts";
import { dayMonth } from "../../src/lib/format.ts";
import { addDays, today } from "../lib/dates.ts";
import { Failure } from "../lib/errors.ts";
import { oneOf, text } from "../lib/input.ts";
import { renewParentCode } from "../services/parents.ts";
import type { Action, Input } from "./types.ts";

export const FAMILY_ACTIONS: Record<string, Action> = {
  "member.invite": {
    roles: ["owner"],
    async run({ store, family, user, now }, input) {
      const name = text(input.name, 80, "Enter your name.");
      await store.run("INSERT INTO invites (family_id, name, role) VALUES (?,?,?)", family, name, oneOf(input.role, ["Member", "Viewer"] as const));
      await store.audit(now, user.name, "Invited a family member", family);
    },
  },
  "complaint.add": {
    roles: ["owner", "member", "viewer"],
    async run({ store, family, user, now }, input) {
      const body = text(input.text, 1000, "Write what went wrong first.");
      const count = (await store.one<{ n: number }>("SELECT COUNT(*) AS n FROM complaints WHERE family_id = ?", family))!.n;
      const id = `C-0${14 + count}`;
      await store.run(
        "INSERT INTO complaints (family_id, id, text, raised, status, position) VALUES (?,?,?,?,?,?)",
        family,
        id,
        body,
        today(now),
        `Received. We resolve or explain by ${dayMonth(addDays(today(now), 5))}.`,
        await store.first(family, "complaints"),
      );
      await store.audit(now, user.name, `Raised complaint ${id}`, family);
    },
  },
  "channels.set": {
    roles: ["owner", "member"],
    async run({ store, family }, input) {
      const channels = { whatsapp: input.whatsapp === true, sms: input.sms === true, email: input.email === true };
      if (!Object.values(channels).some(Boolean)) throw new Failure(409, "Keep at least one way to reach you, so urgent alerts can get through.");
      await store.set(family, "channels", channels);
    },
  },
  /** A new code for the parents' screen. Phones signed in with the old code are signed out. */
  "parentCode.renew": {
    roles: ["owner"],
    async run({ store, family, user, now }) {
      await renewParentCode(store, family);
      await store.audit(now, user.name, "Made a new code for the parents' screen; phones using the old one were signed out", family);
    },
  },
  /*
    The owner keeps the family's details current: phone numbers, how each parent is, who else to
    call. Conditions and allergies are health records: the care lead confirms those (FR-44).
  */
  "profile.update": {
    roles: ["owner"],
    async run({ store, family, user, now }, input) {
      const row = await store.one<{ profile: string }>("SELECT profile FROM families WHERE id = ?", family);
      if (!row) throw new Failure(404, "Not found.");
      const before = JSON.parse(row.profile) as FamilyProfile;
      const next = structuredClone(before);
      // Numbers are checked only when they change: the sample ones are placeholders.
      const phone = (value: unknown, was: string | undefined, label: string) => {
        const p = text(value, 30);
        if (p === (was ?? "") || !p) return p;
        if (!/^\+?[\d\s()-]{7,20}$/.test(p)) throw new Failure(400, `Check ${label}: use digits, spaces and a + only.`);
        return p;
      };
      const elders = (input.elders && typeof input.elders === "object" ? input.elders : {}) as Record<string, Input>;
      for (const id of elderIds(next.elders)) {
        const e = elders[id];
        if (!e) continue;
        const elder = next.elders[id];
        const who = `${elder.call}'s phone`;
        elder.phone = phone(e.phone, elder.phone, who);
        elder.mobility = e.mobility ? oneOf(e.mobility, MOBILITY) : elder.mobility;
        elder.memory = e.memory ? oneOf(e.memory, MEMORY) : elder.memory;
        if (Array.isArray(e.assistance)) elder.assistance = e.assistance.filter((a): a is string => (ASSISTANCE as readonly string[]).includes(a as string));
        if (typeof e.instructions === "string")
          elder.instructions = e.instructions
            .split("\n")
            .map((l) => l.trim().slice(0, 200))
            .filter(Boolean)
            .slice(0, 12);
      }
      const person = (value: unknown, was: { name: string; phone: string; where: string }, label: string) => {
        const p = (value && typeof value === "object" ? value : {}) as Input;
        const name = text(p.name, 80);
        const number = phone(p.phone, was.phone, label);
        if (name && !number) throw new Failure(400, `Add a phone number for ${name}.`);
        return { ...was, name, phone: number, where: text(p.where, 80) };
      };
      if (input.son) next.people.son = person(input.son, next.people.son, "the family contact's phone");
      if (input.neighbour) {
        const was = next.people.neighbour;
        const neighbour = person(input.neighbour, was, "the neighbour's phone");
        // FR-29: someone new has not agreed yet; the date is kept while it is the same person.
        const agreed = (input.neighbour as Input).agreed === true && neighbour.name !== "";
        next.people.neighbour = { ...neighbour, agreed: agreed ? (was.agreed && was.name === neighbour.name ? was.agreed : today(now)) : "" };
      }
      if (input.ownerPhone !== undefined) next.people.daughter.phone = phone(input.ownerPhone, next.people.daughter.phone, "your phone");
      if (input.landmark !== undefined) next.landmark = text(input.landmark, 120);

      const changed: string[] = [];
      for (const id of elderIds(next.elders))
        if (JSON.stringify(next.elders[id]) !== JSON.stringify(before.elders[id])) changed.push(`${before.elders[id].call}'s details`);
      if (JSON.stringify(next.people) !== JSON.stringify(before.people)) changed.push("contacts");
      if (next.landmark !== before.landmark) changed.push("landmark");
      if (!changed.length) return;
      await store.run("UPDATE families SET profile = ? WHERE id = ?", JSON.stringify(next), family);
      await store.audit(now, user.name, `Updated the family profile: ${changed.join(", ")}`, family);
    },
  },
  "request.note": {
    roles: ["owner", "member"],
    async run({ store, family, user, now }, input) {
      const what = oneOf(input.what, ["carer", "deletion"] as const);
      await store.audit(now, user.name, what === "carer" ? "Asked for a different care manager" : "Asked for the family's data to be deleted", family);
    },
  },
};
