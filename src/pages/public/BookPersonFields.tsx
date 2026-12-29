/*
  Booking, step 3: the details of one person to look after.
*/
import { Choice, LongText, Section, Text, Ticks } from "../../components/ui/forms";
import { Button } from "../../components/ui";
import { ASSISTANCE, CONDITIONS, MEMORY, MOBILITY, PHONE_USE, specialistReason } from "../../data/booking";
import { IdPhotoField } from "../../components/ui/IdPhotoField";
import type { ParentForm } from "./bookingPerson";

export function BookPersonFields({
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
