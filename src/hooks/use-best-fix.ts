import { useEffect, useState } from 'react';

export interface Fix {
  lat: number;
  lon: number;
  /** Metres, as the device judges it. */
  accuracy: number;
}

/** Good enough to walk back to; looking on would only drain the battery. */
const GOOD_METRES = 10;
/** Under trees the first positions are rough and settle within this time. */
const LOOK_FOR_MS = 30_000;

/** The device's position while `active`, refined until it is good: under trees
 *  the first answer can be 100 m off. `failed` when there is none at all. */
export function useBestFix(active: boolean) {
  const [fix, setFix] = useState<Fix | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!active) return;
    const { geolocation } = navigator;
    if (!geolocation) {
      setFailed(true);
      return;
    }
    let best: Fix | null = null;
    let watch = -1; // no watch has this number
    let done = false;
    const stop = () => {
      done = true;
      geolocation.clearWatch(watch);
    };
    watch = geolocation.watchPosition(
      ({ coords }) => {
        if (done || (best && coords.accuracy >= best.accuracy)) return;
        best = {
          lat: coords.latitude,
          lon: coords.longitude,
          accuracy: coords.accuracy,
        };
        setFix(best);
        setFailed(false);
        if (best.accuracy <= GOOD_METRES) stop();
      },
      () => {
        if (!best) setFailed(true);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: LOOK_FOR_MS }
    );
    if (done) stop(); // answered before the watch had its number
    const timer = setTimeout(() => best && stop(), LOOK_FOR_MS);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [active]);

  return { fix, failed };
}
