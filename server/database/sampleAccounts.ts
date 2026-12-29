/*
  Who is in the demo: the sample people, their password and the two sample families. Demo mode only, never added in production.
  The families' own records are in src/data/seed.ts (Rahman) and src/data/chowdhury.ts.
*/
import { CHOWDHURY, CHOWDHURY_ITEMS, CHOWDHURY_LEDGER } from "../../src/data/chowdhury.ts";
import type { CompanionProfile } from "../../src/data/companions.ts";
import type { Role } from "../../src/data/rules.ts";
import { ITEMS, LEDGER, RAHMAN } from "../../src/data/seed.ts";
import type { CareItem, FamilyProfile, LedgerLine } from "../../src/data/types.ts";

export const USERS: { id: string; name: string; contact: string; role: Role; title: string; profile?: CompanionProfile }[] = [
  { id: "nadia", name: "Nadia Rahman", contact: "nadia@example.com", role: "owner", title: "Daughter in Toronto, owner" },
  { id: "tanvir", name: "Tanvir Rahman", contact: "tanvir@example.com", role: "member", title: "Son in Dubai, member" },
  { id: "shirin", name: "Shirin Karim", contact: "shirin@example.com", role: "viewer", title: "Aunt, viewer" },
  { id: "farhan", name: "Farhan Chowdhury", contact: "farhan@example.com", role: "owner", title: "Son in London, owner" },
  {
    id: "rumana",
    name: "Rumana Akter",
    contact: "rumana@example.com",
    role: "carer",
    title: "Care manager",
    profile: {
      phone: "+880 1396-203929",
      checks: "ID and two references checked. Police verification received.",
      level: "senior",
      joined: "2021-03-01",
      nid: "1990123456789",
      dob: "1988-06-12",
      gender: "Woman",
      address: "House 12, Road 4, Lalmatia, Dhaka (sample address)",
      area: "Lalmatia",
      languages: ["Bangla", "English"],
      education: "Diploma in nursing or health",
      background: "Eight years as a ward assistant at a private hospital in Dhanmondi, then home care for two families before joining. (Sample.)",
      priorYears: 8,
      skills: ["First aid", "Caregiver or nursing training", "Dementia care", "Diabetes and blood pressure checks", "Hospital admissions and paperwork"],
      availability: "Full time",
      emergencyContact: { name: "Kamal Hossain (husband)", phone: "+880 1377-382519" },
    },
  },
  {
    id: "shahana",
    name: "Shahana Parvin",
    contact: "shahana@example.com",
    role: "carer",
    title: "Care manager",
    profile: {
      phone: "+880 1824-202587",
      checks: "ID and two references checked. Police verification received.",
      level: "experienced",
      joined: "2024-02-15",
      nid: "5512345678",
      dob: "1993-01-20",
      gender: "Woman",
      address: "Flat 3B, Road 2, Mohammadpur, Dhaka (sample address)",
      area: "Mohammadpur",
      languages: ["Bangla"],
      education: "Higher secondary (HSC)",
      background: "Three years caring for her grandmother after a stroke, then a caregiver course. (Sample.)",
      priorYears: 3,
      skills: ["First aid", "Stroke or bedridden care", "Helping someone walk or move safely"],
      availability: "Full time",
      emergencyContact: { name: "Rina Parvin (sister)", phone: "+880 1488-461072" },
    },
  },
  { id: "imran", name: "Imran", contact: "imran@example.com", role: "desk", title: "Desk operator" },
  { id: "nasrin", name: "Nasrin Sultana", contact: "nasrin@example.com", role: "lead", title: "Care lead (nurse)" },
  { id: "admin", name: "Administrator", contact: "admin@example.com", role: "admin", title: "Administrator" },
  // Test accounts for demo mode (see README, "Testing").
  { id: "testuser", name: "Test User", contact: "user@test.com", role: "owner", title: "Test account: family user (owner)" },
  {
    id: "testcompanion",
    name: "Test Companion",
    contact: "companion@test.com",
    role: "carer",
    title: "Test account: companion (care manager)",
    profile: {
      phone: "+880 1756-283537",
      checks: "Test account. Nothing was checked.",
      level: "novice",
      joined: "2026-12-01",
      area: "Dhanmondi",
      languages: ["Bangla", "English"],
      priorYears: 0,
      skills: ["First aid"],
      availability: "Part time",
    },
  },
];

/** The password of every sample and test account (demo mode only). Never used in production. */
export const SAMPLE_PASSWORD = "Shongeachi@2026";

type SampleFamily = { id: string; profile: FamilyProfile; items: CareItem[]; ledger: LedgerLine[]; members: string[]; companions: [string, boolean, string][] };
/** Who belongs to which sample family, and which companions serve it. Rumana and Shahana serve both. */
export const SAMPLE_FAMILIES: SampleFamily[] = [
  {
    id: "rahman",
    profile: RAHMAN,
    items: ITEMS,
    ledger: LEDGER,
    members: ["nadia", "tanvir", "shirin", "testuser"],
    companions: [
      ["rumana", true, "2026-10-01"],
      ["shahana", false, "2026-10-01"],
      ["testcompanion", false, "2026-12-01"],
    ],
  },
  {
    id: "chowdhury",
    profile: CHOWDHURY,
    items: CHOWDHURY_ITEMS,
    ledger: CHOWDHURY_LEDGER,
    members: ["farhan"],
    companions: [
      ["rumana", true, "2026-09-01"],
      ["shahana", false, "2026-09-01"],
      ["testcompanion", false, "2026-12-01"],
    ],
  },
];
