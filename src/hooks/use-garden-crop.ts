import { useQuery } from '@tanstack/react-query';
import { useGardens } from '@/lib/gardens';
import type { Crop } from '@/lib/huerta';
import {
  fetchAdvice,
  fetchNeeds,
  fetchYear,
  huertaApiConfigured,
} from '@/lib/huerta-api';
import { useSession } from '@/lib/huerta-session';
import { gardenSoil } from '@/lib/soil';

/** A crop at the reader's garden: this week's advice there, its year and the
 *  soil. Null for a visitor, and for an account whose garden has no place. */
export function useGardenCrop(crop: Crop) {
  const signedIn = Boolean(useSession());
  const { current } = useGardens();
  const place = huertaApiConfigured && signedIn ? current?.place : null;
  const at = [place?.lat, place?.lon];
  const enabled = Boolean(place);
  // The advice and the year are kept on the device; these ask at most once a
  // visit, and the page reads fine without any of them.
  const advice = useQuery({
    queryKey: ['garden-advice', ...at],
    queryFn: () => fetchAdvice(place!),
    enabled,
    retry: false,
  });
  const year = useQuery({
    queryKey: ['garden-year', ...at],
    queryFn: () => fetchYear(place!),
    enabled,
    retry: false,
  });
  const needs = useQuery({
    queryKey: ['crop-needs'],
    queryFn: fetchNeeds,
    enabled,
    retry: false,
    staleTime: Infinity,
  });
  if (!place) return null;
  return {
    loading: advice.isPending,
    advice: advice.data ?? null,
    need: needs.data?.[crop.id],
    months: year.data?.crops[crop.id],
    hardy: year.data?.hardy?.[crop.id],
    soil: current?.plan
      ? gardenSoil(current.plan.garden, year.data?.soil).acidity
      : null,
  };
}
