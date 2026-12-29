/*
  For the administrator: which family is on which plan, what they used of it this month, and when it
  renews. A search and filters by family and plan.
*/
import { useState } from "react";
import { PLANS, renewalAfter } from "../../data/plans";
import { TODAY } from "../../data/seed";
import type { FamilyAdmin } from "../../data/types";
import { dayLong, daysBetween, usd } from "../../lib/format";
import { useStore } from "../../state/store";
import { cx, Field, inputClass, PanelHeader, Status, type Tone } from "../ui";

const ROLE_LABEL: Record<string, string> = { owner: "Owner", member: "Member", viewer: "Viewer" };
const CYCLES = { monthly: "Monthly", quarterly: "Every 3 months", yearly: "Yearly" } as const;

function status(f: FamilyAdmin, renews: string): { tone: Tone; label: string } {
  if (f.cancelled) return { tone: "off", label: `Cancelled: ends ${dayLong(renews)}` };
  if (f.pausedFrom) return { tone: "wait", label: `Paused from ${dayLong(f.pausedFrom)}` };
  const next = PLANS.find((p) => p.id === f.nextPlan);
  if (next) return { tone: "wait", label: `Moves to ${next.name} on ${dayLong(renews)}` };
  return { tone: "ok", label: "Active" };
}

/** "3 of 4" with a bar; over the plan is shown in red, with words as well as colour. */
function Used({ used, included, unit }: { used: number; included: number; unit: "visits" | "hours" }) {
  const over = used > included;
  const share = included ? Math.min(1, used / included) : used ? 1 : 0;
  return (
    <div className="min-w-0">
      <p className={cx("tnum text-sm", over && "font-semibold text-rose")}>
        {unit === "visits" ? `${used} of ${included} visits` : `${used} of ${included} hours`}
        {over && <span className="block text-xs">{`${used - included} over the plan`}</span>}
      </p>
      <div className="mt-1 h-1.5 w-full max-w-40 rounded-full bg-line" aria-hidden>
        <div className={cx("h-full rounded-full", over ? "bg-rose" : "bg-plum")} style={{ width: `${share * 100}%` }} />
      </div>
    </div>
  );
}

export function PlanUsage() {
  const { state } = useStore();
  const [search, setSearch] = useState("");
  const [family, setFamily] = useState("");
  const [plan, setPlan] = useState("");

  const month = TODAY.slice(0, 7);
  const renews = renewalAfter(TODAY);
  const left = daysBetween(TODAY, renews);
  // The family's users: the owner first, then members and viewers.
  const users = (f: FamilyAdmin) => [...f.members].sort((a, b) => Number(b.role === "owner") - Number(a.role === "owner"));

  const words = search.trim().toLowerCase();
  const shown = state.allFamilies.filter((f) => {
    const p = PLANS.find((x) => x.id === f.plan);
    return (
      (!family || f.id === family) &&
      (!plan || f.plan === plan) &&
      (!words || `${f.name} ${f.city} ${f.members.map((m) => m.name).join(" ")} ${p?.name ?? ""} ${p?.bangla ?? ""}`.toLowerCase().includes(words))
    );
  });
  const filtered = Boolean(words || family || plan);

  return (
    <>
      <PanelHeader
        title="Families and their plans"
        aside={<span className="text-xs text-mauve">{`This month so far. Every plan renews on ${dayLong(renews)}, in ${left} days.`}</span>}
      />
      <ul className="flex flex-wrap gap-2 border-t border-line px-4 pt-3 sm:px-6" aria-label="Families on each plan">
        {PLANS.map((p) => (
          <li key={p.id} className="rounded-full border border-line px-3 py-1 text-sm">
            <span className="font-semibold">{p.name}</span>{" "}
            <span className="tnum text-mauve">{`${state.allFamilies.filter((f) => f.plan === p.id).length} families, ${usd(p.price)} a month`}</span>
          </li>
        ))}
      </ul>

      <div className="grid grid-cols-1 gap-3 px-4 py-4 sm:grid-cols-2 sm:px-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Field label="Search">
          {(id) => (
            <input
              id={id}
              type="search"
              className={inputClass}
              placeholder="A family, user, city or plan"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          )}
        </Field>
        <Field label="Family">
          {(id) => (
            <select id={id} className={inputClass} value={family} onChange={(e) => setFamily(e.target.value)}>
              <option value="">Every family</option>
              {state.allFamilies.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Plan">
          {(id) => (
            <select id={id} className={inputClass} value={plan} onChange={(e) => setPlan(e.target.value)}>
              <option value="">Every plan</option>
              {PLANS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2 lg:col-span-3">
          <p role="status" className="text-xs text-mauve">{`${shown.length} of ${state.allFamilies.length} families`}</p>
          {filtered && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setFamily("");
                setPlan("");
              }}
              className="text-sm font-semibold text-plum underline"
            >
              Clear search and filters
            </button>
          )}
        </div>
      </div>

      {!shown.length && (
        <p className="border-t border-line px-4 py-3 text-sm sm:px-6">
          {state.allFamilies.length ? "No family matches. Try fewer words or another filter." : "No families yet."}
        </p>
      )}

      <ul className="divide-y divide-line border-t border-line">
        {shown.map((f) => {
          const p = PLANS.find((x) => x.id === f.plan) ?? PLANS[0];
          const used = f.usage[month] ?? { visits: 0, hours: 0 };
          const s = status(f, renews);
          return (
            <li
              key={f.id}
              className="grid grid-cols-1 gap-x-6 gap-y-3 px-4 py-4 sm:grid-cols-2 sm:px-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.9fr)]"
            >
              <div className="min-w-0">
                <p className="font-semibold">{f.name}</p>
                {f.city && <p className="text-xs text-mauve">{f.city}</p>}
                <ul className="mt-1 space-y-0.5 text-xs" aria-label={`Users of the ${f.name}`}>
                  {users(f).map((m) => (
                    <li key={m.id}>
                      <span className="font-semibold">{m.name}</span> <span className="text-mauve">{ROLE_LABEL[m.role] ?? m.role}</span>
                    </li>
                  ))}
                  {!f.members.length && <li className="text-mauve">No users yet</li>}
                </ul>
              </div>
              <div className="min-w-0">
                <p className="text-sm">
                  <span className="font-semibold">{p.name}</span>{" "}
                  <span className="tnum text-mauve">{`${usd(p.price)} a month`}</span>
                  <span className="block text-xs text-mauve">{`Billed: ${CYCLES[f.cycle]}`}</span>
                </p>
                <Status tone={s.tone} className="mt-1">
                  {s.label}
                </Status>
              </div>
              <div>
                <p className="mb-0.5 text-xs font-semibold text-mauve">Visits</p>
                <Used used={used.visits} included={p.visits} unit="visits" />
              </div>
              <div>
                <p className="mb-0.5 text-xs font-semibold text-mauve">Flexible hours</p>
                <Used used={used.hours} included={p.hours} unit="hours" />
              </div>
              <div>
                <p className="mb-0.5 text-xs font-semibold text-mauve">Renews</p>
                <p className="tnum text-sm">{f.cancelled ? "Does not renew" : dayLong(renews)}</p>
                {!f.cancelled && <p className="tnum text-xs text-mauve">{`in ${left} days`}</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
