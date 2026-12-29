/*
  A family account with no family open yet: someone who has just booked, or a member not yet
  added to a family. Shows the booking and what happens next.
*/
import { Fragment, useEffect, useState } from "react";
import { Link } from "react-router";
import { Logo } from "../../components/ui/Logo";
import { SignOutButton } from "../../components/account/SignOutButton";
import { Button, ButtonLink, Panel, PanelHeader } from "../../components/ui";
import { bookedPeople, VISIT_LENGTHS, type Booking, type Candidate } from "../../data/booking";
import { joinNames } from "../../data/elders";
import { PLANS } from "../../data/plans";
import { LangToggle } from "../../i18n/LangToggle";
import { translate } from "../../i18n/translate";
import { dayLong, dhakaStamp, time } from "../../lib/format";
import { useStore } from "../../state/store";

function Choose({ booking }: { booking: Booking }) {
  const { state, act, toast } = useStore();
  const [others, setOthers] = useState(false);
  const [busy, setBusy] = useState<string>("");
  const near = state.candidates.filter((c) => c.sameArea);
  const shown = others || near.length === 0 ? state.candidates : near;
  const pick = async (c: Candidate) => {
    if (!window.confirm(`Choose ${c.name}? The office and ${c.name} will be told, and the office will set a time to meet and the first visit.`)) return;
    setBusy(c.id);
    if (await act("booking.choose", { id: booking.id, carer: c.id })) toast(`You chose ${c.name}. The office has been told.`);
    setBusy("");
  };
  return (
    <>
      <p className="mt-2">{`Your booking is approved. Choose the companion you would like for ${joinNames(bookedPeople(booking.data).map((p) => p.name))}. These are people who work in ${booking.data.area} and have room for another family.`}</p>
      {state.candidates.length === 0 && (
        <Panel as="div" className="mt-4 p-5">
          <p>No companion is free right now for your parents' needs. The office will contact you within a couple of days.</p>
        </Panel>
      )}
      {near.length === 0 && state.candidates.length > 0 && (
        <p className="mt-3 text-sm text-mauve">{`No companion lives in ${booking.data.area} with room for you, so these are from nearby areas.`}</p>
      )}
      <ul className="mt-4 space-y-3">
        {shown.map((c) => (
          <li key={c.id}>
            <Panel as="div" className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-lg font-bold">{c.name}</p>
                  <p className="text-sm text-mauve">{[c.level, c.gender, c.area && `${c.area}${c.sameArea ? " (your parents' area)" : ""}`].filter(Boolean).join(" · ")}</p>
                </div>
                <Button size="sm" disabled={!!busy} onClick={() => void pick(c)}>
                  {busy === c.id ? "Choosing" : "Choose"}
                </Button>
              </div>
              <dl className="mt-2 grid grid-cols-[8rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
                <dt className="text-mauve">Experience</dt>
                <dd>{c.priorYears ? `${c.priorYears} years of care work` : "New to care work, trained by Shongeachi"}</dd>
                {c.languages.length > 0 && (
                  <>
                    <dt className="text-mauve">Languages</dt>
                    <dd>{c.languages.join(", ")}</dd>
                  </>
                )}
                {c.skills.length > 0 && (
                  <>
                    <dt className="text-mauve">Skills</dt>
                    <dd>{c.skills.join(", ")}</dd>
                  </>
                )}
                {c.availability && (
                  <>
                    <dt className="text-mauve">Available</dt>
                    <dd>{c.availability}</dd>
                  </>
                )}
                {c.about && (
                  <>
                    <dt className="text-mauve">About</dt>
                    <dd>{c.about}</dd>
                  </>
                )}
              </dl>
            </Panel>
          </li>
        ))}
      </ul>
      {near.length > 0 && state.candidates.length > near.length && (
        <Button className="mt-3" variant="quiet" onClick={() => setOthers(!others)} aria-expanded={others}>
          {others ? "Show only my parents' area" : "Show companions from other areas too"}
        </Button>
      )}
    </>
  );
}

export function BookingStatus() {
  const { state, user, demo } = useStore();
  const booking = state.bookings[0];
  // After the app's own title for the route, which would say "Today".
  useEffect(() => queueMicrotask(() => void (document.title = `${translate("Your booking")} | Shongeachi`)));

  return (
    <div className="min-h-dvh">
      <header className="border-b border-line bg-cream/90">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <Link to="/">
            <Logo />
          </Link>
          <div className="flex items-center gap-2">
            <LangToggle />
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-8">
        <h1 tabIndex={-1} className="display text-3xl">
          {booking ? (booking.status === "declined" ? "We can't take your booking" : booking.status === "approved" ? "Choose your companion" : "Your booking") : `Welcome, ${user?.name.split(" ")[0] ?? ""}`}
        </h1>

        {!booking && (
          <Panel as="div" className="mt-4 p-5">
            <p>Your account is not part of a family yet. Ask the family's owner to invite you, or book care for your parents.</p>
            <ButtonLink to="/book" className="mt-4">
              Book care for your parents
            </ButtonLink>
          </Panel>
        )}

        {booking && booking.status === "requested" && (
          <>
            <p className="mt-2">
              {`We have received your information. Your reference is ${booking.ref}. The admin will check it and get back to you in a couple of days.`}
            </p>
            {demo && <p className="mt-1 text-sm text-mauve">Demo mode: sign in as the administrator and open Office, Bookings, to confirm it.</p>}
            <ol className="mt-5 space-y-3">
              {[
                ["Booking received", "Your details and your parents' needs are with the office."],
                ["The office approves", "We check the national ID numbers and your parents' needs. You get an email."],
                ["You choose a companion", "See companions near your parents, with their experience, and pick one. We tell them and the office."],
                ["Interview and first visit", "The office sets a time for you to meet your companion, and the first visit. This page becomes your family's page."],
              ].map(([title, body], i) => (
                <li key={title} className="flex gap-3">
                  <span
                    className={`tnum grid size-8 shrink-0 place-items-center rounded-full font-bold ${i === 0 ? "bg-plum text-cream" : "bg-sand-deep text-mauve"}`}
                  >
                    {i + 1}
                  </span>
                  <span>
                    <span className="block font-bold">{title}</span>
                    <span className="block text-sm">{body}</span>
                  </span>
                </li>
              ))}
            </ol>
          </>
        )}

        {booking && booking.status === "approved" && <Choose booking={booking} />}

        {booking && booking.status === "selected" && (
          <Panel as="div" className="mt-4 p-5">
            <p>{`You chose ${booking.carer}. The office and ${booking.carer} have been told. The office will email you a time to meet and the day of the first visit.`}</p>
          </Panel>
        )}

        {booking && booking.status === "declined" && (
          <Panel as="div" className="mt-4 p-5">
            <p>{booking.note}</p>
            <p className="mt-2 text-sm text-mauve">Call the desk if you would like to talk about it.</p>
          </Panel>
        )}

        {booking && (
          <Panel className="mt-6">
            <PanelHeader title="What you told us" />
            <dl className="grid grid-cols-[10rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 px-4 pb-5 text-sm sm:px-6">
              <dt className="text-mauve">Plan</dt>
              <dd>{PLANS.find((p) => p.id === booking.data.plan)?.name}</dd>
              <dt className="text-mauve">Home</dt>
              <dd>{`${booking.data.home}, ${booking.data.area}`}</dd>
              {bookedPeople(booking.data).map((p, i) => (
                <Fragment key={`${p.name}-${i}`}>
                  <dt className="text-mauve">{p.relation}</dt>
                  <dd>{`${p.name}, ${p.age}`}</dd>
                </Fragment>
              ))}
              <dt className="text-mauve">Visits</dt>
              <dd>{VISIT_LENGTHS.find((v) => v.id === booking.data.visitLength)?.label}</dd>
              <dt className="text-mauve">First visit asked for</dt>
              <dd>{`${dayLong(booking.data.firstVisit)}, ${booking.data.timeOfDay}`}</dd>
              {booking.specialised && (
                <>
                  <dt className="text-mauve">Companion</dt>
                  <dd>Specialised, trained for your parents' needs</dd>
                </>
              )}
              {booking.status === "confirmed" && (
                <>
                  <dt className="text-mauve">Confirmed</dt>
                  <dd>{`First visit ${dayLong(booking.visit)} at ${time(dhakaStamp(booking.visit))}, with ${booking.carer}`}</dd>
                  {booking.interview && (
                    <>
                      <dt className="text-mauve">Meeting</dt>
                      <dd>{`${dayLong(booking.interview)} at ${time(dhakaStamp(booking.interview))}`}</dd>
                    </>
                  )}
                </>
              )}
            </dl>
          </Panel>
        )}
      </main>
    </div>
  );
}
