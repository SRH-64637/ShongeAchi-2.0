/*
  Records saved on the phone: what was sent and what still waits for a connection.
*/
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { Button, Panel, Segmented, Status } from "../../components/ui";
import { TODAY } from "../../data/seed";
import { atDhaka, time } from "../../lib/format";
import { useStore } from "../../state/store";
import { Heading, useCare } from "./common";

export function CareSync() {
  const { t } = useCare();
  const { state, toast, sendQueue } = useStore();
  const [show, setShow] = useState<"all" | "waiting">("all");
  const waiting = state.queue.filter((q) => !q.sent);
  const rows = show === "all" ? state.queue : waiting;

  return (
    <>
      <Heading>{t.sync}</Heading>
      <Segmented
        label="Show"
        className="mb-3"
        value={show}
        onChange={setShow}
        options={[
          { value: "all", label: `${t.all}: ${state.queue.length}` },
          { value: "waiting", label: `${t.waiting}: ${waiting.length}` },
        ]}
      />
      <Panel as="div">
        {rows.length === 0 ? (
          <p className="p-4 text-sm text-mauve">{t.nothingQueued}</p>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((q) => (
              <li key={q.id} className="flex items-center justify-between gap-3 p-4">
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{q.label}</span>
                  <span className="block text-xs text-mauve">
                    {time(atDhaka(TODAY, q.savedAt.slice(11)))}, ID {q.id}
                  </span>
                </span>
                <Status tone={q.sent ? "ok" : "wait"}>{q.sent ? t.sent : t.waiting}</Status>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {waiting.length > 0 && (
        <Button size="lg" className="mt-3 w-full" disabled={!state.online} onClick={() => void sendQueue().then((ok) => ok && toast(t.allSent))}>
          <RefreshCw aria-hidden className="size-4" /> {t.sendNow}
        </Button>
      )}
    </>
  );
}
