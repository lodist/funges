import { useEffect, useState } from 'react';
import { usePWA } from '@/hooks/use-pwa';
import { forecastsAt, type SpotForecast } from '@/lib/spot-scores';
import type { Spot } from '@/lib/spots';

/** A slow connection shows the spots without scores after this long. */
const PATIENCE_MS = 4000;

/** Today's forecast at each spot, by its id; null until it is known, so a list
 *  sorted by it is drawn once and does not jump under the thumb. */
export function useSpotScores(
  spots: Spot[]
): ReadonlyMap<string, SpotForecast> | null {
  const { isOnline } = usePWA();
  const [forecasts, setForecasts] = useState<ReadonlyMap<
    string,
    SpotForecast
  > | null>(null);
  // Renaming a spot does not ask again; moving or adding one does.
  const places = spots.map(({ id, lat, lon }) => ({ id, lat, lon }));
  const key = JSON.stringify(places);

  useEffect(() => {
    let live = true;
    const patience = setTimeout(
      () => setForecasts(known => known ?? new Map()),
      PATIENCE_MS
    );
    void forecastsAt(places).then(result => {
      if (live) setForecasts(result);
    });
    return () => {
      live = false;
      clearTimeout(patience);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, isOnline]);

  return forecasts;
}
