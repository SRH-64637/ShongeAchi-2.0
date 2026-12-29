/*
  Office, administrator: voice notes from visits, for every family. Each file opens
  through /api/media/<id>, which checks the account and records that it was opened.
*/
import { Download } from "lucide-react";
import { useState } from "react";
import type { MediaItem } from "../../data/types";
import { stamp } from "../../lib/format";
import { useStore } from "../../state/store";
import { inputClass, PanelHeader } from "../ui";

const LINK = "inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-plum underline underline-offset-4 hover:text-ink";
const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
const fileUrl = (m: { id: string } | string, download = false) => `/api/media/${typeof m === "string" ? m : m.id}${download ? "?download" : ""}`;

function Voice({ m }: { m: MediaItem }) {
  return (
    <li className="grid gap-2 px-4 py-3 sm:px-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] md:items-center">
      <div>
        <p className="font-semibold">{m.about}</p>
        <p className="text-sm text-mauve">
          <span>{m.family}</span>. <span>{stamp(m.at)}</span>. <span>{size(m.size)}</span>
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <audio controls preload="none" src={fileUrl(m)} className="h-10 max-w-full min-w-0 flex-1" aria-label={`Voice note: ${m.about}`} />
        <a className={LINK} href={fileUrl(m, true)}>
          <Download aria-hidden className="size-4" /> Download
        </a>
      </div>
    </li>
  );
}

export function Records() {
  const { state } = useStore();
  const [family, setFamily] = useState("");
  const voices = state.allMedia.filter((m) => m.kind === "voice" && (!family || m.familyId === family));

  return (
    <>
      <PanelHeader title="Voice notes" aside={<span className="text-xs text-mauve">Every opening is recorded in the audit log</span>} />
      <div className="flex flex-wrap items-end gap-3 px-4 pb-4 sm:px-6">
        <label className="text-sm font-semibold">
          <span className="block">Family</span>
          <select className={`${inputClass} mt-1 max-w-64`} value={family} onChange={(e) => setFamily(e.target.value)}>
            <option value="">All families</option>
            {state.allFamilies.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        <p className="text-sm text-mauve">{`${voices.length} voice ${voices.length === 1 ? "note" : "notes"}`}</p>
      </div>

      {voices.length === 0 && (
        <p className="px-4 pb-5 text-sm sm:px-6">No voice notes yet. Care managers record them at the end of a visit, with the parents' consent.</p>
      )}
      <ul className="divide-y divide-line border-t border-line">
        {voices.map((m) => (
          <Voice key={m.id} m={m} />
        ))}
      </ul>
    </>
  );
}
