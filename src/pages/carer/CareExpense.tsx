/*
  Recording spending, with the receipt photo read by software and checked by the companion.
*/
import { Camera } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { Button, Field, inputClass, Note, Panel } from "../../components/ui";
import { URGENT_ADVANCE_LIMIT } from "../../data/plans";
import { prepareFile, readReceipt, type ScannedReceipt } from "../../lib/readDocument";
import { dayMonth, taka } from "../../lib/format";
import { useStore } from "../../state/store";
import { FamilyTitle, Heading, newId, useCare, useWork } from "./common";

export function CareExpense() {
  const { t } = useCare();
  const { state, set, act, toast, nowStamp } = useStore();
  // Spending is for an item the family has agreed a price for. Choose the family first, then its item.
  const work = useWork().map((w) => ({ ...w, items: w.items.filter((i) => !i.awaitingQuote) }));
  const [familyId, setFamilyId] = useState(state.familyId ?? "");
  const [itemId, setItemId] = useState("");
  const chosen = work.find((w) => w.familyId === familyId) ?? work.find((w) => w.items.length) ?? work[0];
  const item = chosen?.items.find((i) => i.id === itemId) ?? chosen?.items[0];
  const [amount, setAmount] = useState("");
  const [receipt, setReceipt] = useState("");
  // The photo itself, kept with the expense.
  const [photo, setPhoto] = useState<{ mimeType: string; data: string } | null>(null);
  const [why, setWhy] = useState("");
  const [advance, setAdvance] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState("");
  const [scan, setScan] = useState<{ model: string; data: ScannedReceipt } | null>(null);
  // Counts photos, so a slow answer for an earlier one is ignored.
  const attempt = useRef(0);

  const clearScan = () => {
    attempt.current += 1;
    setReading(false);
    setReadError("");
    setScan(null);
  };

  /** The photo is attached either way. Reading it only saves typing: if it fails, type the amount. */
  const attach = async (file: File) => {
    clearScan();
    const mine = attempt.current;
    setReceipt(file.name);
    setPhoto(null);
    let prepared;
    try {
      prepared = await prepareFile(file);
    } catch (failure) {
      return setReadError((failure as Error).message);
    }
    if (mine !== attempt.current) return;
    setPhoto({ mimeType: prepared.mimeType, data: prepared.data });
    if (!state.online) return setReadError(t.readOffline);
    setReading(true);
    try {
      const answer = await readReceipt(prepared);
      if (mine !== attempt.current) return;
      const { data } = answer;
      if (data.documentType !== "receipt" || (!data.total && !data.lines.length)) {
        setReadError(t.notReceipt);
      } else {
        setScan(answer);
        if (data.total && data.currency === "BDT") setAmount(String(Math.round(data.total)));
      }
    } catch (failure) {
      if (mine === attempt.current) setReadError((failure as Error).message);
    }
    if (mine === attempt.current) setReading(false);
  };

  /** What the family sees as proof. The server adds a line for any gap from the amount paid. */
  const slip = () => {
    if (!scan || scan.data.currency !== "BDT") return undefined;
    const { vendor, number, date, lines } = scan.data;
    return { vendor, number, at: date, lines, readBy: scan.model };
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const n = Number(amount);
    if (!chosen || !item || !(n > 0)) return setError(t.errItemAmount);
    if (!receipt && !why.trim()) return setError(t.errReceipt);
    if (reading) return setError(t.stillReading);
    // TC-10: above the limit, only the approved amount or a permitted urgent advance gets through.
    const approved = item.state === "proposed" ? 0 : item.vendorCost + item.fee;
    const limit = chosen.limits[item.elder];
    if (!advance && n > limit && n > approved) return setError(t.errLimit.replace("{amount}", taka(limit)));
    if (advance && n > URGENT_ADVANCE_LIMIT) return setError(t.errAdvance.replace("{amount}", taka(URGENT_ADVANCE_LIMIT)));

    const id = newId();
    const input = {
      clientId: id,
      itemId: item.id,
      amount: n,
      hasReceipt: Boolean(receipt),
      why: why.trim(),
      advance,
      receipt: slip(),
      photo: photo ?? undefined,
    };
    const online = state.online;
    if (online) {
      setBusy(true);
      const sent = await act("expense.add", input, chosen.familyId);
      setBusy(false);
      if (!sent) return;
    } else {
      set((s) => ({
        queue: [
          {
            id,
            label: `${t.expense}: ${chosen.family}, ${item.title}, ${taka(n)}`,
            savedAt: nowStamp,
            sent: false,
            expense: true,
            send: { action: "expense.add", input, family: chosen.familyId },
          },
          ...s.queue,
        ],
      }));
    }
    setAmount("");
    setReceipt("");
    setPhoto(null);
    clearScan();
    setWhy("");
    setAdvance(false);
    setError("");
    toast(online ? t.expenseSaved : t.expenseQueued);
  };

  return (
    <>
      <Heading>{t.expense}</Heading>
      <Panel as="div" className="p-4">
        <form onSubmit={submit} noValidate className="space-y-4">
          {work.length > 1 && (
            <Field label={t.forFamily}>
              {(id) => (
                <select
                  id={id}
                  className={inputClass}
                  value={chosen?.familyId ?? ""}
                  onChange={(e) => {
                    setFamilyId(e.target.value);
                    setItemId("");
                  }}
                >
                  {work.map((w) => (
                    <option key={w.familyId} value={w.familyId}>
                      {w.family}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}
          {chosen && <FamilyTitle w={chosen} />}
          {chosen && !chosen.items.length ? (
            <p className="text-sm text-mauve">{t.nothingToPay}</p>
          ) : (
            <Field label={t.forWhich}>
              {(id) => (
                <select id={id} className={inputClass} value={item?.id ?? ""} onChange={(e) => setItemId(e.target.value)}>
                  {chosen?.items.map((i) => (
                    <option key={i.id} value={i.id}>
                      {`${i.title}, ${chosen.elders[i.elder]}`}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}
          <Field label={t.amount}>
            {(id) => (
              <input id={id} type="number" min="0" inputMode="numeric" className={inputClass} value={amount} onChange={(e) => setAmount(e.target.value)} />
            )}
          </Field>
          <label className="flex min-h-11 items-center justify-center gap-2 rounded-control border border-plum/35 text-sm font-semibold text-plum has-focus-visible:outline-3 has-focus-visible:outline-plum">
            <Camera aria-hidden className="size-4" /> <span className="max-w-56 truncate">{receipt || t.receipt}</span>
            <input
              type="file"
              accept="image/*,application/pdf"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void attach(file);
              }}
            />
          </label>
          <p className="!mt-1 text-xs text-mauve">{photo ? t.photoKept : t.sampleOnly}</p>
          <div aria-live="polite" className="empty:hidden">
            {reading && <p className="animate-pulse text-sm font-semibold">{t.reading}</p>}
            {readError && <Note tone="action">{readError}</Note>}
            {scan && (
              <div className="rounded-control border border-amber p-3 text-sm">
                <p className="font-bold">{t.readByCheck}</p>
                <p className="font-semibold">{scan.data.vendor || "?"}</p>
                <p className="text-xs text-mauve">
                  {[scan.data.number, scan.data.date && `${dayMonth(scan.data.date)} ${scan.data.date.slice(0, 4)}`].filter(Boolean).join(", ")}
                </p>
                <ul className="tnum mt-1">
                  {scan.data.lines.map((l, i) => (
                    <li key={`${l.label}-${i}`} className="flex justify-between gap-3">
                      <span>{l.label}</span>
                      <span>{l.amount}</span>
                    </li>
                  ))}
                </ul>
                <p className="tnum mt-1 flex justify-between gap-3 border-t border-line pt-1 font-bold">
                  <span>{t.total}</span>
                  <span>
                    {scan.data.currency} {scan.data.total || "?"}
                  </span>
                </p>
                {scan.data.currency !== "BDT" && <p className="mt-1 font-semibold text-rose">{t.notTaka}</p>}
                {scan.data.total > 0 && amount !== "" && Number(amount) !== Math.round(scan.data.total) && (
                  <p className="mt-1 font-semibold text-rose">{t.amountDiffers}</p>
                )}
                {(!scan.data.readable || scan.data.warnings.length > 0) && (
                  <ul className="mt-1 list-disc pl-5 text-amber-ink">
                    {!scan.data.readable && <li>The photo is hard to read.</li>}
                    {scan.data.warnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
          <Field label={t.noReceipt}>{(id) => <input id={id} className={inputClass} value={why} onChange={(e) => setWhy(e.target.value)} />}</Field>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="size-5 accent-plum" checked={advance} onChange={(e) => setAdvance(e.target.checked)} />
            {t.advance}
          </label>
          {error && (
            <p role="alert" className="text-sm font-semibold text-rose">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {t.saveExpense}
          </Button>
        </form>
      </Panel>
      <Note tone="late" className="mt-3 font-semibold">
        {t.never}
      </Note>
    </>
  );
}
