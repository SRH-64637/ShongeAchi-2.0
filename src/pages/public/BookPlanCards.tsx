/*
  Booking, step 1: choose a plan and how often to pay.
*/
import { Check } from "lucide-react";
import { cx, Segmented } from "../../components/ui";
import { monthlyFee } from "../../data/booking";
import { EXTRAS, PLAN_ROWS, PLANS } from "../../data/plans";
import type { Cycle, PlanId } from "../../data/types";
import { usd } from "../../lib/format";

export function BookPlanCards({ plan, cycle, onPlan, onCycle }: { plan: PlanId; cycle: Cycle; onPlan: (p: PlanId) => void; onCycle: (c: Cycle) => void }) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-[60ch] text-sm text-mauve">
          Prices are a month for one person. Each more person in the same home adds 35% of that. They are provisional while we test the service.
        </p>
        <Segmented
          label="How often you pay"
          value={cycle}
          onChange={onCycle}
          options={[
            { value: "monthly", label: "Monthly" },
            { value: "quarterly", label: "Quarterly, 3% off" },
            { value: "yearly", label: "Yearly, 5% off" },
          ]}
        />
      </div>
      <fieldset>
        <legend className="sr-only">Choose a plan</legend>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          {PLANS.map((p) => (
            <label
              key={p.id}
              className={cx(
                "flex cursor-pointer flex-col rounded-panel border-2 bg-white p-4 has-focus-visible:outline-3 has-focus-visible:outline-plum",
                plan === p.id ? "border-plum" : "border-line hover:border-line-strong",
              )}
            >
              <input type="radio" name="plan" aria-label={p.name} className="sr-only" checked={plan === p.id} onChange={() => onPlan(p.id)} />
              <span className="flex items-start justify-between gap-2">
                <span>
                  <span className="display block text-2xl">
                    {p.name}{" "}
                    <span lang="bn" className="text-base text-mauve">
                      {p.bangla}
                    </span>
                  </span>
                  <span className="block text-xs text-mauve">"{p.meaning}"</span>
                </span>
                <span
                  className={cx(
                    "grid size-6 shrink-0 place-items-center rounded-full border-2",
                    plan === p.id ? "border-plum bg-plum text-cream" : "border-line-strong",
                  )}
                >
                  {plan === p.id && <Check aria-hidden className="size-4" />}
                </span>
              </span>
              <span className="tnum display mt-2 block text-3xl">
                {usd(monthlyFee(p.id, cycle, 1))} <span className="text-sm font-normal">a month</span>
              </span>
              <span className="mt-1 block text-sm font-semibold">{p.forWhom}</span>
              <span className="mt-2 block text-sm">{p.summary}</span>
              {p.adds && <span className="mt-2 block rounded-control bg-plum-tint px-2 py-1.5 text-xs">{p.adds}</span>}
              <dl className="mt-3 divide-y divide-line border-t border-line text-sm">
                {PLAN_ROWS.map((row) => (
                  <div key={row.label} className="flex justify-between gap-3 py-1.5">
                    <dt className="text-mauve">{row.label}</dt>
                    <dd className="text-right font-semibold">{row.get(p)}</dd>
                  </div>
                ))}
              </dl>
            </label>
          ))}
        </div>
      </fieldset>
      <details className="rounded-control border border-line bg-white p-3 text-sm">
        <summary className="cursor-pointer font-semibold">One-time and extra charges</summary>
        <dl className="mt-2">
          {EXTRAS.map((x) => (
            <div key={x.item} className="flex justify-between gap-4 border-t border-line py-2">
              <dt>
                <span className="block font-semibold">{x.item}</span>
                <span className="block text-mauve">{x.includes}</span>
              </dt>
              <dd className="tnum shrink-0 font-bold">{x.price}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}
