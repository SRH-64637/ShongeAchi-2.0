/*
  What an action is: who may do it, and what it does with what the browser sent.
*/
import type { Role } from "../../src/data/rules.ts";
import type { FamilyProfile } from "../../src/data/types.ts";
import type { Store } from "../database/index.ts";

export interface User {
  id: string;
  name: string;
  role: Role;
  title: string;
}

export type Input = Record<string, unknown>;
export interface Context {
  store: Store;
  /** The family this person has open. Every change is to this family's records only. */
  family: string;
  profile: FamilyProfile;
  user: User;
  /** Dhaka time, "2026-12-04T09:14". In demo mode, the fixed demo day. */
  now: string;
  /** Emails someone after the change is saved. Never fails the change. */
  notify?: (to: string, subject: string, body: string) => void;
  /** The site's address, for links in emails. */
  site?: string;
}
/** A change to one family's records. */
export interface Action {
  roles: Role[];
  run: (context: Context, input: Input) => Promise<void>;
}
/** A change to the service as a whole, made from the office. */
export interface OfficeAction {
  roles: Role[];
  run: (context: Omit<Context, "family" | "profile">, input: Input) => Promise<void>;
}
