/* The audit log for the office: newest first, with each entry's family and the role of who did it. */
import { actorOf, isEssential, type AuditRow } from "../../src/data/audit.ts";
import type { Store } from "../database/index.ts";

/** How many of the latest entries the office can search. */
export const AUDIT_LIMIT = 2000;

export async function auditLog(store: Store): Promise<AuditRow[]> {
  const rows = await store.all<{ n: number; at: string; who: string; what: string; family: string | null; role: string | null }>(
    `SELECT a.n, a.at, a.who, a.what, f.name AS family,
       (SELECT u.role FROM users u WHERE u.name = a.who ORDER BY u.created_at LIMIT 1) AS role
     FROM audit a LEFT JOIN families f ON f.id = a.family_id
     ORDER BY a.n DESC LIMIT ${AUDIT_LIMIT}`,
  );
  return rows.map((r) => ({
    n: Number(r.n),
    at: r.at,
    who: r.who,
    what: r.what,
    family: r.family,
    actor: actorOf(r.who, r.role),
    essential: isEssential(r.what),
  }));
}
