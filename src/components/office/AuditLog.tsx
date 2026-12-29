/*
  The office's audit log: the essential entries grouped by family, with a search and filters by
  person and role. Routine entries are kept and can be shown with one tick.
*/
import { useEffect, useMemo, useState } from "react";
import type { AuditRow } from "../../data/audit";
import { stamp } from "../../lib/format";
import { api, useStore } from "../../state/store";
import { Field, inputClass, PanelHeader } from "../ui";

const NO_FAMILY = "Not about one family";

export function AuditLog() {
  const { state } = useStore();
  const [entries, setEntries] = useState<AuditRow[] | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [person, setPerson] = useState("");
  const [actor, setActor] = useState("");
  const [routine, setRoutine] = useState(false);

  // The newest entry the shared state knows of: when it changes, the log is fetched again.
  const latest = state.audit[0] ? `${state.audit[0].at}|${state.audit[0].what}` : "";
  useEffect(() => {
    api<{ entries: AuditRow[] }>("/audit")
      .then((answer) => {
        setEntries(answer.entries);
        setError("");
      })
      .catch((e: Error) => setError(e.message));
  }, [latest]);

  const all = entries ?? [];
  const people = useMemo(() => [...new Set(all.map((e) => e.who))].sort(), [all]);
  const actors = useMemo(() => [...new Set(all.map((e) => e.actor))].sort(), [all]);

  const words = search.trim().toLowerCase();
  const shown = all.filter(
    (e) =>
      (routine || e.essential) &&
      (!person || e.who === person) &&
      (!actor || e.actor === actor) &&
      (!words || `${e.what} ${e.who} ${e.family ?? ""} ${e.actor}`.toLowerCase().includes(words)),
  );
  const hidden = all.filter((e) => !e.essential).length;

  const groups = new Map<string, AuditRow[]>();
  for (const e of shown) groups.set(e.family ?? NO_FAMILY, [...(groups.get(e.family ?? NO_FAMILY) ?? []), e]);
  const names = [...groups.keys()].sort((a, b) => (a === NO_FAMILY ? 1 : b === NO_FAMILY ? -1 : a.localeCompare(b)));

  const filtered = Boolean(words || person || actor);
  const clear = () => {
    setSearch("");
    setPerson("");
    setActor("");
  };

  return (
    <>
      <PanelHeader title="Reads and changes of sensitive data" aside={<span className="text-xs text-mauve">Entries can't be edited</span>} />
      <div className="grid grid-cols-1 gap-3 border-t border-line px-4 py-4 sm:grid-cols-2 sm:px-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Field label="Search">
          {(id) => (
            <input
              id={id}
              type="search"
              className={inputClass}
              placeholder="A word, a name or a family"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          )}
        </Field>
        <Field label="Person">
          {(id) => (
            <select id={id} className={inputClass} value={person} onChange={(e) => setPerson(e.target.value)}>
              <option value="">Everyone</option>
              {people.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Role">
          {(id) => (
            <select id={id} className={inputClass} value={actor} onChange={(e) => setActor(e.target.value)}>
              <option value="">Every role</option>
              {actors.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          )}
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2 lg:col-span-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-plum" checked={routine} onChange={(e) => setRoutine(e.target.checked)} />
            <span>
              Show routine entries too <span className="text-mauve">{`(${hidden}: sign-ins, own account settings, steps of work)`}</span>
            </span>
          </label>
          {filtered && (
            <button type="button" onClick={clear} className="text-sm font-semibold text-plum underline">
              Clear search and filters
            </button>
          )}
        </div>
      </div>

      {error && <p className="border-t border-line px-4 py-3 text-sm text-rose sm:px-6">{error}</p>}
      {!entries && !error && <p className="border-t border-line px-4 py-3 text-sm text-mauve sm:px-6">Loading the audit log.</p>}
      {entries && (
        <p role="status" className="border-t border-line px-4 py-2 text-xs text-mauve sm:px-6">
          {`${shown.length} of ${all.length} entries, in ${names.length} groups`}
        </p>
      )}
      {entries && !shown.length && <p className="border-t border-line px-4 py-3 text-sm sm:px-6">Nothing matches. Try fewer words or another filter.</p>}

      {names.map((name) => {
        const rows = groups.get(name)!;
        return (
          <details key={name} open={filtered || names.length <= 3} className="group border-t border-line">
            <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 px-4 py-2 hover:bg-plum-tint sm:px-6">
              <span className="font-semibold">{name}</span>
              <span className="tnum text-sm text-mauve">{rows.length}</span>
            </summary>
            <ul className="divide-y divide-line border-t border-line">
              {rows.map((e) => (
                <li key={e.n} className="grid grid-cols-1 gap-x-4 gap-y-0.5 px-4 py-2.5 text-sm sm:px-6 md:grid-cols-[9rem_12rem_minmax(0,1fr)]">
                  <span className="tnum text-mauve">{stamp(e.at)}</span>
                  <span>
                    <span className="block font-semibold">{e.who}</span>
                    <span className="block text-xs text-mauve">{e.actor}</span>
                  </span>
                  <span className={e.essential ? "" : "text-mauve"}>{e.what}</span>
                </li>
              ))}
            </ul>
          </details>
        );
      })}
    </>
  );
}
