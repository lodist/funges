import { HOME_ANZ } from '@/lib/home-region';
import { useMapStore } from '@/store/mapStore';

/**
 * Whether photo ID also names Australia and New Zealand's own species: for a
 * reader whose clock is there, or whose map was last there.
 */
export const namesAnzSpecies = (): boolean =>
  HOME_ANZ || useMapStore.getState().forecastRegion === 'ANZ';
