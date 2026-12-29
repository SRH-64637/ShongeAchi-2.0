/*
  Dates as the app keeps them: "2026-12-04", and Dhaka time as "2026-12-04T09:14".
*/
const MINUTE = 60_000;

/** Dhaka time, "2026-12-04T09:14". Bangladesh is UTC+6 all year. */
export const dhakaNow = () => new Date(Date.now() + 6 * 60 * MINUTE).toISOString().slice(0, 16);
/** The day of a Dhaka time. */
export const today = (now: string) => now.slice(0, 10);
export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
