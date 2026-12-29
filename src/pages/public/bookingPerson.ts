/*
  One person to look after, as the booking form keeps them.
*/
import { MEMORY, MOBILITY, type ParentDetails } from "../../data/booking";
import type { PhotoFile } from "../../components/ui/IdPhotoField";

let lastKey = 0;
/** An empty person. `key` keeps each one's fields in place when one is removed. */
export const blankParent = (): Omit<ParentDetails, "age" | "techLevel"> & { age: string; techLevel: string; key: number; photo: PhotoFile | null } => ({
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
export type ParentForm = ReturnType<typeof blankParent>;
