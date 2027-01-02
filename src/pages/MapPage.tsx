import AdvancedMap from '@/components/AdvancedMap';
import { useIsMobile } from '@/hooks/use-mobile';
import { useEffect } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Route as MapRoute } from '@/routes/map';
import { useMapStore } from '@/store/mapStore';
import { useTranslation } from 'react-i18next';
import SEO from '@/components/SEO';
import OnboardingModal from '@/components/OnboardingModal';
import { DEFAULT_MAP_SPECIES, isMapSpecies } from '@/data/species';
import { IDENTIFY_HREF } from '@/lib/isolation';

export default function MapPage() {
  const isMobile = useIsMobile();
  const navigate = useNavigate({ from: MapRoute.fullPath });
  const { species, lat, lng, zoom, identify } = MapRoute.useSearch();
  const { syncSelectedSpecies, setCenter, setZoom, loadInSeason } =
    useMapStore();
  const { t } = useTranslation('map');

  // On every visit: the app can stay open for days, and the list is new every
  // night.
  useEffect(() => {
    void loadInSeason();
  }, [loadInSeason]);

  // Validated against every map species, not the region on screen: a shared
  // pine-bolete link opened over the US keeps its species rather than being
  // rewritten to what is in season. A link without one (the navbar, the landing page)
  // keeps the current selection, which the store seeds from the saved choice.
  useEffect(() => {
    const speciesCode =
      species && isMapSpecies(species)
        ? species
        : (useMapStore.getState().selectedSpecies ?? DEFAULT_MAP_SPECIES);

    if (speciesCode !== species) {
      navigate({
        search: {
          species: speciesCode,
          lat,
          lng,
          zoom,
        },
        replace: true,
      });
    }

    syncSelectedSpecies(speciesCode);
  }, [species, navigate, syncSelectedSpecies, lat, lng, zoom]);

  // /map?identify=true predates the photo ID page; links shared before it
  // land there now. `replace`, so Back does not bounce through the map.
  useEffect(() => {
    if (identify) window.location.replace(IDENTIFY_HREF);
  }, [identify]);

  useEffect(() => {
    if (typeof lat === 'number' && typeof lng === 'number') {
      setCenter([lng, lat]);
    }

    if (typeof zoom === 'number') {
      setZoom(zoom);
    }
  }, [lat, lng, zoom, setCenter, setZoom]);

  return (
    <>
      <SEO
        title={t('title')}
        description={t('description')}
        canonicalUrl={`${import.meta.env.BASE_URL}map`}
      />
      <div className={isMobile ? 'h-full' : '-m-4'}>
        <AdvancedMap />
      </div>
      <OnboardingModal />
    </>
  );
}
