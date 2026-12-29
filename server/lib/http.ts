/*
  Small helpers for the Node HTTP server: JSON in and out, cookies, rate limits, and checks on who is asking.
*/
import type { IncomingMessage, ServerResponse } from "node:http";
import { Failure } from "./errors.ts";

export function send(res: ServerResponse, status: number, body: object, headers: Record<string, string | string[]> = {}) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers });
  res.end(JSON.stringify(body));
}

export async function readJson(req: IncomingMessage, limit: number): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new Failure(413, "That file is too large. Use one under 6 MB.");
    chunks.push(chunk as Buffer);
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    /* falls through */
  }
  throw new Failure(400, "The request could not be understood.");
}

/*
  Only the site's own pages may use the API: the Host must be the site's (PUBLIC_URL) or this
  computer (stops DNS rebinding), a browser's Origin must match it, and writes must be JSON
  (stops cross-site form posts).
*/
export function checkSource(req: IncomingMessage, publicUrl: string | null) {
  const host = req.headers.host ?? "";
  const origin = req.headers.origin;
  // This computer, or its address on the home or office network (a phone on the same Wi-Fi opens
  // http://192.168.x.x:5173). A raw private address can't be taken over the way a domain name can
  // (DNS rebinding), so only those and PUBLIC_URL's host are accepted.
  const local = /^(localhost|127\.0\.0\.1|\[::1\]|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?$/.test(host);
  const known = local || (publicUrl !== null && host === new URL(publicUrl).host);
  const sameOrigin = !origin || origin === publicUrl || (local && origin === `http://${host}`);
  const jsonWrite = req.method === "GET" || req.headers["content-type"]?.startsWith("application/json");
  if (!known || !sameOrigin || !jsonWrite) throw new Failure(403, "Not allowed.");
}

/** The caller's address. Behind a proxy, the one the proxy saw (the last X-Forwarded-For entry). */
export function clientIp(req: IncomingMessage, trustProxy: boolean) {
  const forwarded = req.headers["x-forwarded-for"];
  const last = (Array.isArray(forwarded) ? forwarded.join(",") : forwarded ?? "").split(",").map((s) => s.trim()).filter(Boolean).at(-1);
  return (trustProxy && last) || req.socket.remoteAddress || "";
}

export function cookie(req: IncomingMessage, name: string) {
  return req.headers.cookie
    ?.split(";")
    .map((part) => part.trim().split("="))
    .find(([key]) => key === name)?.[1];
}

/*
  Kept in memory, so each server counts on its own. Enough for one server; several behind a load
  balancer would each allow this many.
*/
const hits = new Map<string, number[]>();
setInterval(() => {
  const now = Date.now();
  for (const [key, times] of hits) if (times.every((t) => now - t >= 60_000)) hits.delete(key);
}, 60_000).unref();

/** At most `max` tries a minute for each key. */
export function limit(key: string, max: number) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= max) throw new Failure(429, "Too many tries. Wait a minute and try again.");
  recent.push(now);
  hits.set(key, recent);
}

/** Sends a stored file. Never cached by anything shared between people. */
export function sendFile(res: ServerResponse, file: { body: Buffer; mime: string; name: string }, download = false) {
  res.writeHead(200, {
    "Content-Type": file.mime,
    "Content-Length": file.body.length,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${file.name}"`,
  });
  res.end(file.body);
}
