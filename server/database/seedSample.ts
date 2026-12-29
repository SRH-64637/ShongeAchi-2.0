/*
  Fills a database with the sample accounts, families, applicants and history. Demo mode, `npm run seed` and the tests only.
*/
import type { ApplicationData } from "../../src/data/companions.ts";
import type { Draft } from "../../src/data/types.ts";
import { hashPassword } from "../auth/passwords.ts";
import { SAMPLE_FAMILIES, SAMPLE_PASSWORD, USERS } from "./sampleAccounts.ts";
import type { Store } from "./store.ts";

/** Hashed once per server start, not on every demo reset. */
const seedHashes: Record<string, Promise<string>> = {};

/**
 * Adds any sample or test account that is missing, with the sample password. Existing rows are
 * left alone, except that one with no password yet gets the sample one.
 */
export async function seedUsers(store: Store) {
  for (const u of USERS) {
    const hash = await (seedHashes[u.id] ??= hashPassword(SAMPLE_PASSWORD));
    await store.run(
      `INSERT INTO users (id, name, contact, role, title, profile, username, password_hash) VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT (id) DO UPDATE SET password_hash = COALESCE(users.password_hash, excluded.password_hash), username = COALESCE(users.username, excluded.username),
         profile = CASE WHEN users.profile LIKE '%"level"%' THEN users.profile ELSE excluded.profile END`,
      u.id,
      u.name,
      u.contact,
      u.role,
      u.title,
      JSON.stringify(u.profile ?? {}),
      u.id,
      hash,
    );
  }
}

/** Two sample applicants: one waiting for an interview, one interviewed and nearly checked. */
async function seedApplications(store: Store) {
  const base: Omit<ApplicationData, "name" | "nid" | "dob" | "phone" | "email" | "area" | "background" | "priorYears" | "skills"> = {
    gender: "Woman",
    address: "Dhaka (sample address)",
    languages: ["Bangla"],
    education: "Higher secondary (HSC)",
    availability: "Full time",
    references: [
      { name: "Sample Reference One", relation: "Former employer", phone: "+880 1325-226304" },
      { name: "Sample Reference Two", relation: "Teacher at caregiver course", phone: "+880 1991-279067" },
    ],
    emergencyContact: { name: "Sample Contact", phone: "+880 1640-201102" },
    why: "I looked after my own grandmother and want to do this work properly. (Sample.)",
  };
  const sample: [string, string, ApplicationData, string, Record<string, boolean>, string][] = [
    [
      "AP-1001",
      "interviewed",
      {
        ...base,
        name: "Mariam Begum",
        nid: "1985765432109",
        dob: "1985-09-03",
        phone: "+880 1956-164510",
        email: "mariam.applicant@example.com",
        area: "Mirpur",
        background: "Six years as a home nurse's assistant in Mirpur, two with a stroke patient. (Sample.)",
        priorYears: 6,
        skills: ["First aid", "Caregiver or nursing training", "Stroke or bedridden care", "Helping someone walk or move safely"],
      },
      "2026-12-02T10:00",
      { id: true, references: true, interview: true, police: false },
      "Calm, clear answers. Police clearance applied for on 2 Dec. (Sample.)",
    ],
    [
      "AP-1002",
      "interview",
      {
        ...base,
        name: "Sumaiya Islam",
        nid: "7712345098",
        dob: "1999-04-18",
        phone: "+880 1595-851450",
        email: "sumaiya.applicant@example.com",
        area: "Uttara",
        background: "Just finished a six-month caregiver course. Volunteered at an old people's home in Uttara. (Sample.)",
        priorYears: 0,
        skills: ["First aid", "Caregiver or nursing training"],
      },
      "2026-12-08T12:00",
      {},
      "",
    ],
  ];
  for (const [ref, status, data, interview, checks, notes] of sample)
    await store.run(
      "INSERT INTO applications (id, ref, status, email, interview, data, checks, notes, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
      `sample-${ref}`,
      ref,
      status,
      data.email,
      interview,
      JSON.stringify(data),
      JSON.stringify(checks),
      notes,
      "2026-11-30T16:20",
    );
}

/** The sample families with everything that belongs to them. The database must have no families yet. */
export async function seedData(store: Store) {
  for (const f of SAMPLE_FAMILIES) {
    await store.createFamily(f.id, f.profile, { check: "received" });
    for (const userId of f.members) await store.run("INSERT INTO family_members (family_id, user_id) VALUES (?,?) ON CONFLICT DO NOTHING", f.id, userId);
    for (const [userId, main, since] of f.companions) await store.assignCarer(f.id, userId, main, since);
    for (const [i, item] of f.items.entries()) {
      await store.saveItem(f.id, item, i);
      for (const h of item.history) await store.addHistory(f.id, item.id, h.at, h.who, h.what);
    }
    for (const [i, line] of f.ledger.entries()) await store.addLedger(f.id, line, i);
    for (const elder of Object.values(f.profile.elders))
      for (const m of elder.medicines)
        await store.run(
          "INSERT INTO medicines (family_id, elder, name, dose, timing, source, confirmed_by) VALUES (?,?,?,?,?,?,?)",
          f.id,
          elder.id,
          m.name,
          m.dose,
          m.timing,
          m.source,
          m.confirmedBy,
        );
  }

  await seedApplications(store);
  // Two companions on duty, near their families, for the office's map.
  for (const [userId, lat, lng, at] of [
    ["rumana", 23.7651, 90.3548, "2026-12-04T09:08"],
    ["shahana", 23.7429, 90.3781, "2026-12-04T08:51"],
  ] as const)
    await store.run("INSERT INTO locations (user_id, lat, lng, accuracy, at) VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING", userId, lat, lng, 25, at);

  // The rest of the sample history belongs to the Rahman family.
  const r = "rahman";
  const draft: Draft = {
    id: "d-losartan",
    elder: "amma",
    date: "2026-11-28",
    doctor: "Dr. Haider (sample)",
    patientName: "Rokeya Rahman",
    medicines: [
      { name: "Losartan 50 mg", dose: "1 tablet", timing: "Morning", duration: "Continue", written: "Tab. Losartan 50, 1 + 0 + 0, continue", unclear: false },
    ],
    instructions: [],
    warnings: [],
    image: "",
  };
  await store.run("INSERT INTO drafts (family_id, id, elder, data) VALUES (?,?,?,?)", r, draft.id, draft.elder, JSON.stringify(draft));

  for (const [family, elder, name, date] of [
    [r, "amma", "Prescription, Dr. Haider (sample)", "2026-11-28"],
    [r, "amma", "HbA1c report", "2026-07-14"],
    [r, "abba", "ECG report", "2026-10-14"],
    [r, "abba", "Prescription, cardiologist", "2026-10-14"],
    ["chowdhury", "amma", "Eye examination, right eye", "2026-11-02"],
  ])
    await store.run("INSERT INTO documents (family_id, elder, name, date) VALUES (?,?,?,?)", family, elder, name, date);

  for (const [elder, text] of [
    ["amma", "Is the knee pain a reason to change anything?"],
    ["amma", "Can the night Metformin be taken with dinner?"],
    ["abba", "Should he see a hearing specialist again?"],
  ])
    await store.run("INSERT INTO questions (family_id, elder, text) VALUES (?,?,?)", r, elder, text);

  await store.run("INSERT INTO pauses (family_id, from_date, to_date, reason) VALUES (?,?,?,?)", r, "2026-11-20", "2026-11-22", "Visiting her sister");
  await store.run(
    "INSERT INTO complaints (family_id, id, text, raised, status, position) VALUES (?,?,?,?,?,?)",
    r,
    "C-014",
    "Nobody told us about the missed visit until the evening.",
    "2026-11-18",
    "Resolved 19 Nov. We now message you within an hour of knowing.",
    0,
  );
  for (const elder of ["amma", "abba"])
    await store.run(
      "INSERT INTO card_views (family_id, elder, at, place) VALUES (?,?,?,?)",
      r,
      elder,
      elder === "amma" ? "2026-11-28T11:20" : "2026-11-28T11:22",
      "Dhaka. Rumana testing the new card",
    );

  for (const [at, who, what] of [
    ["2026-11-28T11:15", "Rumana Akter", "Recorded consent: emergency page, witnessed"],
    ["2026-12-02T11:05", "Rumana Akter", "Opened Rahman visit offline"],
    ["2026-12-02T15:10", "Nasrin Sultana", "Approved Rahman visit report"],
  ])
    await store.audit(at, who, what, r);
}
