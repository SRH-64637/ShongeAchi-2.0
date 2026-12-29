/*
  Every change anyone can make, with who may make it and the rules it must pass (NFR-12).
  The screens only ask; nothing is true until it happens here. Called by POST /api/actions/<name>.

  To add a change, add an entry to the file it belongs to. Its name is the last part of the address.
*/
import { BOOKING_ACTIONS } from "../services/booking.ts";
import { RECRUITMENT_ACTIONS } from "../services/recruitment.ts";
import { REPORT_ACTIONS } from "../services/reports.ts";
import { REQUEST_ACTIONS } from "../services/requests.ts";
import { CARE_ITEM_ACTIONS } from "./careItems.ts";
import { DESK_ACTIONS } from "./desk.ts";
import { FAMILY_ACTIONS } from "./family.ts";
import { HEALTH_ACTIONS } from "./health.ts";
import { MORNING_CALL_ACTIONS } from "./morningCall.ts";
import { FAMILY_ADMIN_ACTIONS } from "./office.ts";
import { PLAN_ACTIONS } from "./plan.ts";
import type { Action, OfficeAction } from "./types.ts";

/** Changes to the records of the family a person has open. */
export const ACTIONS: Record<string, Action> = {
  ...CARE_ITEM_ACTIONS,
  ...HEALTH_ACTIONS,
  ...MORNING_CALL_ACTIONS,
  ...PLAN_ACTIONS,
  ...FAMILY_ACTIONS,
  ...DESK_ACTIONS,
};

/** Changes to the service as a whole, made from the office. */
export const OFFICE_ACTIONS: Record<string, OfficeAction> = {
  ...FAMILY_ADMIN_ACTIONS,
  ...RECRUITMENT_ACTIONS,
  ...BOOKING_ACTIONS,
  ...REQUEST_ACTIONS,
  ...REPORT_ACTIONS,
};
