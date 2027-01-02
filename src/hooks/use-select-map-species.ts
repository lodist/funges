import { useCallback } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useMapStore } from '@/store/mapStore';

/**
 * Puts a species (or what is in season, or a spectacle) on the map and into its
 * address. `remember` makes it what the map opens with next time: the choice in
 * the full list, not a look at one of the species in season, which would leave
 * the map empty once that one's season is over.
 */
export function useSelectMapSpecies() {
  const navigate = useNavigate({ from: '/' });

  return useCallback(
    (code: string, { remember }: { remember: boolean }) => {
      const { setSelectedSpecies, syncSelectedSpecies, updateVisibleLayers } =
        useMapStore.getState();
      (remember ? setSelectedSpecies : syncSelectedSpecies)(code);
      navigate({ search: { species: code }, replace: !remember });
      updateVisibleLayers();
    },
    [navigate]
  );
}
