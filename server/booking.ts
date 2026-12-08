/*
  Booking care. A son or daughter fills in the public form: their account, both parents' details
  and needs, the plan and a first visit. That makes their account and a request. The office then
  chooses a companion (within the 10-parent limit, and a specialised one where the parents need
  it) and confirms the first visit: only then is the family made, with its profile filled in
  from the booking.
*/
import {
  ASSISTANCE,
  COMPANION_GENDER,
  CONDITIONS,
  MEMORY,
  MOBILITY,
  needsSpecialist,
  RELATIONS,
  TIMES_OF_DAY,
  VISIT_LENGTHS,
  bookedPeople,
  MAX_PEOPLE,
  type Booking,
  type BookingData,
  type ParentDetails,
  validNid,
  type Candidate,
  type IdPhotoRef,
} from "../src/data/booking.ts";
import { ELDERS_PER_FAMILY, isSpecialised, LEVELS, MAX_ELDERS } from "../src/data/companions.ts";
import { joinNames } from "../src/data/elders.ts";
import { PLANS } from "../src/data/plans.ts";
import type { Cycle, ElderId, FamilyProfile, PlanId } from "../src/data/types.ts";
import type { Input, OfficeAction } from "./actions.ts";
import { companionProfile, type Store } from "./db.ts";
import { Failure, oneOf, text } from "./http.ts";
import { idPhotoRefs, saveIdPhotos, type IdFile } from "./idphotos.ts";
import { isEmail } from "./mail.ts";

const list = (value: unknown, allowed: readonly string[]) => (Array.isArray(value) ? value.filter((v): v is string => allowed.includes(v as string)) : []);
const phone = (value: unknown, missing: string, required = true) => {
  const result = text(value, 30, required ? missing : undefined);
  if (result && !/^\+?[\d\s()-]{7,20}$/.test(result)) throw new Failure(400, missing);
  return result;
};
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const nidOf = (value: unknown, message: string) => {
  const nid = text(value, 20, message).replace(/\s/g, "");
  if (!validNid(nid)) throw new Failure(400, message);
  return nid;
};

function readParent(value: unknown, index: number): ParentDetails {
  const p = (value && typeof value === "object" ? value : {}) as Input;
  const relation = text(p.relation, 40, `Say who person ${index + 1} is to you, such as Mother or Father.`);
  const who = `${relation.toLowerCase()}`;
  const age = Math.round(Number(p.age));
  if (!(age >= 50 && age <= 120)) throw new Failure(400, `Enter your ${who}'s age. We serve parents aged 50 and over.`);
  const memory = oneOf(p.memory, MEMORY);
  // SRS BR-12: not at launch.
  if (memory === "Advanced dementia")
    throw new Failure(
      400,
      "We can't yet look after a parent with advanced dementia safely, so we can't take this booking. Call the desk and we will help you find who can.",
    );
  const techLevel = Math.round(Number(p.techLevel));
  if (!(techLevel >= 1 && techLevel <= 5)) throw new Failure(400, "Choose what your parent can do with a phone.");
  return {
    name: text(p.name, 80, `Enter your ${who}'s full name.`),
    nid: nidOf(p.nid, `Enter your ${who}'s national ID number (10, 13 or 17 digits).`),
    relation,
    call: text(p.call, 30) || relation,
    age,
    phone: phone(p.phone, `Enter your ${who}'s phone number, so we can call them.`),
    conditions: list(p.conditions, CONDITIONS),
    otherConditions: text(p.otherConditions, 300),
    allergies: text(p.allergies, 200),
    mobility: oneOf(p.mobility, MOBILITY),
    memory,
    assistance: list(p.assistance, ASSISTANCE),
    careNeeds: text(p.careNeeds, 1000),
    techLevel,
  };
}

function readPeople(value: unknown): ParentDetails[] {
  const list = Array.isArray(value) ? value : [];
  if (!list.length) throw new Failure(400, "Add the person we will look after.");
  if (list.length > MAX_PEOPLE) throw new Failure(400, `One booking can cover up to ${MAX_PEOPLE} people. Call the desk for more.`);
  return list.map((p, i) => readParent(p, i));
}

/** Checks everything the booking form sends. `now` is Dhaka time. */
export function readBooking(input: Input, now: string): BookingData {
  const owner = (input.owner && typeof input.owner === "object" ? input.owner : {}) as Input;
  const email = text(owner.email, 120, "Enter your email address.").toLowerCase();
  if (!isEmail(email)) throw new Failure(400, "Enter an email address like name@example.com.");
  const firstVisit = text(input.firstVisit, 10, "Choose a day for the first visit.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(firstVisit) || firstVisit <= now.slice(0, 10) || firstVisit > addDays(now.slice(0, 10), 60))
    throw new Failure(400, "Choose a first visit from tomorrow up to two months ahead.");
  const extraHours = Math.round(Number(input.extraHours ?? 0));
  if (!(extraHours >= 0 && extraHours <= 60)) throw new Failure(400, "Extra hours a month: a number from 0 to 60.");
  const data: BookingData = {
    plan: oneOf<PlanId>(
      input.plan,
      PLANS.map((p) => p.id),
    ),
    cycle: oneOf<Cycle>(input.cycle ?? "monthly", ["monthly", "quarterly", "yearly"]),
    owner: {
      name: text(owner.name, 80, "Enter your full name."),
      nid: nidOf(owner.nid, "Enter your national ID number (10, 13 or 17 digits)."),
      email,
      phone: phone(owner.phone, "Enter your phone or WhatsApp number."),
      city: text(owner.city, 60, "Enter the city you live in."),
      relation: oneOf(owner.relation, RELATIONS),
    },
    home: text(input.home, 200, "Enter your parents' home address in Dhaka."),
    area: text(input.area, 40, "Choose your parents' area."),
    landmark: text(input.landmark, 120),
    people: readPeople(input.people),
    visitLength: oneOf(
      input.visitLength,
      VISIT_LENGTHS.map((v) => v.id),
    ),
    extraHours,
    firstVisit,
    timeOfDay: oneOf(input.timeOfDay, TIMES_OF_DAY),
    companionGender: oneOf(input.companionGender ?? "No preference", COMPANION_GENDER),
    specialised: input.specialised === true,
    decisionMaker: text(input.decisionMaker, 120),
    notes: text(input.notes, 1500),
  };
  const nids = [data.owner.nid, ...data.people.map((p) => p.nid)];
  if (new Set(nids).size !== nids.length) throw new Failure(400, "Each person needs their own national ID number, you included.");
  if (data.people.some((p) => p.memory.startsWith("Mild dementia")) && !data.decisionMaker)
    throw new Failure(400, "A parent with dementia needs a named person who decides for them. Enter their name and relation.");
  return data;
}

type Row = {
  id: string;
  ref: string;
  user_id: string;
  status: Booking["status"];
  data: string;
  specialised: boolean;
  family_id: string | null;
  created_at: string;
  decided_at: string;
  decided_by: string;
  visit: string;
  interview: string;
  carer: string;
  carer_id: string;
  note: string;
};
/** Bookings from before any number of people could be booked had a mother and a father. */
const withPeople = (d: BookingData): BookingData => ({ ...d, people: bookedPeople(d) });

const toBooking = (r: Row): Booking => ({
  id: r.id,
  ref: r.ref,
  status: r.status,
  createdAt: r.created_at,
  data: withPeople(JSON.parse(r.data) as BookingData),
  specialised: r.specialised,
  familyId: r.family_id,
  decidedAt: r.decided_at,
  decidedBy: r.decided_by,
  visit: r.visit,
  interview: r.interview,
  carer: r.carer,
  carerId: r.carer_id,
  note: r.note,
  idPhotos: [],
});

/** The office sees every booking; a family account sees its own. */
export async function listBookings(store: Store, user: { id: string; role: string }) {
  const rows =
    user.role === "admin"
      ? await store.all<Row>("SELECT * FROM bookings ORDER BY n DESC LIMIT 200")
      : await store.all<Row>("SELECT * FROM bookings WHERE user_id = ? ORDER BY n DESC", user.id);
  // The ID card photos are for the office only.
  const photos = user.role === "admin" ? await idPhotoRefs(store, "booking") : new Map<string, IdPhotoRef[]>();
  return rows.map((r) => ({ ...toBooking(r), idPhotos: photos.get(r.id) ?? [] }));
}

/** Saves a request for the account just made. */
export async function addBooking(store: Store, now: string, userId: string, data: BookingData, photos: IdFile[] = []) {
  const n = (await store.one<{ n: number }>("SELECT COUNT(*) AS n FROM bookings"))!.n;
  const ref = `BK-${2001 + n}`;
  const id = crypto.randomUUID();
  await store.run(
    "INSERT INTO bookings (id, ref, status, user_id, data, specialised, created_at) VALUES (?,?,?,?,?,?,?)",
    id,
    ref,
    "requested",
    userId,
    JSON.stringify(data),
    needsSpecialist(data),
    now,
  );
  await saveIdPhotos(store, "booking", id, photos, now);
  await store.audit(now, data.owner.name, `Booked care (${ref}), ${PLANS.find((p) => p.id === data.plan)!.name} plan`);
  return ref;
}

const lastName = (name: string) => name.trim().split(/\s+/).at(-1) ?? name;

/** A new family's profile from the booking. Service contacts (desk, care lead, caller) come from an existing family. */
export async function profileFromBooking(store: Store, d: BookingData): Promise<FamilyProfile> {
  const first = await store.one<{ id: string }>("SELECT id FROM families ORDER BY n LIMIT 1");
  const service = first ? (await store.profile(first.id)).people : null;
  const staff = (role: string) => ({ name: "", role, since: "", checks: "", phone: service?.desk.phone ?? "" });
  const elder = (id: ElderId, p: ParentDetails) => ({
    id,
    relation: p.relation,
    call: p.call,
    name: p.name,
    banglaName: "",
    age: p.age,
    techLevel: p.techLevel as 1 | 2 | 3 | 4 | 5,
    conditions: [...p.conditions, ...p.otherConditions.split(/[,;\n]/).map((c) => c.trim())].filter(Boolean),
    allergies: p.allergies
      .split(/[,;\n]/)
      .map((a) => a.trim())
      .filter((a) => a && !/^(none|no|nil|n\/a)$/i.test(a)),
    medicines: [],
    instructions: [p.careNeeds].filter(Boolean),
    nextCompanionCall: "",
    phone: p.phone,
    mobility: p.mobility,
    memory: p.memory,
    assistance: p.assistance,
  });
  return {
    family: { name: `${lastName(d.owner.name)} family`, owner: d.owner.name, city: d.owner.city, home: `${d.home}, ${d.area}, Dhaka` },
    people: {
      manager: staff("Care manager"),
      backup: staff("Backup care manager"),
      caller: service?.caller ?? staff("Companion caller"),
      lead: service?.lead ?? staff("Care lead (nurse)"),
      desk: service?.desk ?? { name: "Shongeachi desk", phone: "" },
      neighbour: { name: "", phone: "", where: "", agreed: "" },
      daughter: { name: d.owner.name, where: `${d.owner.relation}, in ${d.owner.city}`, phone: d.owner.phone },
      son: { name: "", phone: "", where: "" },
    },
    elders: Object.fromEntries(bookedPeople(d).map((p, i) => [`e${i + 1}`, elder(`e${i + 1}`, p)])),
    emergency: {
      hospital: "",
      hospitalRoute: "",
      ambulance: "",
      keyHolder: "",
      decision: d.decisionMaker || d.owner.name,
      payer: d.owner.name,
      confirmed: "",
      reviewBy: "",
    },
    visits: [],
    checkExceptions: {},
    checkTimes: [],
    landmark: d.landmark,
    service: { visitLength: d.visitLength, extraHours: d.extraHours, timeOfDay: d.timeOfDay, companionGender: d.companionGender, notes: d.notes },
  };
}

/** A family id from its name, unique. */
async function familyId(store: Store, name: string) {
  const slug =
    name
      .toLowerCase()
      .replace(/ family$/, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 30) || "family";
  return (await store.one("SELECT 1 FROM families WHERE id = ?", slug)) ? `${slug}-${crypto.randomUUID().slice(0, 4)}` : slug;
}

/**
 * Whether this companion may become the main companion of one more family: the 10-parent limit,
 * and a specialised companion for parents who need one. Throws the reason if not.
 */
export async function checkCapacity(
  store: Store,
  carerId: string,
  opts: {
    specialised?: boolean;
    family?: string;
    /** How many people the family to take on has. Without it: the family's own count, or 2. */
    people?: number;
    /** Count other families' pending choices as taken places, except this booking's. */
    reserveExcept?: string;
  } = {},
) {
  const carer = await store.one<{ name: string; profile: string; created_at: Date }>(
    "SELECT name, profile, created_at FROM users WHERE id = ? AND role = 'carer' AND NOT disabled",
    carerId,
  );
  if (!carer) throw new Failure(404, "We can't find that care manager.");
  // Places are counted in people, not families: a family may have one person or several.
  const { n } = (await store.one<{ n: number }>(
    `SELECT COALESCE(SUM(${FAMILY_PEOPLE}), 0)::int AS n FROM carer_assignments a JOIN families f ON f.id = a.family_id
     WHERE a.user_id = ? AND a.main AND a.family_id <> ?`,
    carerId,
    opts.family ?? "",
  ))!;
  const held =
    opts.reserveExcept === undefined
      ? 0
      : (await store.one<{ n: number }>(
          `SELECT COALESCE(SUM(${BOOKING_PEOPLE}), 0)::int AS n FROM bookings k WHERE k.status = 'selected' AND k.carer_id = ? AND k.id <> ?`,
          carerId,
          opts.reserveExcept,
        ))!.n;
  const adding =
    opts.people ??
    (opts.family
      ? ((await store.one<{ n: number }>(`SELECT ${FAMILY_PEOPLE}::int AS n FROM families f WHERE f.id = ?`, opts.family))?.n ?? ELDERS_PER_FAMILY)
      : ELDERS_PER_FAMILY);
  if (Number(n) + Number(held) + Number(adding) > MAX_ELDERS)
    throw new Failure(
      409,
      `${carer.name} already looks after ${Number(n) + Number(held)} people. The limit is ${MAX_ELDERS}: choose someone else as main care manager.`,
    );
  if (opts.specialised && !isSpecialised(companionProfile(carer.profile, new Date(carer.created_at).toISOString().slice(0, 10))))
    throw new Failure(
      409,
      `These parents need a specialised companion. ${carer.name} is not one yet: choose a Senior Companion or someone trained in nursing, dementia or bedridden care.`,
    );
  return carer;
}

/** How many people a family (alias f) or a booking (alias k) has. Bookings from before any number could be booked had two. */
const FAMILY_PEOPLE = "(SELECT COUNT(*) FROM jsonb_object_keys((f.profile::jsonb) -> 'elders'))";
const BOOKING_PEOPLE = `COALESCE(jsonb_array_length((k.data::jsonb) -> 'people'), ${ELDERS_PER_FAMILY})`;

/** Companions a family may choose: in their line of work for these parents and with room for all of them. */
export async function candidatesFor(store: Store, userId: string): Promise<Candidate[]> {
  const row = await store.one<Row>("SELECT * FROM bookings WHERE user_id = ? AND status = 'approved' ORDER BY n DESC LIMIT 1", userId);
  if (!row) return [];
  const b = toBooking(row);
  const carers = await store.all<{ id: string; name: string; profile: string; created_at: Date; people: number }>(
    `SELECT u.id, u.name, u.profile, u.created_at,
       (SELECT COALESCE(SUM(${FAMILY_PEOPLE}), 0) FROM carer_assignments a JOIN families f ON f.id = a.family_id WHERE a.user_id = u.id AND a.main)::int
       + (SELECT COALESCE(SUM(${BOOKING_PEOPLE}), 0) FROM bookings k WHERE k.carer_id = u.id AND k.status = 'selected' AND k.id <> ?)::int AS people
     FROM users u WHERE u.role = 'carer' AND NOT u.disabled ORDER BY u.name`,
    b.id,
  );
  return carers
    .map((c) => ({ c, p: companionProfile(c.profile, new Date(c.created_at).toISOString().slice(0, 10)) }))
    // Full: already looking after (or promised to) as many parents as allowed.
    .filter(({ c }) => Number(c.people) + bookedPeople(b.data).length <= MAX_ELDERS)
    .filter(({ p }) => !b.specialised || isSpecialised(p))
    .map(({ c, p }) => ({
      id: c.id,
      name: c.name,
      level: LEVELS.find((l) => l.id === p.level)?.label ?? "Novice",
      gender: p.gender ?? "",
      area: p.area ?? "",
      sameArea: !!p.area && p.area === b.data.area,
      languages: p.languages ?? [],
      skills: p.skills ?? [],
      priorYears: p.priorYears ?? 0,
      about: (p.background ?? "").slice(0, 300),
      specialised: isSpecialised(p),
      availability: p.availability ?? "",
    }))
    .sort((x, y) => Number(y.sameArea) - Number(x.sameArea) || x.name.localeCompare(y.name));
}

async function bookingOf(store: Store, id: unknown, statuses: Booking["status"][] = ["requested", "approved", "selected"]) {
  const row = await store.one<Row>("SELECT * FROM bookings WHERE id = ?", text(id, 60));
  if (!row) throw new Failure(404, "We can't find that booking.");
  if (!statuses.includes(row.status)) throw new Failure(409, "This booking has already been decided.");
  return { ...toBooking(row), userId: row.user_id };
}

const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export const BOOKING_ACTIONS: Record<string, OfficeAction> = {
  /** The office accepts the booking after checking the family. The family may then choose a companion. */
  "booking.approve": {
    roles: ["admin"],
    async run({ store, user, now, notify, site }, input) {
      const b = await bookingOf(store, input.id, ["requested"]);
      await store.run("UPDATE bookings SET status = 'approved', decided_at = ?, decided_by = ? WHERE id = ?", now, user.name, b.id);
      await store.audit(now, user.name, `Approved ${b.ref} for ${b.data.owner.name}: the family may choose a companion`);
      notify?.(
        b.data.owner.email,
        "Your Shongeachi booking is approved",
        `Good news: we have approved booking ${b.ref}.\n\nSign in to see companions near your parents and choose the one you would like: ${site ?? ""}/#/signin`,
      );
    },
  },
  /** The family's choice. The office and the companion are told; the office then sets the interview and first visit. */
  "booking.choose": {
    roles: ["owner"],
    async run({ store, user, now, notify }, input) {
      const b = await bookingOf(store, input.id, ["approved"]);
      if (b.userId !== user.id) throw new Failure(403, "This is not your booking.");
      const carerId = text(input.carer, 60, "Choose a companion.");
      if (!(await candidatesFor(store, user.id)).some((c) => c.id === carerId))
        throw new Failure(409, "This companion is not available for your parents. Choose someone else.");
      const carer = await checkCapacity(store, carerId, { specialised: b.specialised, reserveExcept: b.id, people: bookedPeople(b.data).length });
      const contact = await store.one<{ contact: string }>("SELECT contact FROM users WHERE id = ?", carerId);
      await store.run("UPDATE bookings SET status = 'selected', carer = ?, carer_id = ? WHERE id = ?", carer.name, carerId, b.id);
      await store.audit(now, b.data.owner.name, `Chose ${carer.name} for ${b.ref}: the office will set the interview and first visit`);
      for (const admin of await store.all<{ contact: string }>("SELECT contact FROM users WHERE role = 'admin' AND NOT disabled"))
        notify?.(
          admin.contact,
          `${b.data.owner.name} chose a companion`,
          `${b.data.owner.name} chose ${carer.name} for ${joinNames(bookedPeople(b.data).map((p) => p.name))} (${b.ref}). Set the interview and the first visit in Office, Bookings.`,
        );
      if (contact)
        notify?.(
          contact.contact,
          "A family chose you",
          `A family in ${b.data.area} (${b.ref}) chose you as their care manager. The office will contact you to set a time to meet them and the first visit.`,
        );
      notify?.(
        b.data.owner.email,
        "We have your choice",
        `You chose ${carer.name}. The office will tell the companion and set a time to meet and the first visit. We will email you.`,
      );
    },
  },
  /** Makes the family from the booking, with its main companion and first visit. */
  "booking.confirm": {
    roles: ["admin"],
    async run({ store, user, now, notify, site }, input) {
      const b = await bookingOf(store, input.id);
      const visit = text(input.visit, 16, "Choose the day and time of the first visit.");
      if (!TIME.test(visit) || visit.slice(0, 10) <= now.slice(0, 10)) throw new Failure(400, "Choose a first visit from tomorrow.");
      const interview = text(input.interview, 16, b.carerId ? "Choose a time for the family to meet the companion." : undefined);
      if (interview && (!TIME.test(interview) || interview.slice(0, 10) <= now.slice(0, 10) || interview > visit))
        throw new Failure(400, "The interview must be from tomorrow, and before the first visit.");
      const mainId = text(input.carer, 60) || b.carerId;
      const main = await checkCapacity(store, text(mainId, 60, "Choose the main care manager."), {
        specialised: b.specialised,
        people: bookedPeople(b.data).length,
      });
      const backupId = text(input.backup, 60);
      if (backupId && backupId === mainId) throw new Failure(400, "The backup must be someone else.");
      const profile = await profileFromBooking(store, b.data);
      profile.visits = [
        {
          id: `v-${visit.slice(0, 10)}`,
          date: visit.slice(0, 10),
          time: visit.slice(11),
          carer: main.name,
          status: "scheduled",
          note: "First visit: getting to know your parents, recording their consent, a home safety check and their emergency card.",
        },
      ];
      const id = await familyId(store, profile.family.name);
      await store.createFamily(id, profile, { plan: b.data.plan, cycle: b.data.cycle });
      await store.run("INSERT INTO family_members (family_id, user_id) VALUES (?,?)", id, b.userId);
      await store.assignCarer(id, mainId, true, now.slice(0, 10));
      if (backupId) {
        const backup = await store.one<{ id: string }>("SELECT id FROM users WHERE id = ? AND role = 'carer' AND NOT disabled", backupId);
        if (!backup) throw new Failure(404, "We can't find that backup care manager.");
        await store.assignCarer(id, backupId, false, now.slice(0, 10));
      }
      const note = text(input.note, 500);
      await store.run(
        "UPDATE bookings SET status = 'confirmed', family_id = ?, decided_at = ?, decided_by = ?, visit = ?, interview = ?, carer = ?, carer_id = ?, note = ? WHERE id = ?",
        id,
        now,
        user.name,
        visit,
        interview,
        main.name,
        mainId,
        note,
        b.id,
      );
      await store.audit(
        now,
        user.name,
        `Confirmed ${b.ref}: the ${profile.family.name}, ${main.name} as care manager, first visit ${visit.replace("T", " ")}`,
        id,
      );
      notify?.(
        b.data.owner.email,
        "Your Shongeachi booking is confirmed",
        `Your care manager is ${main.name}.${interview ? ` You meet ${main.name} on ${interview.replace("T", " at ")} (Dhaka time).` : ""} The first visit is on ${visit.replace("T", " at ")} (Dhaka time).${note ? `\n\n${note}` : ""}\n\nSign in to see your family's page: ${site ?? ""}/#/signin`,
      );
      const carerContact = await store.one<{ contact: string }>("SELECT contact FROM users WHERE id = ?", mainId);
      if (carerContact)
        notify?.(
          carerContact.contact,
          "A first visit is set",
          `${profile.family.name} is now yours.${interview ? ` You meet the family on ${interview.replace("T", " at ")}.` : ""} The first visit is on ${visit.replace("T", " at ")} (Dhaka time).`,
        );
    },
  },
  "booking.decline": {
    roles: ["admin"],
    async run({ store, user, now, notify }, input) {
      const b = await bookingOf(store, input.id);
      const reason = text(input.reason, 500, "Write the reason. It is sent to the family.");
      await store.run("UPDATE bookings SET status = 'declined', decided_at = ?, decided_by = ?, note = ? WHERE id = ?", now, user.name, reason, b.id);
      await store.audit(now, user.name, `Declined ${b.ref}`);
      notify?.(
        b.data.owner.email,
        "Your Shongeachi booking",
        `We are sorry: we can't take your booking ${b.ref}.\n\n${reason}\n\nCall the desk if you would like to talk about it.`,
      );
    },
  },
};
