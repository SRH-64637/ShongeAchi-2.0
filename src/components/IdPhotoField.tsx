/*
  A place to add a photo of a national ID card. The photo is shrunk in the browser before it is
  sent, so a phone's full-size picture doesn't fill the connection. Only the office sees it.
*/
import { useRef, useState } from "react";
import { Button, Field } from "./ui";

/** A picture as the API takes it: `{ mimeType, data }` with the data in base64. */
export interface PhotoFile {
  mimeType: string;
  data: string;
}

const LONGEST_SIDE = 1600;

/** The chosen picture as a JPEG no more than 1600 pixels on a side. */
async function shrink(file: File): Promise<PhotoFile> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("We can't read that picture. Choose a JPEG, PNG or WebP photo.");
  });
  const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const url = canvas.toDataURL("image/jpeg", 0.82);
  return { mimeType: "image/jpeg", data: url.slice(url.indexOf(",") + 1) };
}

export function IdPhotoField({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: PhotoFile | null;
  onChange: (photo: PhotoFile | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    if (!file.type.startsWith("image/")) return setError("Choose a picture (JPEG, PNG or WebP), not another kind of file.");
    setBusy(true);
    try {
      onChange(await shrink(file));
    } catch (failure) {
      setError((failure as Error).message);
    }
    setBusy(false);
  };

  return (
    <Field label={label} hint={hint ?? "Take a clear photo of the front of the card, with all four corners in the picture. Only the office sees it."} className="sm:col-span-2">
      {(id, describedBy) => (
        <div className="rounded-control border border-dashed border-line-strong bg-white p-3">
          <input
            ref={input}
            id={id}
            aria-describedby={describedBy}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              void choose(file);
            }}
          />
          {value ? (
            <div className="flex flex-wrap items-center gap-3">
              <img src={`data:${value.mimeType};base64,${value.data}`} alt="The ID card photo you added" className="h-24 w-auto rounded-control border border-line" />
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="quiet" onClick={() => input.current?.click()}>
                  Choose another
                </Button>
                <Button type="button" size="sm" variant="quiet" onClick={() => onChange(null)}>
                  Remove
                </Button>
              </div>
            </div>
          ) : (
            <Button type="button" size="sm" variant="quiet" disabled={busy} onClick={() => input.current?.click()}>
              {busy ? "Getting the photo ready" : "Add a photo of the ID card"}
            </Button>
          )}
          {error && (
            <p role="alert" className="mt-2 text-sm font-semibold text-rose">
              {error}
            </p>
          )}
        </div>
      )}
    </Field>
  );
}
