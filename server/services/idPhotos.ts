/*
  Photos of national ID cards, sent with a booking (the owner and both parents) or with a
  companion's application. Only the office may open them, and each opening is recorded.
  They are kept apart from the family's own files (media.ts): no family or companion sees them.
*/
import type { IdPhotoRef } from "../../src/data/booking.ts";
import type { Store } from "../database/index.ts";
import { Failure } from "../lib/errors.ts";

const MIMES = ["image/jpeg", "image/png", "image/webp"];
/** The page shrinks a photo before sending it; this only stops anything else. Three fit in one request. */
const MAX = 2 * 1024 * 1024;
const EXTENSION: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export type IdKind = "booking" | "application";
export interface IdFile {
  who: string;
  mime: string;
  body: Buffer;
}

/** The photo for each person in `who`, all required. `labels` name them in the message. */
export function readIdPhotos(value: unknown, who: Record<string, string>): IdFile[] {
  const given = (value && typeof value === "object" ? value : {}) as Record<string, { mimeType?: unknown; data?: unknown } | undefined>;
  return Object.entries(who).map(([key, label]) => {
    const v = given[key];
    const mime = typeof v?.mimeType === "string" ? v.mimeType.split(";")[0].trim().toLowerCase() : "";
    const body = typeof v?.data === "string" ? Buffer.from(v.data, "base64") : Buffer.alloc(0);
    if (!body.length) throw new Failure(400, `Add a photo of ${label} national ID card.`);
    if (!MIMES.includes(mime)) throw new Failure(400, `The photo of ${label} national ID card must be a JPEG, PNG or WebP picture.`);
    if (body.length > MAX) throw new Failure(413, `The photo of ${label} national ID card is too large. Take it again or choose a smaller one.`);
    return { who: key, mime, body };
  });
}

export async function saveIdPhotos(store: Store, kind: IdKind, refId: string, files: IdFile[], at: string) {
  for (const f of files)
    await store.run(
      "INSERT INTO id_photos (id, kind, ref_id, who, mime, size, body, at) VALUES (?,?,?,?,?,?,?,?)",
      `i-${crypto.randomUUID().slice(0, 12)}`,
      kind,
      refId,
      f.who,
      f.mime,
      f.body.length,
      f.body,
      at,
    );
}

/** Which photos each booking or application has, without the pictures. */
export async function idPhotoRefs(store: Store, kind: IdKind): Promise<Map<string, IdPhotoRef[]>> {
  const map = new Map<string, IdPhotoRef[]>();
  for (const r of await store.all<{ ref_id: string; who: string; id: string }>("SELECT ref_id, who, id FROM id_photos WHERE kind = ? ORDER BY who", kind))
    map.set(r.ref_id, [...(map.get(r.ref_id) ?? []), { who: r.who, id: r.id }]);
  return map;
}

/** One photo, for the office. Opening it is recorded. */
export async function idPhotoFile(store: Store, user: { name: string }, id: string, at: string) {
  const row = await store.one<{ kind: IdKind; ref_id: string; who: string; mime: string; body: Buffer | Uint8Array }>(
    "SELECT kind, ref_id, who, mime, body FROM id_photos WHERE id = ?",
    id,
  );
  if (!row) throw new Failure(404, "Not found.");
  await store.audit(at, user.name, `Opened an ID card photo (${row.kind}, ${row.who})`);
  return { body: Buffer.from(row.body), mime: row.mime, name: `id-${row.who}-${id}.${EXTENSION[row.mime] ?? "bin"}` };
}
