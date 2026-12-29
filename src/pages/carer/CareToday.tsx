/*
  Today: sharing location while on duty, and the day's visits with how each family likes things done.
*/
import { Button, ButtonLink, cx, Note, Panel, Status, Switch } from "../../components/ui";
import { elderList } from "../../data/elders";
import { ELDERS, TODAY } from "../../data/seed";
import { atDhaka, dayLong, dayMonth, time } from "../../lib/format";
import { useStore } from "../../state/store";
import { Heading, useCare } from "./common";

function OnDuty() {
  const { t, duty } = useCare();
  const { state } = useStore();
  return (
    <Panel as="div" className={cx("mb-4 p-3", duty.sharing && "border-2 !border-leaf")}>
      <Switch label={t.shareLocation} hint={t.shareHint} checked={duty.sharing} onChange={(on) => !duty.busy && duty.toggle(on)} />
      {duty.sharing && state.sharingSince && (
        <p className="tnum text-xs text-mauve">{t.sharedAt.replace("{time}", time(atDhaka(state.sharingSince.slice(0, 10), state.sharingSince.slice(11))))}</p>
      )}
      {duty.error && (
        <p role="alert" className="mt-1 text-sm font-semibold text-rose">
          {duty.error}
        </p>
      )}
    </Panel>
  );
}

export function CareToday() {
  const { t } = useCare();
  const { state, selectFamily } = useStore();
  const recorded = state.queue.some((q) => !q.expense && q.send?.family === state.familyId);
  const openItems = state.items.filter((i) => !["verified", "refused"].includes(i.state)).length;
  const when = (stamp: string) => `${dayMonth(stamp.slice(0, 10))}, ${time(atDhaka(stamp.slice(0, 10), stamp.slice(11)))}`;
  return (
    <>
      <Heading>{t.visitsToday}</Heading>
      <p className="-mt-2 mb-3 text-sm text-mauve">{dayLong(TODAY)}</p>
      <OnDuty />

      {!state.families.length && <Note>{t.noFamilies}</Note>}

      <ul className="space-y-3">
        {state.families.map((f) => {
          const open = f.id === state.familyId;
          return (
            <li key={f.id}>
              <Panel className={cx("p-4", open && "border-2 !border-plum")}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className={cx("font-bold", open && "display text-xl")}>{f.name}</p>
                    <p className="text-sm text-mauve">{f.area}</p>
                  </div>
                  {f.companion && (
                    <span
                      className={cx(
                        "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                        f.companion === "main" ? "bg-plum-tint text-plum" : "bg-sand-deep text-mauve",
                      )}
                    >
                      {f.companion === "main" ? t.mainCarer : t.backupCarer}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-sm">
                  {t.nextVisit}: {f.nextVisit ? when(f.nextVisit) : t.noVisit}
                </p>

                {open ? (
                  <>
                    <p className="mt-2 text-sm">
                      {elderList(ELDERS).map((e) => (
                        <span key={e.id}>{`${e.name}, ${e.age}. `}</span>
                      ))}
                      {t.openItems}:{" "}
                      <span className="tnum">{openItems}</span>.
                    </p>
                    {elderList(ELDERS).flatMap((e) => e.instructions).length > 0 && (
                      <>
                        <p className="mt-3 text-sm font-bold">{t.howThey}</p>
                        <ul className="list-disc pl-5 text-sm">
                          {elderList(ELDERS).flatMap((e) => e.instructions).map((i) => (
                            <li key={i}>{i}</li>
                          ))}
                        </ul>
                      </>
                    )}
                    {recorded ? (
                      <div className="mt-4 flex items-center justify-between gap-3">
                        <Status tone="ok">{t.done}</Status>
                        <ButtonLink to="/care/sync" variant="secondary">
                          {t.sync}
                        </ButtonLink>
                      </div>
                    ) : (
                      <ButtonLink to="/care/visit" size="lg" className="mt-4 w-full">
                        {t.startVisit}
                      </ButtonLink>
                    )}
                  </>
                ) : (
                  <Button variant="secondary" className="mt-3 w-full" onClick={() => void selectFamily(f.id)}>
                    {t.openFamily}
                  </Button>
                )}
              </Panel>
            </li>
          );
        })}
      </ul>
    </>
  );
}
