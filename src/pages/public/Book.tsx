/*
  Book care in four steps: the plan, you, the people we will look after (one or more), and the service.
  Sending it makes your account and a booking; the office then chooses your care manager and
  confirms the first visit (server/booking.ts). Your family's page opens once it is confirmed.
*/
import { Check, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useSearchParams } from "react-router";
import { Choice, FormError, LongText, Section, Text, Tick, Ticks } from "../../components/forms";
import { Button, ButtonLink, cx, Panel, Segmented } from "../../components/ui";
import {
  ASSISTANCE,
  COMPANION_GENDER,
  CONDITIONS,
  JOINING_FEE,
  MAX_PEOPLE,
  MEMORY,
  MOBILITY,
  monthlyFee,
  personPhotoKey,
  PHONE_USE,
  RELATIONS,
  specialistReason,
  TIMES_OF_DAY,
  VISIT_LENGTHS,
  type ParentDetails,
  validNid,
} from "../../data/booking";
import { AREAS } from "../../data/companions";
import { joinNames } from "../../data/elders";
import { EXTRAS, PLAN_ROWS, PLANS } from "../../data/plans";
import type { Cycle, PlanId } from "../../data/types";
import { CITIES, usd } from "../../lib/format";
import { IdPhotoField, type PhotoFile } from "../../components/IdPhotoField";
import { useStore } from "../../state/store";

const STEPS = ["Plan", "You", "Who we care for", "The service"] as const;

let lastKey = 0;
/** One person to look after, as the form keeps them. `key` keeps each one's fields in place when one is removed. */
const blankParent = (): Omit<ParentDetails, "age" | "techLevel"> & { age: string; techLevel: string; key: number; photo: PhotoFile | null } => ({
  key: ++lastKey,
  photo: null,
  relation: "",
  name: "",
  nid: "",
  call: "",
  age: "",
  phone: "",
  conditions: [],
  otherConditions: "",
  allergies: "",
  mobility: MOBILITY[0],
  memory: MEMORY[0],
  assistance: ["Company and regular check-ins"],
  careNeeds: "",
  techLevel: "2",
});
type ParentForm = ReturnType<typeof blankParent>;

/** Tomorrow in Dhaka, for the earliest first visit. */
const tomorrow = (nowStamp: string) => new Date(Date.parse(`${nowStamp.slice(0, 10)}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

function PlanCards({ plan, cycle, onPlan, onCycle }: { plan: PlanId; cycle: Cycle; onPlan: (p: PlanId) => void; onCycle: (c: Cycle) => void }) {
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

function ParentFields({
  number,
  value,
  onChange,
  onRemove,
}: {
  number: number;
  value: ParentForm;
  onChange: (p: ParentForm) => void;
  /** Absent for the only person: a booking needs at least one. */
  onRemove?: () => void;
}) {
  const put =
    <K extends keyof ParentForm>(key: K) =>
    (v: ParentForm[K]) =>
      onChange({ ...value, [key]: v });
  const reason = specialistReason(value);
  return (
    <Section title={value.relation.trim() ? `Person ${number}: ${value.relation.trim()}` : `Person ${number}`}>
      <Text
        label="Who they are to you"
        value={value.relation}
        onChange={put("relation")}
        hint="In your own words: Mother, Father, Grandmother, Mother-in-law."
      />
      <Text label="Full name" value={value.name} onChange={put("name")} />
      <Text label="What you call them" value={value.call} onChange={put("call")} hint="Such as Amma, Abba, Nani or Dadu. Your care manager will use it." />
      <Text label="National ID number" inputMode="numeric" value={value.nid ?? ""} onChange={put("nid")} hint="10, 13 or 17 digits, as on their NID card." />
      <IdPhotoField label="Photo of their national ID card" value={value.photo} onChange={put("photo")} />
      <Text label="Age" type="number" inputMode="numeric" min="50" max="120" value={value.age} onChange={put("age")} />
      <Text label="Their phone number" type="tel" value={value.phone} onChange={put("phone")} hint="For the morning call and for us to reach them." />
      <Ticks label="Health conditions" options={CONDITIONS} value={value.conditions} onChange={put("conditions")} />
      <Text label="Other conditions (optional)" value={value.otherConditions} onChange={put("otherConditions")} wide hint="Separate them with commas." />
      <Text label="Allergies" value={value.allergies} onChange={put("allergies")} hint="Medicines or foods. Write None if there are none." />
      <Choice label="Getting about" value={value.mobility} onChange={put("mobility")} options={MOBILITY} />
      <Choice label="Memory" value={value.memory} onChange={put("memory")} options={MEMORY} />
      <Choice
        label="What they can do with a phone"
        value={value.techLevel}
        onChange={put("techLevel")}
        options={PHONE_USE.map((p) => ({ value: String(p.level), label: p.label }))}
        hint="So we know how to check on them each morning."
      />
      {value.memory === "Advanced dementia" && (
        <p role="alert" className="rounded-control bg-rose/10 px-3 py-2 text-sm font-semibold text-rose sm:col-span-2">
          We can't yet look after a parent with advanced dementia safely. Call the desk and we will help you find who can.
        </p>
      )}
      {reason && value.memory !== "Advanced dementia" && (
        <p className="rounded-control bg-amber-tint px-3 py-2 text-sm sm:col-span-2">
          {`${reason}: we will choose a specialised companion, trained for this.`}
        </p>
      )}
      <Ticks label="Help they need" options={ASSISTANCE} value={value.assistance} onChange={put("assistance")} />
      <LongText
        label="Special care or support"
        value={value.careNeeds}
        onChange={put("careNeeds")}
        hint="Anything that helps us care for them well: diet, routines, what upsets them, who they trust."
      />
      {onRemove && (
        <div className="sm:col-span-2">
          <Button variant="quiet" onClick={onRemove}>
            Remove this person
          </Button>
        </div>
      )}
    </Section>
  );
}

export function Book() {
  const [params] = useSearchParams();
  const { signInWith, nowStamp } = useStore();
  const asked = PLANS.find((p) => p.id === params.get("plan"))?.id;
  const [step, setStep] = useState(0);
  const [plan, setPlan] = useState<PlanId>(asked ?? "pashe");
  const [cycle, setCycle] = useState<Cycle>((["monthly", "quarterly", "yearly"] as Cycle[]).find((c) => c === params.get("cycle")) ?? "monthly");
  const [owner, setOwner] = useState({ name: "", nid: "", email: "", phone: "", city: CITIES[0].label as string, relation: RELATIONS[0] as string });
  const [password, setPassword] = useState("");
  const [ownerPhoto, setOwnerPhoto] = useState<PhotoFile | null>(null);
  const [home, setHome] = useState({ home: "", area: AREAS[0].name, landmark: "" });
  const [people, setPeople] = useState(() => [blankParent()]);
  const putPerson = (key: number) => (p: ParentForm) => setPeople((all) => all.map((x) => (x.key === key ? p : x)));
  const removePerson = (key: number) => setPeople((all) => all.filter((x) => x.key !== key));
  const addPerson = () => setPeople((all) => (all.length < MAX_PEOPLE ? [...all, blankParent()] : all));
  const [service, setService] = useState({
    visitLength: "standard" as string,
    extraHours: "0",
    firstVisit: "",
    timeOfDay: TIMES_OF_DAY[0] as string,
    companionGender: COMPANION_GENDER[0] as string,
    specialised: false,
    decisionMaker: "",
    notes: "",
    agree: false,
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const dementia = people.some((p) => p.memory.startsWith("Mild dementia"));
  const putService =
    <K extends keyof typeof service>(key: K) =>
    (v: (typeof service)[K]) =>
      setService((s) => ({ ...s, [key]: v }));

  /** What must be filled in before the next step. */
  const missing = (): string => {
    if (step === 1) {
      if (!owner.name.trim()) return "Enter your full name.";
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(owner.email)) return "Enter an email address like name@example.com.";
      if (!validNid(owner.nid)) return "Enter your national ID number (10, 13 or 17 digits).";
      if (!ownerPhoto) return "Add a photo of your national ID card.";
      if (!owner.phone.trim()) return "Enter your phone or WhatsApp number.";
      if (password.length < 8) return "Use at least 8 characters.";
    }
    if (step === 2) {
      if (!home.home.trim()) return "Enter your parents' home address in Dhaka.";
      for (const [i, p] of people.entries()) {
        const n = i + 1;
        if (!p.relation.trim()) return `Person ${n}: say who they are to you, such as Mother or Father.`;
        if (!p.name.trim()) return `Person ${n}: enter their full name.`;
        if (!validNid(p.nid ?? "")) return `Person ${n}: enter their national ID number (10, 13 or 17 digits).`;
        if (!p.photo) return `Person ${n}: add a photo of their national ID card.`;
        if (!(Number(p.age) >= 50)) return `Person ${n}: enter their age. We look after people aged 50 and over.`;
        if (!p.phone.trim()) return `Person ${n}: enter their phone number, so we can call them.`;
        if (p.memory === "Advanced dementia")
          return "We can't yet look after a parent with advanced dementia safely, so we can't take this booking. Call the desk and we will help you find who can.";
      }
    }
    return "";
  };

  const next = () => {
    const problem = missing();
    setError(problem);
    if (problem) return;
    setStep(step + 1);
    window.scrollTo({ top: 0 });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // Enter in a field before the last step moves on, rather than sending.
    if (step < STEPS.length - 1) return next();
    if (!service.firstVisit) return setError("Choose a day for the first visit.");
    if (dementia && !service.decisionMaker.trim())
      return setError("A parent with dementia needs a named person who decides for them. Enter their name and relation.");
    if (!service.agree) return setError("Tick the box to say your parents know and agree to a first visit.");
    setBusy(true);
    setError("");
    try {
      const parent = (form: ParentForm) => {
        const { key, photo, ...p } = form;
        void key;
        void photo;
        return { ...p, age: Number(p.age), techLevel: Number(p.techLevel) };
      };
      await signInWith("/book", {
        plan,
        cycle,
        owner,
        password,
        idPhotos: { owner: ownerPhoto, ...Object.fromEntries(people.map((p, i) => [personPhotoKey(i), p.photo])) },
        ...home,
        people: people.map(parent),
        ...service,
        extraHours: Number(service.extraHours) || 0,
      });
      setSent(true);
      window.scrollTo({ top: 0 });
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };

  const chosen = PLANS.find((p) => p.id === plan)!;

  if (sent)
    return (
      <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6 sm:py-16">
        <h1 tabIndex={-1} className="display text-3xl">
          {`Thank you, ${owner.name.trim().split(" ")[0]}`}
        </h1>
        <p className="mt-2">We have received your information. The admin will get back to you in a couple of days.</p>
        <p className="mt-1 text-sm text-mauve">
          The office checks your and your parents' national ID numbers and approves your booking. Then you choose a care manager near your parents, and the office sets a time to meet them and the first visit. You pay nothing today.
        </p>
        <ButtonLink to="/family" size="lg" className="mt-8">
          See your request
        </ButtonLink>
      </div>
    );

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      <h1 tabIndex={-1} className="display text-3xl">
        Book care for your parents
      </h1>
      <p className="mt-2 max-w-[62ch]">
        Tell us about your parents and choose a plan. We choose a care manager who suits them and confirm the first visit within a working day. You pay nothing
        today.
      </p>

      <ol className="mt-6 mb-5 flex flex-wrap gap-2" aria-label="Steps">
        {STEPS.map((label, i) => (
          <li
            key={label}
            aria-current={i === step ? "step" : undefined}
            className={cx(
              "flex min-h-9 items-center gap-2 rounded-full px-3 text-sm font-semibold",
              i === step ? "bg-plum text-cream" : i < step ? "bg-plum-tint text-plum" : "bg-sand-deep text-mauve",
            )}
          >
            <span className="tnum">{i + 1}</span> <span>{label}</span>
          </li>
        ))}
      </ol>

      <form onSubmit={(e) => void submit(e)} noValidate>
        {step === 0 && <PlanCards plan={plan} cycle={cycle} onPlan={setPlan} onCycle={setCycle} />}

        {step === 1 && (
          <Panel as="div" className="p-4 sm:p-6">
            <Section
              title="About you"
              hint="You become the family's owner: you approve spending and see everything. You can invite brothers and sisters later."
            >
              <Text label="Full name" value={owner.name} onChange={(v) => setOwner({ ...owner, name: v })} autoComplete="name" />
              <Text label="Your national ID number" inputMode="numeric" value={owner.nid} onChange={(v) => setOwner({ ...owner, nid: v })} hint="10, 13 or 17 digits. We check it before the first visit." />
              <IdPhotoField label="Photo of your national ID card" value={ownerPhoto} onChange={setOwnerPhoto} />
              <Choice label="You are their" value={owner.relation} onChange={(v) => setOwner({ ...owner, relation: v })} options={RELATIONS} />
              <Text
                label="Email"
                type="email"
                value={owner.email}
                onChange={(v) => setOwner({ ...owner, email: v })}
                autoComplete="email"
                hint="You sign in with this."
              />
              <Text
                label="Phone or WhatsApp"
                type="tel"
                value={owner.phone}
                onChange={(v) => setOwner({ ...owner, phone: v })}
                autoComplete="tel"
                hint="With the country code."
              />
              <Choice
                label="Where you live"
                value={owner.city}
                onChange={(v) => setOwner({ ...owner, city: v })}
                options={[...CITIES.map((c) => c.label), "Somewhere else"]}
              />
              <Text
                label="Choose a password"
                type="password"
                value={password}
                onChange={setPassword}
                autoComplete="new-password"
                hint="At least 8 characters. A few words you will remember work well."
              />
            </Section>
          </Panel>
        )}

        {step === 2 && (
          <Panel as="div" className="space-y-6 p-4 sm:p-6">
            <Section title="Their home in Dhaka">
              <Text label="Address" value={home.home} onChange={(v) => setHome({ ...home, home: v })} wide hint="House, road and block." />
              <Choice label="Area" value={home.area} onChange={(v) => setHome({ ...home, area: v })} options={[...AREAS.map((a) => a.name), "Other"]} />
              <Text
                label="Landmark (optional)"
                value={home.landmark}
                onChange={(v) => setHome({ ...home, landmark: v })}
                hint="Helps us find it the first time."
              />
            </Section>
            <div>
              <h2 className="text-lg font-bold">Who we will look after</h2>
              <p className="text-sm text-mauve">Start with one person. Add everyone else who lives in this home and needs our care.</p>
            </div>
            {people.map((p, i) => (
              <ParentFields
                key={p.key}
                number={i + 1}
                value={p}
                onChange={putPerson(p.key)}
                onRemove={people.length > 1 ? () => removePerson(p.key) : undefined}
              />
            ))}
            {people.length < MAX_PEOPLE ? (
              <Button variant="secondary" onClick={addPerson}>
                <Plus aria-hidden className="size-4" /> Add another person
              </Button>
            ) : (
              <p className="text-sm text-mauve">{`One booking covers up to ${MAX_PEOPLE} people. Call the desk for more.`}</p>
            )}
          </Panel>
        )}

        {step === 3 && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <Panel as="div" className="space-y-6 p-4 sm:p-6">
              <Section title="How long each visit should be">
                <fieldset className="sm:col-span-2">
                  <legend className="sr-only">Visit length</legend>
                  {VISIT_LENGTHS.map((v) => (
                    <label key={v.id} className="flex min-h-11 cursor-pointer items-start gap-3 py-1.5">
                      <input
                        type="radio"
                        name="visitLength"
                        className="mt-1 size-5 accent-plum"
                        checked={service.visitLength === v.id}
                        onChange={() => putService("visitLength")(v.id)}
                      />
                      <span>
                        <span className="block text-sm font-semibold">{v.label}</span>
                        <span className="block text-xs text-mauve">{v.hint}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>
                <Text
                  label="Extra hours you expect each month"
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max="60"
                  value={service.extraHours}
                  onChange={putService("extraHours")}
                  hint={`Beyond the ${chosen.hours} flexible hours in ${chosen.name}. US$8 an hour, always asked first.`}
                />
              </Section>
              <Section title="The first visit" hint="A care manager meets your parents, explains everything in Bangla and records their consent.">
                <Text label="Preferred day" type="date" min={tomorrow(nowStamp)} value={service.firstVisit} onChange={putService("firstVisit")} />
                <Choice label="Time of day" value={service.timeOfDay} onChange={putService("timeOfDay")} options={TIMES_OF_DAY} />
                <Choice
                  label="Your parents would prefer a companion who is a"
                  value={service.companionGender}
                  onChange={putService("companionGender")}
                  options={COMPANION_GENDER}
                />
                <Tick
                  className="sm:col-span-2"
                  label="Ask for a specialised companion"
                  hint="Trained in nursing, dementia or bedridden care. We choose one anyway when your answers show it is needed."
                  checked={service.specialised}
                  onChange={putService("specialised")}
                />
                {dementia && (
                  <Text
                    label="Who decides for the parent with dementia"
                    value={service.decisionMaker}
                    onChange={putService("decisionMaker")}
                    wide
                    hint="Name and relation. Needed before we can start (our rule for mild dementia)."
                  />
                )}
                <LongText label="Anything else we should know (optional)" value={service.notes} onChange={putService("notes")} />
              </Section>
            </Panel>
            <Panel as="div" className="h-fit p-4 sm:p-6">
              <h2 className="text-lg font-bold">Your booking</h2>
              <dl className="mt-3 space-y-2 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-mauve">Plan</dt>
                  <dd className="font-semibold">{chosen.name}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-mauve">For</dt>
                  <dd className="text-right font-semibold">
                    {joinNames(people.map((p) => p.name.trim()))}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-mauve">{people.length === 1 ? "Each month, for one person" : `Each month, for ${people.length} people`}</dt>
                  <dd className="tnum font-semibold">{usd(monthlyFee(plan, cycle, people.length))}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-mauve">Joining assessment, once</dt>
                  <dd className="tnum font-semibold">{usd(JOINING_FEE)}</dd>
                </div>
              </dl>
              <p className="mt-3 text-xs text-mauve">
                Longer visits, extra hours and anything bought for your parents are added to the monthly invoice, always with your approval and a receipt.
              </p>
              <div className="mt-4 border-t border-line pt-4">
                <Tick
                  label="My parents know about this and agree to a first visit."
                  checked={service.agree}
                  onChange={putService("agree")}
                  hint="If they say no at the visit, nothing starts and you pay nothing."
                />
              </div>
            </Panel>
          </div>
        )}

        <div className="mt-5 space-y-3">
          <FormError text={error} />
          <div className="flex flex-wrap gap-2">
            {step > 0 && (
              <Button variant="secondary" size="lg" onClick={() => (setError(""), setStep(step - 1))}>
                Back
              </Button>
            )}
            {step < STEPS.length - 1 ? (
              // Its own key, so the click that moves to the last step doesn't also send the form.
              <Button key="next" size="lg" onClick={next}>
                {step === 0 ? `Continue with ${chosen.name}` : "Continue"}
              </Button>
            ) : (
              <Button key="send" type="submit" size="lg" disabled={busy}>
                Send my booking
              </Button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
