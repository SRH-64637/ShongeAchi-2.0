/*
  Checks on what the browser sends. Each returns a clean value, or throws a Failure the person can read.
*/
import { Failure } from "./errors.ts";

export function text(value: unknown, max: number, missing?: string): string {
  const result = typeof value === "string" ? value.trim().slice(0, max) : "";
  if (!result && missing) throw new Failure(400, missing);
  return result;
}

export function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T {
  if (typeof value === "string" && (allowed as readonly string[]).includes(value)) return value as T;
  throw new Failure(400, "The request could not be understood.");
}

export function amount(value: unknown, missing = "Enter an amount."): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(n) || n < 0 || n > 10_000_000) throw new Failure(400, missing);
  return Math.round(n);
}

export function date(value: unknown, missing: string): string {
  const result = typeof value === "string" ? value : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || Number.isNaN(Date.parse(result))) throw new Failure(400, missing);
  return result;
}

export const rows = (value: unknown, max = 40) => (Array.isArray(value) ? (value.slice(0, max) as Record<string, unknown>[]) : []);
