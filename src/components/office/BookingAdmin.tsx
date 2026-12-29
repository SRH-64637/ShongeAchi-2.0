/*
  Office, administrator: bookings from the public form. Confirming one makes the family, assigns
  its care managers and books the first visit (server/services/booking.ts). A booking that needs a
  specialised companion can only go to one; nobody can take more than 10 parents.
*/
import { useState, type ReactNode } from "react";
import {
  bookedPeople,
  monthlyFee,
  personPhotoKey,
  PHONE_USE,
  specialistReason,
  VISIT_LENGTHS,
  type Booking,
  type IdPhotoRef,
  type ParentDetails,
} from "../../data/booking";
import { isSpecialised, LEVELS, MAX_ELDERS } from "../../data/companions";
import { joinNames } from "../../data/elders";
import { PLANS } from "../../data/plans";
import type { CarerAdmin } from "../../data/types";
import { dayLong, dhakaStamp, stamp, time } from "../../lib/format";
import { useStore } from "../../state/store";
import { Load } from "./CompanionAdmin";
import { Button, cx, inputClass, PanelHeader } from "../ui";
import { IdPhotoLink } from "./IdPhotoLink";
import { Tel } from "../ui/Tel";

const STATUS: Record<Booking["status"], string> = {
  requested: "Waiting for approval",
  approved: "Family is choosing",
  selected: "Companion chosen: set the schedule",
  confirmed: "Confirmed",
  declined: "Declined",
};
/** The start of the time of day the family asked for. */
const startOf = (timeOfDay: string) => (timeOfDay.startsWith("Afternoon") ? "14:00" : timeOfDay.startsWith("Evening") ? "17:00" : "10:00");

function Pairs({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[9rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
      {rows
        .filter(([, v]) => v)
        .map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-mauve">{k}</dt>
            <dd className="break-words whitespace-pre-line">{v}</dd>
          </div>
        ))}
    </dl>
  );
}

function Parent({ title, p, photos, who }: { title: string; p: ParentDetails; photos: IdPhotoRef[]; who: string }) {
  const reason = specialistReason(p);
  return (
    <div>
      <h5 className="font-semibold">
        <span>{title}</span>
        {reason && <span className="ml-2 rounded-full bg-amber-tint px-2 text-xs font-semibold">{`Specialised: ${reason}`}</span>}
      </h5>
      <Pairs
        rows={[
          ["Name", `${p.name} (${p.call}), ${p.age}`],
          ["National ID", p.nid ?? "Not given"],
          ["ID card photo", <IdPhotoLink photos={photos} who={who} />],
          ["Phone", p.phone && <Tel number={p.phone} />],
          ["Conditions", [...p.conditions, p.otherConditions].filter(Boolean).join(", ") || "None given"],
          ["Allergies", p.allergies],
          ["Moving about", p.mobility],
          ["Memory", p.memory],
          ["Help needed", p.assistance.join(", ")],
          ["Special care", p.careNeeds],
          ["Phone use", PHONE_USE.find((u) => u.level === p.techLevel)?.label ?? ""],
        ]}
      />
    </div>
  );
}

function carerLabel(c: CarerAdmin) {
  const level = LEVELS.find((l) => l.id === c.profile.level)?.label ?? "Novice";
  return `${c.name}, ${level}, ${c.profile.area || "area not set"}, ${c.elders} of ${MAX_ELDERS} parents${isSpecialised(c.profile) ? ", specialised" : ""}`;
}

function Confirm({ b }: { b: Booking }) {
  const { state, act, toast, nowStamp } = useStore();
  // Who can take it: room for two more parents, and trained for it when it needs that.
  const fits = (c: CarerAdmin) => c.elders + 2 <= MAX_ELDERS && (!b.specialised || isSpecialised(c.profile));
  const ranked = [...state.carers].sort(
    (x, y) => Number(fits(y)) - Number(fits(x)) || Number(y.profile.area === b.data.area) - Number(x.profile.area === b.data.area) || x.elders - y.elders,
  );
  const [carer, setCarer] = useState(b.carerId || (ranked.find(fits)?.id ?? ""));
  const [backup, setBackup] = useState("");
  const tomorrow = nowStamp.slice(0, 10) < b.data.firstVisit ? b.data.firstVisit : "";
  const [visit, setVisit] = useState(tomorrow ? `${tomorrow}T${startOf(b.data.timeOfDay)}` : "");
  const [interview, setInterview] = useState("");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const chosen = state.carers.find((c) => c.id === carer);
  const run = async (name: string, input: object, done: string) => {
    setBusy(true);
    if (await act(name, { id: b.id, ...input })) toast(done);
    setBusy(false);
  };

  return (
    <div className="mt-4 grid gap-4 border-t border-line pt-4 md:grid-cols-2">
      {b.status === "requested" && (
        <div className="space-y-2">
          <h5 className="text-sm font-semibold">Check the national ID numbers, then approve</h5>
          <p className="text-sm">Once approved, the family can see companions near their parents and choose one. You and the companion are told when they do.</p>
          <Button size="sm" disabled={busy} onClick={() => void run("booking.approve", {}, "Approved. The family has been emailed and can now choose a companion.")}>
            Approve the booking
          </Button>
        </div>
      )}
      {b.status === "approved" && (
        <div className="space-y-2">
          <h5 className="text-sm font-semibold">Approved</h5>
          <p className="text-sm">Waiting for the family to choose a companion. You will be emailed when they do.</p>
        </div>
      )}
      {b.status === "selected" && (
      <div className="space-y-3">
        <h5 className="text-sm font-semibold">{`The family chose ${b.carer}. Set the interview and first visit`}</h5>
        <div>
          <label className="block text-sm font-semibold" htmlFor={`main-${b.id}`}>
            Care manager
          </label>
          <select id={`main-${b.id}`} className={inputClass} value={carer} onChange={(e) => setCarer(e.target.value)}>
            <option value="">Choose</option>
            {ranked.map((c) => (
              <option key={c.id} value={c.id} disabled={!fits(c)}>
                {carerLabel(c)}
              </option>
            ))}
          </select>
          {chosen && (
            <div className="mt-1">
              <Load elders={chosen.elders + 2} />
              <p className="text-xs text-mauve">With this family</p>
            </div>
          )}
          {b.specialised && <p className="mt-1 text-xs text-mauve">This family needs a specialised companion. Others can't be chosen.</p>}
        </div>
        <div>
          <label className="block text-sm font-semibold" htmlFor={`backup-${b.id}`}>
            Backup (optional)
          </label>
          <select id={`backup-${b.id}`} className={inputClass} value={backup} onChange={(e) => setBackup(e.target.value)}>
            <option value="">No backup yet</option>
            {state.carers
              .filter((c) => c.id !== carer)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {carerLabel(c)}
                </option>
              ))}
          </select>
        </div>
        <div>
          <label className="block text-sm font-semibold" htmlFor={`interview-${b.id}`}>
            Interview: the family meets the companion (Dhaka time)
          </label>
          <input id={`interview-${b.id}`} type="datetime-local" className={`${inputClass} max-w-64`} value={interview} onChange={(e) => setInterview(e.target.value)} />
        </div>
        <div>
          <label className="block text-sm font-semibold" htmlFor={`visit-${b.id}`}>
            First visit (Dhaka time)
          </label>
          <input id={`visit-${b.id}`} type="datetime-local" className={`${inputClass} max-w-64`} value={visit} onChange={(e) => setVisit(e.target.value)} />
        </div>
        <div>
          <label className="block text-sm font-semibold" htmlFor={`note-${b.id}`}>
            Note to the family (optional)
          </label>
          <textarea id={`note-${b.id}`} rows={2} className={`${inputClass} py-2`} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <Button
          size="sm"
          disabled={busy || !carer || !visit || !interview}
          onClick={() => void run("booking.confirm", { carer, backup, visit, interview, note }, "Confirmed. The family's page is live and they have been emailed.")}
        >
          Confirm the schedule
        </Button>
      </div>
      )}
      <div>
        <label className="block text-sm font-semibold" htmlFor={`decline-${b.id}`}>
          Can't take it
        </label>
        <textarea
          id={`decline-${b.id}`}
          rows={2}
          className={`${inputClass} py-2`}
          placeholder="Reason. It is emailed to the family."
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <Button
          className="mt-2"
          size="sm"
          variant="secondary"
          disabled={busy || !reason.trim()}
          onClick={() => void run("booking.decline", { reason }, "Declined. The family has been emailed.")}
        >
          Decline the booking
        </Button>
      </div>
    </div>
  );
}

export function Bookings() {
  const { state } = useStore();
  const [showDecided, setShowDecided] = useState(false);
  const isOpen = (b: Booking) => ["requested", "approved", "selected"].includes(b.status);
  const waiting = state.bookings.filter(isOpen);
  const decided = state.bookings.filter((b) => !isOpen(b));

  const card = (b: Booking) => {
    const d = b.data;
    const plan = PLANS.find((p) => p.id === d.plan);
    return (
      <li key={b.id} className="px-4 py-3 sm:px-6">
        <details>
          <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2">
            <span>
              <span className="font-bold">
                {joinNames(bookedPeople(d).map((p) => p.name))}
              </span>{" "}
              <span className="text-sm text-mauve">
                <span>{b.ref}</span>, <span>{d.area}</span>, <span>{plan?.name ?? d.plan}</span>
              </span>
            </span>
            <span className="flex flex-wrap items-center gap-2 text-sm">
              {b.specialised && <span className="rounded-full bg-amber-tint px-2 text-xs font-semibold">Specialised companion</span>}
              <span
                className={cx(
                  "rounded-full px-2 text-xs font-semibold",
                  b.status === "confirmed" ? "bg-leaf/20 text-ink" : b.status === "declined" ? "bg-sand-deep text-mauve" : "bg-amber-tint text-ink",
                )}
              >
                {STATUS[b.status]}
              </span>
              <span className="text-mauve">
                {b.status === "requested" || b.status === "approved" || b.status === "selected"
                  ? `Booked ${stamp(b.createdAt)}`
                  : b.status === "confirmed"
                    ? `${dayLong(b.visit)} at ${time(dhakaStamp(b.visit))}, with ${b.carer}`
                    : `${stamp(b.decidedAt)}, ${b.decidedBy}`}
              </span>
            </span>
          </summary>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div className="space-y-3">
              <Pairs
                rows={[
                  ["Booked by", `${d.owner.name}, ${d.owner.relation.toLowerCase()}, in ${d.owner.city}`],
                  ["National ID", d.owner.nid ?? "Not given"],
                  ["ID card photo", <IdPhotoLink photos={b.idPhotos} who="owner" />],
                  ["Email", d.owner.email],
                  ["Phone", d.owner.phone && <Tel number={d.owner.phone} />],
                  ["Home", `${d.home}, ${d.area}`],
                  ["Landmark", d.landmark],
                  ["Plan", `${plan?.name ?? d.plan}, paid ${d.cycle}, US$${monthlyFee(d.plan, d.cycle, bookedPeople(d).length)} a month`],
                  ["Visits", VISIT_LENGTHS.find((v) => v.id === d.visitLength)?.label ?? ""],
                  ["Extra hours a month", d.extraHours ? String(d.extraHours) : ""],
                  ["First visit asked for", `${dayLong(d.firstVisit)}, ${d.timeOfDay}`],
                  ["Companion", d.companionGender],
                  ["Decides for a parent", d.decisionMaker],
                  ["Notes", d.notes],
                ]}
              />
            </div>
            <div className="space-y-3">
              {bookedPeople(d).map((p, i) => (
                <Parent
                  key={`${p.nid}-${i}`}
                  title={`Person ${i + 1}: ${p.relation}`}
                  p={p}
                  photos={b.idPhotos}
                  // Older bookings kept the photos as "amma" and "abba".
                  who={b.idPhotos.some((x) => x.who === personPhotoKey(i)) ? personPhotoKey(i) : (["amma", "abba"][i] ?? personPhotoKey(i))}
                />
              ))}
            </div>
          </div>
          {isOpen(b) && <Confirm b={b} />}
          {!isOpen(b) && b.note && <p className="mt-3 text-sm whitespace-pre-line">{b.note}</p>}
        </details>
      </li>
    );
  };

  return (
    <>
      <PanelHeader title={`Bookings (${waiting.length} waiting)`} aside={<span className="text-xs text-mauve">From the public page, #/book</span>} />
      {waiting.length === 0 && <p className="px-4 pb-4 text-sm sm:px-6">Nothing waiting.</p>}
      <ul className="divide-y divide-line border-t border-line">{waiting.map(card)}</ul>
      {decided.length > 0 && (
        <div className="border-t border-line px-4 py-3 sm:px-6">
          <Button size="sm" variant="quiet" onClick={() => setShowDecided(!showDecided)} aria-expanded={showDecided}>
            {showDecided ? "Hide decided bookings" : `Show decided bookings (${decided.length})`}
          </Button>
        </div>
      )}
      {showDecided && <ul className="divide-y divide-line border-t border-line">{decided.map(card)}</ul>}
    </>
  );
}
