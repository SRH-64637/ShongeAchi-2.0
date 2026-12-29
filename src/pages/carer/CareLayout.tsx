/*
  Care manager app: phone first, works offline, English and Bangla. This is the frame around every care screen.
  Large targets and few words so a routine visit takes under 5 minutes (NFR-23).
*/
import { ClipboardList, Receipt, RefreshCw, Sun, Wifi, WifiOff } from "lucide-react";
import { Link, NavLink, Outlet } from "react-router";
import { DemoPanel } from "../../components/account/DemoPanel";
import { SignOutButton } from "../../components/account/SignOutButton";
import { cx } from "../../components/ui";
import { PEOPLE } from "../../data/seed";
import { useStore } from "../../state/store";
import { LangToggle, useLang } from "../../i18n/LangToggle";
import { STRINGS } from "./strings";
import type { CareContext } from "./common";
import { useDuty } from "./useDuty";

export function CareLayout() {
  const { lang } = useLang();
  const { state, set, user, demo } = useStore();
  const t = STRINGS[lang];
  const duty = useDuty(t);
  // The signed-in care manager. The demo shortcut and sample data are built around Rumana.
  const who = (user?.name ?? PEOPLE.manager.name).split(" ");
  const queued = state.queue.filter((q) => !q.sent).length;
  const connection = "flex min-h-10 items-center gap-1.5 rounded-full px-3 text-sm font-semibold";
  const online = (
    <>
      {state.online ? <Wifi aria-hidden className="size-4" /> : <WifiOff aria-hidden className="size-4" />}
      <span className="max-[420px]:sr-only">{state.online ? t.online : t.offline}</span>
    </>
  );
  const tabs = [
    { to: "/care", label: t.today, icon: Sun, end: true },
    { to: "/care/items", label: t.items, icon: ClipboardList },
    { to: "/care/expense", label: t.expense, icon: Receipt },
    { to: "/care/sync", label: t.sync, icon: RefreshCw, badge: queued },
  ];

  return (
    <div className="mx-auto min-h-dvh max-w-xl sm:border-x sm:border-line">
      <header className="sticky top-0 z-30 border-b border-line bg-cream/90 px-4 py-3 backdrop-blur">
        <div className="flex items-center justify-between gap-3">
          <Link to="/care/profile" className="min-w-0 leading-tight" aria-label="Your profile">
            <span className="block truncate font-bold">
              {who[0]} <span className="max-sm:hidden">{who.slice(1).join(" ")}</span>
            </span>
            <span className="block truncate text-xs text-mauve">Shongeachi staff</span>
          </Link>
          <div className="flex items-center gap-2">
            {/* The phone's own connection. In demo mode it can be switched by hand, to try working offline. */}
            {demo ? (
              <button
                type="button"
                onClick={() => set({ online: !state.online })}
                aria-pressed={!state.online}
                title="Demo mode: tap to go offline or online"
                className={cx(connection, state.online ? "border border-plum/40 text-plum" : "bg-amber text-ink")}
              >
                {online}
              </button>
            ) : (
              <span role="status" className={cx(connection, state.online ? "border border-plum/40 text-plum" : "bg-amber text-ink")}>
                {online}
              </span>
            )}
            <LangToggle />
            <SignOutButton />
            <DemoPanel inHeader className="sm:hidden" />
          </div>
        </div>
      </header>

      {!state.online && <p className="bg-amber-tint px-4 py-2 text-sm font-semibold">{t.offlineNote}</p>}

      <main className="px-4 pt-4 pb-40">
        <Outlet context={{ t, lang, duty } satisfies CareContext} />
      </main>

      <nav aria-label="Care manager" className="fixed inset-x-0 bottom-0 z-30 mx-auto grid max-w-xl grid-cols-4 border-t border-line bg-cream">
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            className={({ isActive }) =>
              cx(
                "relative flex min-h-15 flex-col items-center justify-center gap-0.5 text-xs font-semibold",
                isActive ? "bg-amber-tint text-ink" : "text-mauve",
              )
            }
          >
            <tab.icon aria-hidden className="size-5" />
            {tab.label}
            {tab.badge ? (
              <span className="tnum absolute top-1.5 left-1/2 ml-3 grid h-5 min-w-5 place-items-center rounded-full bg-amber px-1 text-2xs text-ink">
                {tab.badge}
              </span>
            ) : null}
          </NavLink>
        ))}
      </nav>
      <DemoPanel raised className="max-sm:hidden" />
    </div>
  );
}
