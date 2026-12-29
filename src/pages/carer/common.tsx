/*
  What the care manager screens share: the words in the chosen language, headings, and the families they serve.
*/
import { useOutletContext } from "react-router";
import { elderList } from "../../data/elders";
import { ELDERS } from "../../data/seed";
import type { CareItem, FamilyWork } from "../../data/types";
import { useStore } from "../../state/store";
import type { Lang } from "../../i18n/lang";
import type { Strings } from "./strings";
import type { Duty } from "./useDuty";

/** An ID made on the phone, so the server can tell a retry from a second record. */
export const newId = () => crypto.randomUUID?.().slice(0, 13) ?? Date.now().toString(36);

/** What CareLayout gives every care screen. */
export type CareContext = { t: Strings; lang: Lang; duty: Duty };

export const useCare = () => useOutletContext<CareContext>();

export function Heading({ children }: { children: string }) {
  return (
    <h1 tabIndex={-1} className="display mb-3 text-2xl">
      {children}
    </h1>
  );
}

export const OPEN = (i: CareItem) => !["verified", "refused", "cancelled"].includes(i.state);

/**
 * Every family the companion serves, with its open care items: the server sends them for a
 * companion. Anyone else sees the open family alone.
 */
export function useWork(): FamilyWork[] {
  const { state } = useStore();
  if (state.work.length) return state.work;
  const open = state.families.find((f) => f.id === state.familyId);
  if (!open) return [];
  return [
    {
      familyId: open.id,
      family: open.name,
      area: open.area,
      elders: Object.fromEntries(elderList(ELDERS).map((e) => [e.id, e.name])),
      limits: state.limits,
      items: state.items.filter(OPEN),
    },
  ];
}

/** Which family: its name, where, and the parents, so nothing below it is mistaken for another family's. */
export function FamilyTitle({ w }: { w: FamilyWork }) {
  const { t } = useCare();
  const { state } = useStore();
  return (
    <div className="mb-2 flex flex-wrap items-end justify-between gap-x-3 gap-y-1 border-b-2 border-plum/25 pb-2">
      <div className="min-w-0">
        <h2 className="display text-xl">{w.family}</h2>
        <p className="text-sm text-mauve">
          <span>{Object.values(w.elders).join(", ")}</span>
          {w.area && (
            <>
              . <span>{w.area}</span>
            </>
          )}
        </p>
      </div>
      {w.familyId === state.familyId && state.work.length > 1 && (
        <span className="rounded-full bg-plum-tint px-2.5 py-0.5 text-xs font-semibold text-plum">{t.openNow}</span>
      )}
    </div>
  );
}
