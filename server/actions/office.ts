/*
  The office: adding families, confirming emergency facts, and linking care managers to families.
*/
import { MAX_PEOPLE } from "../../src/data/booking.ts";
import type { Role } from "../../src/data/rules.ts";
import type { ElderId, FamilyProfile } from "../../src/data/types.ts";
import type { Store } from "../database/index.ts";
import { today } from "../lib/dates.ts";
import { Failure } from "../lib/errors.ts";
import { text } from "../lib/input.ts";
import { checkCapacity } from "../services/booking.ts";
import type { Input, OfficeAction } from "./types.ts";

const parentOf = (v: unknown, id: ElderId, fallback: string) => {
  const p = (v && typeof v === "object" ? v : {}) as Input;
  const name = text(p.name, 80, "Enter each person's full name.");
  const age = Math.round(Number(p.age));
  if (!(age >= 40 && age <= 120)) throw new Failure(400, "Enter each person's age.");
  const relation = text(p.relation, 40) || fallback;
  return {
    id,
    relation,
    call: text(p.call, 30) || relation,
    name,
    banglaName: text(p.banglaName, 80),
    age,
    techLevel: 2 as const,
    conditions: [],
    allergies: [],
    medicines: [],
    instructions: [],
    nextCompanionCall: "",
  };
};

/** The people of a new family: { people: [...] }, one or more. Older pages sent { amma, abba }. */
function peopleOf(input: Input): FamilyProfile["elders"] {
  const list = Array.isArray(input.people)
    ? (input.people as unknown[]).map((p, i) => [`e${i + 1}`, p, "Parent"] as const)
    : ([
        ["amma", input.amma, "Mother"],
        ["abba", input.abba, "Father"],
      ] as const);
  if (!list.length) throw new Failure(400, "Add at least one person to look after.");
  if (list.length > MAX_PEOPLE) throw new Failure(400, `A family can have up to ${MAX_PEOPLE} people.`);
  return Object.fromEntries(list.map(([id, p, fallback]) => [id, parentOf(p, id, fallback)]));
}

/** A new family's profile. Service contacts (desk, care lead, caller) are copied from an existing family. */
async function newProfile(store: Store, input: Input): Promise<FamilyProfile> {
  const owner = (input.owner && typeof input.owner === "object" ? input.owner : {}) as Input;
  const ownerName = text(owner.name, 80, "Enter the owner's name.");
  const first = await store.one<{ id: string }>("SELECT id FROM families ORDER BY n LIMIT 1");
  const service = first ? (await store.profile(first.id)).people : null;
  const blank = { name: "", phone: "" };
  const staff = (role: string) => ({ name: "", role, since: "", checks: "", phone: service?.desk.phone ?? "" });
  return {
    family: {
      name: text(input.name, 80, "Enter the family name."),
      owner: ownerName,
      city: text(input.city, 60),
      home: text(input.home, 160, "Enter the parents' home address."),
    },
    people: {
      manager: staff("Care manager"),
      backup: staff("Backup care manager"),
      caller: service?.caller ?? staff("Companion caller"),
      lead: service?.lead ?? staff("Care lead (nurse)"),
      desk: service?.desk ?? { name: "Shongeachi desk", phone: "" },
      neighbour: { ...blank, where: "" },
      daughter: { name: ownerName, where: text(owner.where, 60) || "Family owner", phone: text(owner.phone, 30) },
      son: { ...blank, where: "" },
    },
    elders: peopleOf(input),
    emergency: { hospital: "", hospitalRoute: "", ambulance: "", keyHolder: "", decision: ownerName, payer: ownerName, confirmed: "", reviewBy: "" },
    visits: [],
    checkExceptions: {},
    checkTimes: [],
  };
}

async function carerOf(store: Store, id: unknown) {
  const carer = await store.one<{ id: string; name: string }>("SELECT id, name FROM users WHERE id = ? AND role = 'carer' AND NOT disabled", text(id, 60));
  if (!carer) throw new Failure(404, "We can't find that care manager.");
  return carer;
}
async function familyOf(store: Store, id: unknown) {
  const family = await store.one<{ id: string; name: string }>("SELECT id, name FROM families WHERE id = ?", text(id, 60));
  if (!family) throw new Failure(404, "We can't find that family.");
  return family;
}

export const FAMILY_ADMIN_ACTIONS: Record<string, OfficeAction> = {
  /** FR-35: the emergency facts were checked with the family; the next check is in 90 days. */
  "emergency.confirm": {
    roles: ["lead", "admin"],
    async run({ store, user, now }, input) {
      const family = await familyOf(store, input.family);
      const row = (await store.one<{ profile: string }>("SELECT profile FROM families WHERE id = ?", family.id))!;
      const profile = JSON.parse(row.profile) as FamilyProfile;
      const review = new Date(Date.parse(`${today(now)}T00:00:00Z`) + 90 * 86_400_000).toISOString().slice(0, 10);
      profile.emergency = { ...profile.emergency, confirmed: today(now), reviewBy: review };
      await store.run("UPDATE families SET profile = ? WHERE id = ?", JSON.stringify(profile), family.id);
      await store.audit(now, user.name, `Confirmed the emergency facts of the ${family.name}; next check by ${review}`, family.id);
    },
  },
  /** A new family, with its owner's account. An existing family account is linked instead. */
  "family.create": {
    roles: ["admin"],
    async run({ store, user, now }, input) {
      const profile = await newProfile(store, input);
      const owner = input.owner as Input;
      const contact = text(owner.contact, 120, "Enter the owner's email address.").toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact)) throw new Failure(400, "Enter an email address like name@example.com.");
      const existing = await store.one<{ id: string; role: Role }>("SELECT id, role FROM users WHERE contact = ?", contact);
      if (existing && existing.role !== "owner") throw new Failure(409, "That email belongs to an account that is not a family owner.");
      const slug =
        profile.family.name
          .toLowerCase()
          .replace(/ family$/, "")
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
          .slice(0, 30) || "family";
      const id = (await store.one("SELECT 1 FROM families WHERE id = ?", slug)) ? `${slug}-${crypto.randomUUID().slice(0, 4)}` : slug;
      await store.createFamily(id, profile);
      const ownerId = existing?.id ?? `u-${crypto.randomUUID().slice(0, 8)}`;
      if (!existing)
        await store.run(
          "INSERT INTO users (id, name, contact, role, title) VALUES (?,?,?,'owner',?)",
          ownerId,
          profile.family.owner,
          contact,
          `${profile.family.name}, owner`,
        );
      await store.run("INSERT INTO family_members (family_id, user_id) VALUES (?,?)", id, ownerId);
      await store.audit(now, user.name, `Added the ${profile.family.name}`, id);
    },
  },
  /** Links a care manager to a family, as main or backup. One person can serve many families. */
  "carer.assign": {
    roles: ["admin"],
    async run({ store, user, now }, input) {
      const family = await familyOf(store, input.family);
      const carer = await carerOf(store, input.user);
      const main = input.main === true;
      // A main care manager looks after at most 10 parents, and specialised ones where a booking asked.
      if (main) {
        const booked = await store.one<{ specialised: boolean }>("SELECT specialised FROM bookings WHERE family_id = ?", family.id);
        await checkCapacity(store, carer.id, { family: family.id, specialised: booked?.specialised });
      }
      await store.assignCarer(family.id, carer.id, main, today(now));
      await store.audit(now, user.name, `Made ${carer.name} ${main ? "the care manager" : "a backup care manager"} for the ${family.name}`, family.id);
    },
  },
  "carer.unassign": {
    roles: ["admin"],
    async run({ store, user, now }, input) {
      const family = await familyOf(store, input.family);
      const carer = await carerOf(store, input.user);
      const removed = await store.run("DELETE FROM carer_assignments WHERE family_id = ? AND user_id = ?", family.id, carer.id);
      if (removed.changes) await store.audit(now, user.name, `Took ${carer.name} off the ${family.name}`, family.id);
    },
  },
};
