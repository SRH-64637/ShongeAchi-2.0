/*
  Care items of every family the companion serves, each with what to do next.
*/
import { useState } from "react";
import { ItemStatus } from "../../components/care/CareItem";
import { Button, Field, inputClass, Note, Panel } from "../../components/ui";
import type { CareItem } from "../../data/types";
import { dayLong, taka } from "../../lib/format";
import { useStore } from "../../state/store";
import { FamilyTitle, Heading, useCare, useWork } from "./common";

/** What the companion does next with one item. `family` is the item's family, which need not be the one open. */
function ItemWork({ item, family }: { item: CareItem; family: string }) {
  const { t } = useCare();
  const { act: actOpen, toast } = useStore();
  const act = (name: string, input: object) => actOpen(name, input, family);
  const [vendor, setVendor] = useState("");
  const [fee, setFee] = useState("0");
  const [proof, setProof] = useState("");
  const [needProof, setNeedProof] = useState(false);
  const total = item.vendorCost + item.fee;

  if (item.awaitingQuote) {
    return (
      <form
        className="mt-3 grid grid-cols-2 gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (vendor === "") return;
          void act("item.quote", { id: item.id, vendorCost: Math.max(0, Number(vendor)), fee: Math.max(0, Number(fee) || 0) }).then(
            (ok) => ok && toast(t.priceSent),
          );
        }}
      >
        <Field label={t.vendorPrice}>
          {(id) => (
            <input
              id={id}
              type="number"
              min="0"
              inputMode="numeric"
              required
              className={inputClass}
              value={vendor}
              onChange={(e) => setVendor(e.target.value)}
            />
          )}
        </Field>
        <Field label={t.ourFee}>
          {(id) => <input id={id} type="number" min="0" inputMode="numeric" className={inputClass} value={fee} onChange={(e) => setFee(e.target.value)} />}
        </Field>
        <Button type="submit" className="col-span-2" disabled={vendor === ""}>
          {t.sendPrice}
        </Button>
      </form>
    );
  }

  if (item.state === "proposed") return <p className="mt-2 text-sm text-mauve">{t.waitingFamily}</p>;
  if (item.state === "done") return <p className="mt-2 text-sm text-mauve">{t.waitingCheck}</p>;

  if (item.state === "approved" && total > 0) {
    return (
      <Button className="mt-3 w-full" onClick={() => void act("item.pay", { id: item.id })}>
        {t.markPaid}
      </Button>
    );
  }
  if (item.state === "approved" || item.state === "paid" || item.state === "overdue") {
    return (
      <Button className="mt-3 w-full" onClick={() => void act("item.book", { id: item.id })}>
        {t.markBooked}
      </Button>
    );
  }
  if (item.state === "arranged") {
    return (
      <form
        className="mt-3 space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          // FR-15: no completion without evidence.
          if (!proof.trim()) return setNeedProof(true);
          void act("item.done", { id: item.id, proof: proof.trim() }).then((ok) => ok && toast(t.markedDone));
        }}
      >
        <Field label={t.proof}>{(id) => <input id={id} className={inputClass} value={proof} onChange={(e) => setProof(e.target.value)} />}</Field>
        {needProof && !proof.trim() && (
          <p role="alert" className="text-sm font-semibold text-rose">
            {t.proofNeeded}
          </p>
        )}
        <Button type="submit" className="w-full">
          {t.markDone}
        </Button>
      </form>
    );
  }
  return null;
}

export function CareItems() {
  const { t } = useCare();
  const work = useWork();
  return (
    <>
      <Heading>{t.items}</Heading>
      {!work.length && <Note>{t.noFamilies}</Note>}
      <div className="space-y-6">
        {work.map((w) => (
          <section key={w.familyId} aria-label={w.family}>
            <FamilyTitle w={w} />
            {!w.items.length && <p className="text-sm text-mauve">{t.nothingOpen}</p>}
            <ul className="space-y-3">
              {[...w.items]
                .sort((a, b) => a.due.localeCompare(b.due))
                .map((item) => (
                  <li key={item.id}>
                    <Panel as="div" className="p-4">
                      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                        <ItemStatus item={item} />
                        <span className="text-xs text-mauve">{dayLong(item.due)}</span>
                      </div>
                      <p className="font-bold">{item.title}</p>
                      <p className="text-sm text-mauve">
                        {w.elders[item.elder]}
                        {item.vendorCost + item.fee > 0 && `, ${taka(item.vendorCost + item.fee)}`}
                      </p>
                      <ItemWork item={item} family={w.familyId} />
                    </Panel>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
