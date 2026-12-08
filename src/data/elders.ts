/* A family's people, in order, and how to name them, for any number of them. */
import type { Elder, ElderId } from "./types.ts";

export const elderIds = (elders: Record<ElderId, Elder>): ElderId[] => Object.keys(elders);
export const elderList = (elders: Record<ElderId, Elder>): Elder[] => Object.values(elders);

/** Who they are to the family. Families from before the relation was asked are Mother and Father. */
export const relationOf = (e: Pick<Elder, "id" | "relation">) => e.relation || (e.id === "amma" ? "Mother" : e.id === "abba" ? "Father" : "Parent");

/** "Amma", "Amma and Abba", "Amma, Abba and Nani". */
export function joinNames(names: string[]) {
  const all = names.filter(Boolean);
  return all.length <= 1 ? (all[0] ?? "") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
}

/** The id for a person added after these. */
export function nextElderId(taken: ElderId[]) {
  let n = 1;
  while (taken.includes(`e${n}`)) n++;
  return `e${n}`;
}

/** A per-person value (a spending limit, a card version) with a default for anyone without one yet. */
export const perPerson = <T>(values: Record<ElderId, T> | undefined, id: ElderId, fallback: T): T => values?.[id] ?? fallback;

/** The person asked for, if the family has them; otherwise the family's first person. */
export const pickElder = (elders: Record<ElderId, Elder>, wanted: string | null | undefined): ElderId =>
  wanted && wanted in elders ? wanted : (Object.keys(elders)[0] ?? "");

/** A switch between the family's people: "Amma, 74". Only worth showing with more than one person. */
export const elderOptions = (elders: Record<ElderId, Elder>, label: (e: Elder) => string = (e) => `${e.call}, ${e.age}`) =>
  elderList(elders).map((e) => ({ value: e.id, label: label(e) }));
