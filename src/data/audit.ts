/*
  The audit log as the office reads it. Every entry is still written and kept (FR-66); the office
  sees the essential ones first: money, sensitive reads, accounts, plans, medicines, emergencies.
  Routine entries (sign-ins, a person's own account settings, steps of work) are one tick away.
*/

/** One audit entry with the family it is about and the role of who did it. */
export interface AuditRow {
  n: number;
  at: string;
  who: string;
  what: string;
  /** The family's name, or null when the entry is not about one family. */
  family: string | null;
  /** Who did it, as a role label (see ACTOR_LABELS). */
  actor: string;
  essential: boolean;
}

const ROUTINE = [
  /^Signed in/,
  /^Changed their (password|username)$/,
  /^Changed their name from /,
  /^Stopped sharing their location$/,
  /^Sent a visit record$/,
  /^Desk case /,
  /^Updated the checks for /,
  /: (Asked for help|Booked|Checked and confirmed)\.$/,
  /: Done\. Proof: /,
];

export const isEssential = (what: string) => !ROUTINE.some((r) => r.test(what));

export const ACTOR_LABELS: Record<string, string> = {
  owner: "Family owner",
  member: "Family member",
  viewer: "Family viewer",
  carer: "Care manager",
  desk: "Desk",
  lead: "Care lead",
  admin: "Administrator",
};

/** Entries written by something other than a signed-in account. */
const NOT_ACCOUNTS: Record<string, string> = {
  Shongeachi: "System",
  Public: "Public",
  "Parents' phone": "Parents",
  "Administrator (command line)": "Administrator",
};

export const actorOf = (who: string, role: string | null) => NOT_ACCOUNTS[who] ?? (role ? (ACTOR_LABELS[role] ?? role) : "Applicant or visitor");
