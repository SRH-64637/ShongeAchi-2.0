/*
  Recording a visit: the checklist, private notes, a serious concern, photo and voice note after consent.
*/
import { Camera, Mic, Phone, Square } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { Button, cx, Field, inputClass, Note, Panel, Switch } from "../../components/ui";
import { FAMILY, PEOPLE } from "../../data/seed";
import { asUpload, clock, MAX_SECONDS, useRecorder } from "../../lib/recorder";
import { useStore } from "../../state/store";
import { Heading, newId, useCare } from "./common";

const AREAS = ["food", "medicine", "mobility", "mood", "safety", "money", "other"] as const;
type Area = (typeof AREAS)[number];
type Answer = "fine" | "watch" | "concern";

export function CareVisit() {
  const { t } = useCare();
  const { state, set, act, nowStamp, toast } = useStore();
  const navigate = useNavigate();
  const [answers, setAnswers] = useState<Partial<Record<Area, Answer>>>({});
  const [secret, setSecret] = useState<Partial<Record<Area, boolean>>>({});
  const [notes, setNotes] = useState<Partial<Record<Area, string>>>({});
  const [serious, setSerious] = useState(false);
  const [photoOk, setPhotoOk] = useState(false);
  const [photo, setPhoto] = useState("");
  const [voiceOk, setVoiceOk] = useState(false);
  const voice = useRecorder();
  const [minutes, setMinutes] = useState("60");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const count = Object.keys(answers).length;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (count < AREAS.length) {
      setError(true);
      document.getElementById(`area-${AREAS.find((a) => !answers[a])}`)?.scrollIntoView({ block: "center" });
      return;
    }
    // Offline records carry an ID made on the phone, so a retry never creates a duplicate.
    const id = newId();
    const label = `${t.visitLabel}, ${FAMILY.name}${Number(minutes) > 0 ? `, ${minutes} ${t.minShort}` : ""}${serious ? `, ${t.serious}` : ""}`;
    // A note marked private stays out of what is sent.
    const noted = AREAS.map((area) => [area, { answer: answers[area], note: secret[area] ? "" : (notes[area] ?? ""), private: secret[area] ?? false }]);
    voice.stop();
    const recorded = voiceOk && voice.result ? await asUpload(voice.result.blob) : undefined;
    // Base64 is a third larger than the file; the server keeps up to 3 MB.
    if (recorded && recorded.data.length > 4_000_000) return toast(t.voiceTooBig);
    const input = { clientId: id, savedAt: nowStamp, minutes: Number(minutes) || 0, serious, answers: Object.fromEntries(noted), voice: recorded };
    const online = state.online;
    setBusy(true);
    const sent = online && (await act("visit.save", input));
    setBusy(false);
    if (online && !sent) return;
    set((s) => ({
      queue: [
        { id, label, savedAt: nowStamp, sent, serious, send: sent ? undefined : { action: "visit.save", input, family: state.familyId ?? undefined } },
        ...s.queue,
      ],
    }));
    toast(state.online ? t.savedOnline : t.savedOffline);
    navigate("/care/sync");
  };

  return (
    <form onSubmit={save} noValidate>
      <Heading>{t.visitTitle}</Heading>
      <p className="tnum sticky top-16 z-20 -mx-4 mb-3 border-b border-line bg-sand/95 px-4 py-2 text-sm font-semibold" aria-live="polite">
        <span>{FAMILY.name}</span>: {count} / {AREAS.length} {t.answered}
      </p>

      <div className="space-y-3">
        {AREAS.map((area) => (
          <Panel key={area} as="div" id={`area-${area}`} className={cx("p-3", error && !answers[area] && "!border-rose")}>
            <fieldset>
              <legend className="mb-2 font-bold">{t[area]}</legend>
              <div className="grid grid-cols-3 gap-2">
                {(["fine", "watch", "concern"] as Answer[]).map((a) => (
                  <label
                    key={a}
                    className={cx(
                      "flex min-h-12 cursor-pointer items-center justify-center rounded-control border-2 px-1 text-center text-sm leading-tight font-semibold has-focus-visible:outline-3 has-focus-visible:outline-plum",
                      answers[area] === a
                        ? { fine: "border-leaf bg-leaf text-white", watch: "border-amber bg-amber text-ink", concern: "border-rose bg-rose text-white" }[a]
                        : "border-line bg-white",
                    )}
                  >
                    <input type="radio" name={area} className="sr-only" checked={answers[area] === a} onChange={() => setAnswers({ ...answers, [area]: a })} />
                    {t[a]}
                  </label>
                ))}
              </div>
            </fieldset>
            {answers[area] && answers[area] !== "fine" && (
              <input
                aria-label={`${t[area]}: ${t.note}`}
                placeholder={t.note}
                className={`${inputClass} mt-2`}
                value={notes[area] ?? ""}
                onChange={(e) => setNotes({ ...notes, [area]: e.target.value })}
              />
            )}
            <label className="mt-1 flex min-h-10 cursor-pointer items-center gap-2 text-sm text-mauve">
              <input
                type="checkbox"
                className="size-4 accent-plum"
                checked={secret[area] ?? false}
                onChange={(e) => setSecret({ ...secret, [area]: e.target.checked })}
              />
              {t.keepPrivate}
            </label>
          </Panel>
        ))}

        <Panel as="div" className={cx("p-3", serious && "border-2 !border-rose")}>
          <Switch label={t.serious} hint={t.seriousHint} checked={serious} onChange={setSerious} />
          {serious && (
            <Note tone="late" className="mt-1">
              <p className="font-bold">{t.phoneDesk}</p>
              <Button className="mt-2 w-full" onClick={() => toast(`In the live app this calls ${PEOPLE.desk.phone}.`)}>
                <Phone aria-hidden className="size-4" /> {t.callDesk}
              </Button>
            </Note>
          )}
        </Panel>

        <Panel as="div" className="space-y-1 p-3">
          <p className="font-bold">{t.photo}</p>
          <Switch label={t.photoConsent} checked={photoOk} onChange={setPhotoOk} />
          <label
            className={cx(
              "flex min-h-11 items-center justify-center gap-2 rounded-control border border-plum/35 bg-white text-sm font-semibold text-plum has-focus-visible:outline-3 has-focus-visible:outline-plum",
              !photoOk && "pointer-events-none opacity-45",
            )}
          >
            <Camera aria-hidden className="size-4" /> {photo || t.addPhoto}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              disabled={!photoOk}
              className="sr-only"
              onChange={(e) => setPhoto(e.target.files?.[0]?.name ?? "")}
            />
          </label>
        </Panel>

        <Panel as="div" className="space-y-1 p-3">
          <p className="font-bold">{t.voice}</p>
          <Switch
            label={t.voiceConsent}
            checked={voiceOk}
            onChange={(v) => {
              setVoiceOk(v);
              if (!v) voice.clear();
            }}
          />
          <p className="text-xs text-mauve">{t.voiceHint}</p>
          {voice.result && !voice.recording ? (
            <div className="space-y-2">
              <audio controls src={voice.result.url} className="w-full" aria-label={t.voice} />
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" disabled={!voiceOk} onClick={() => void voice.start()}>
                  <Mic aria-hidden className="size-4" /> {t.voiceAgain}
                </Button>
                <Button variant="quiet" onClick={voice.clear}>
                  {t.voiceRemove}
                </Button>
              </div>
            </div>
          ) : (
            <Button
              variant={voice.recording ? "danger" : "secondary"}
              className="w-full"
              disabled={!voiceOk}
              onClick={() => (voice.recording ? voice.stop() : void voice.start())}
            >
              {voice.recording ? <Square aria-hidden className="size-4" fill="currentColor" /> : <Mic aria-hidden className="size-4" />}
              {voice.recording ? t.stop : t.record}
              {voice.recording && <span className="tnum">{`${clock(voice.seconds)} / ${clock(MAX_SECONDS)}`}</span>}
            </Button>
          )}
          {voice.error && (
            <p role="alert" className="text-sm font-semibold text-rose">
              {voice.error === "blocked" ? t.micBlocked : t.micMissing}
            </p>
          )}
        </Panel>

        <Field label={t.minutes}>
          {(id) => (
            <input id={id} type="number" min="0" inputMode="numeric" className={inputClass} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
          )}
        </Field>

        {error && count < AREAS.length && (
          <p role="alert" className="text-sm font-semibold text-rose">
            {t.answerAll}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          {t.save}
        </Button>
      </div>
    </form>
  );
}
