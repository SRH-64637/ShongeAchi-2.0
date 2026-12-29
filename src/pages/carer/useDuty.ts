/*
  Sharing the companion's location with the office while on duty.
*/
import { useEffect, useState } from "react";
import { useStore } from "../../state/store";
import type { Strings } from "./strings";

export type Duty = { sharing: boolean; busy: boolean; error: string; toggle: (on: boolean) => void };

/** How often the phone sends where it is while sharing. */
const SHARE_EVERY = 3 * 60_000;

/**
 * Sharing where the companion is, while on duty. It keeps going on every care page while the
 * app is open; the office sees the latest position only.
 */
export function useDuty(t: Strings): Duty {
  const { state, account } = useStore();
  const sharing = state.sharingSince !== "";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const locate = (then: (p: GeolocationPosition) => void, failed: () => void) => {
    if (!navigator.geolocation) {
      setError(t.locMissing);
      return failed();
    }
    navigator.geolocation.getCurrentPosition(then, () => (setError(t.locBlocked), failed()), { enableHighAccuracy: true, maximumAge: 60_000, timeout: 20_000 });
  };
  const send = (p: GeolocationPosition) => account("/location", { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy });

  useEffect(() => {
    if (!sharing || !state.online) return;
    const timer = window.setInterval(
      () =>
        locate(
          (p) => void send(p),
          () => void account("/location/stop", {}),
        ),
      SHARE_EVERY,
    );
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharing, state.online]);

  const toggle = (on: boolean) => {
    setError("");
    if (!on) return void account("/location/stop", {});
    setBusy(true);
    locate(
      (p) => void send(p).then(() => setBusy(false)),
      () => setBusy(false),
    );
  };
  return { sharing, busy, error, toggle };
}
