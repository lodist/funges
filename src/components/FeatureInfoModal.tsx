import { useEffect, useState } from 'react';
import type { GeoJSONFeature } from 'maplibre-gl';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { getRepresentativeLngLat } from '@/lib/geo';
import { cn, getSpeciesImage } from '@/lib/utils';
import { getScoreColor } from '@/lib/scoreColor';
import { CATEGORY_FILTERS, SPECIES_DATA, speciesNameKey } from '@/data/species';
import { CATEGORY_ICONS } from '@/lib/categoryIcons';
import { CategoryChips } from '@/components/CategoryChips';
import type { RegionId } from '@/lib/data';
import {
  Navigation,
  BarChart2,
  Copy,
  Check,
  AlertTriangle,
  Mountain,
} from '@/lib/icons';
import {
  CHERRY_BLOSSOM,
  type Spectacle,
  bloomStatus,
  bloomWhen,
  formatBloomDate,
} from '@/lib/bloom';
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard';
import { PickingRules } from '@/components/PickingRules';
import { ZoomableImage } from '@/components/ZoomableImage';

interface FeatureInfoModalProps {
  feature: GeoJSONFeature | null;
  open: boolean;
  onClose: () => void;
  hideDirections?: boolean;
  dataNerdRegion?: RegionId | null;
  /** Closes the panel and tilts the map onto the area; not given where the
   *  land is flat or its heights are missing. */
  onView3D?: () => void;
  /**
   * The slider's day (days since 1970-01-01) when the feature is a spectacle
   * cell (cherry blossom, ...): it carries a `peak` date instead of scores.
   */
  bloomDay?: number;
  /** Which spectacle the cell belongs to; cherry blossom when not given. */
  spectacle?: Spectacle;
}

// Builds a Google Maps navigation URL for consistent cross-platform behavior
function getNavigationUrl(lat: number, lng: number): string {
  // Always use Google Maps for consistent behavior across all platforms
  // This ensures the same experience on desktop, iOS, and Android
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

export default function FeatureInfoModal({
  feature,
  open,
  onClose,
  hideDirections,
  dataNerdRegion,
  onView3D,
  bloomDay,
  spectacle = CHERRY_BLOSSOM,
}: FeatureInfoModalProps) {
  const { t, i18n } = useTranslation('map');
  const { t: tSpecies } = useTranslation('species');
  const { t: tCommon } = useTranslation('common');
  const navigate = useNavigate({ from: '/' });
  const { status: copyStatus, copy } = useCopyToClipboard();
  // Kept across cells: someone after mushrooms stays on mushrooms while they
  // click around the map.
  const [category, setCategory] = useState('all');

  // lock body scroll when modal open
  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);

  if (!feature) return null;

  const props = feature.properties || {};
  const [lng, lat] = getRepresentativeLngLat(feature);
  const handleDirections = () => {
    const url = getNavigationUrl(lat, lng);
    window.open(url, '_blank');
  };
  const handleDataNerd = () => {
    if (!dataNerdRegion) return;
    onClose();
    navigate({ to: '/data', search: { region: dataNerdRegion } });
  };
  const coordinatesLabel = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
  const handleCopyCoordinates = () => copy(coordinatesLabel);

  // Function to get translated species name
  const getSpeciesDisplayName = (key: string) => {
    // Remove _score prefix if present
    const cleanKey = key.replace('_score', '');

    // Check if this is a species key that has a translation
    if (
      tSpecies(`list_of_species.${speciesNameKey(cleanKey)}`, {
        defaultValue: null,
      })
    ) {
      return tSpecies(`list_of_species.${speciesNameKey(cleanKey)}`);
    }

    // Return the original key if no translation found
    return key;
  };

  // A spectacle cell lists one row, the spectacle, in the same markup as a
  // species, with its peak date where a species has its score.
  // Tiles carry the peak in quarter days, so their colours blend; the row says
  // the day.
  const bloomPeak =
    bloomDay !== undefined && typeof props.peak === 'number'
      ? Math.round(props.peak)
      : null;
  // The superbloom's strength, also in quarter steps: level 0 is a winter too
  // dry for a bloom.
  const bloomLevel =
    spectacle.levels && typeof props.level === 'number'
      ? Math.round(props.level)
      : null;
  const levelName =
    bloomLevel !== null ? spectacle.levels?.names[bloomLevel] : undefined;

  // Get species entries with scores, filtered and sorted. `_score_d6` is the forecast
  // day-6 endpoint (folded into its base `_score` before display) — never a species row.
  const speciesEntries = (bloomPeak !== null ? [] : Object.entries(props))
    .filter(([key, value]) => value !== 0 && !key.endsWith('_score_d6'))
    .map(([key, value]) => {
      const cleanKey = key.replace('_score', '');
      const speciesData = SPECIES_DATA.find(species => species.id === cleanKey);

      return {
        key: cleanKey,
        score: value as number,
        name: getSpeciesDisplayName(key),
        scientificName: speciesData?.scientificName || cleanKey,
        category: speciesData?.category,
        psychoactive: speciesData?.psychoactive,
        image: getSpeciesImage(cleanKey),
      };
    })
    .filter(entry => entry.image) // Only show species with available images
    .sort((a, b) => b.score - a.score); // Sort by score descending

  // Chips only for the types this cell has; a remembered type the cell lacks
  // falls back to all rather than an empty list.
  const categoryFilters = CATEGORY_FILTERS.filter(({ value }) =>
    speciesEntries.some(entry => entry.category === value)
  );
  const activeCategory = categoryFilters.some(({ value }) => value === category)
    ? category
    : 'all';
  const shownEntries =
    activeCategory === 'all'
      ? speciesEntries
      : speciesEntries.filter(entry => entry.category === activeCategory);
  // The picking rules are for mushrooms to eat: nothing beside a list of
  // berries, nor beside liberty caps or truffles, which have other laws.
  const isTruffle = (entry: { key: string }) => entry.key.startsWith('truffle');
  const hasTruffles = shownEntries.some(isTruffle);
  const hasMushrooms = shownEntries.some(
    entry =>
      entry.category === 'mushroom' && !entry.psychoactive && !isTruffle(entry)
  );
  const chips = [
    { value: 'all', label: tSpecies('allTypes'), icon: CATEGORY_ICONS.all },
    ...categoryFilters.map(({ value, labelKey }) => ({
      value,
      label: tSpecies(labelKey),
      icon: CATEGORY_ICONS[value],
    })),
  ];

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className='sm:max-w-lg max-w-[95vw]'>
        <DialogHeader className='px-8'>
          <DialogTitle className='sm:text-center'>
            {t('featureInfo.title')}
          </DialogTitle>
          <div className='flex flex-col items-center gap-1'>
            <button
              type='button'
              onClick={handleCopyCoordinates}
              className='inline-flex items-center gap-2 rounded-md bg-muted px-3 py-1 font-mono text-xs text-foreground transition-colors hover:bg-accent'
            >
              {coordinatesLabel}
              {copyStatus === 'copied' ? (
                <Check className='size-3' />
              ) : copyStatus === 'error' ? (
                <AlertTriangle className='size-3' />
              ) : (
                <Copy className='size-3' />
              )}
            </button>
            {/* The tick in the button shows a copy; only a failure is worth a
                line of the list's room. */}
            <p
              aria-live='polite'
              className={
                copyStatus === 'error'
                  ? 'text-sm text-destructive-text'
                  : 'sr-only'
              }
            >
              {copyStatus === 'error' && tCommon('errors.copy')}
              {copyStatus === 'copied' && tCommon('common.copied')}
            </p>
          </div>
        </DialogHeader>
        {categoryFilters.length > 1 && (
          <CategoryChips
            chips={chips}
            value={activeCategory}
            onChange={setCategory}
            compact
          />
        )}
        {/* The list is what the panel is for: everything else stays small or
            scrolls with it. On a phone held sideways it keeps a row or two and
            the whole panel scrolls. */}
        <div
          className={cn(
            'max-h-[70vh] overflow-y-auto pr-2',
            shownEntries.length > 1 ? 'min-h-36' : 'min-h-fit'
          )}
        >
          <div className='space-y-3'>
            {hasMushrooms && (
              <PickingRules feature={feature} truffles={hasTruffles} />
            )}
            {bloomPeak !== null && bloomDay !== undefined && (
              <div className='flex items-center space-x-3 p-2 sm:p-3 bg-muted rounded-lg'>
                <div className='flex-shrink-0'>
                  {getSpeciesImage(spectacle.code) && (
                    <ZoomableImage
                      src={getSpeciesImage(spectacle.code)!}
                      alt={t(`${spectacle.keys}.name`)}
                      className='w-14 h-14 sm:w-16 sm:h-16 bg-secondary rounded-lg'
                      imgClassName='object-center'
                    >
                      <span className='absolute inset-0 bg-black/10' />
                    </ZoomableImage>
                  )}
                </div>
                <div className='flex-1 min-w-0'>
                  <h3 className='font-semibold text-foreground text-sm sm:text-base leading-tight mb-1'>
                    {t(`${spectacle.keys}.name`)}
                  </h3>
                  <p className='text-xs sm:text-sm text-muted-foreground italic leading-tight'>
                    {spectacle.scientificName}
                  </p>
                </div>
                <div className='flex-shrink-0 text-right'>
                  <div className='flex items-center justify-end gap-1.5'>
                    <span
                      aria-hidden
                      className='size-2.5 shrink-0 rounded-full'
                      style={{
                        backgroundColor:
                          bloomLevel === 0
                            ? spectacle.levels?.noneColor
                            : spectacle.statusColor[
                                bloomStatus(bloomPeak, bloomDay)
                              ],
                      }}
                    />
                    <span className='text-xl sm:text-2xl font-bold text-foreground leading-tight'>
                      {bloomLevel === 0
                        ? t(`${spectacle.keys}.levels.none`)
                        : formatBloomDate(bloomPeak, i18n.language, 'short')}
                    </span>
                  </div>
                  <div className='text-xs text-muted-foreground leading-tight'>
                    {bloomLevel === 0
                      ? t(`${spectacle.keys}.dry`)
                      : `${levelName ? t(`${spectacle.keys}.levels.${levelName}`) : t([`${spectacle.keys}.legend`, 'bloom.legend'])} · ${bloomWhen(t, bloomPeak, bloomDay)}`}
                  </div>
                </div>
              </div>
            )}
            {shownEntries.map(({ key, score, name, image, scientificName }) => (
              <div
                key={key}
                className='flex items-center space-x-3 p-2 sm:p-3 bg-muted rounded-lg'
              >
                {/* Thumbnail */}
                <div className='flex-shrink-0'>
                  {image && (
                    <ZoomableImage
                      src={image}
                      alt={name}
                      className='w-14 h-14 sm:w-16 sm:h-16 bg-secondary rounded-lg'
                      imgClassName='object-center'
                    >
                      <span className='absolute inset-0 bg-black/10' />
                    </ZoomableImage>
                  )}
                </div>

                {/* Species info */}
                <div className='flex-1 min-w-0'>
                  <h3 className='font-semibold text-foreground text-sm sm:text-base leading-tight mb-1'>
                    {name}
                  </h3>
                  <p className='text-xs sm:text-sm text-muted-foreground italic leading-tight'>
                    {scientificName}
                  </p>
                </div>

                {/* Score display */}
                <div className='flex-shrink-0 text-right'>
                  <div className='flex items-center justify-end gap-1.5'>
                    {/* The ramp colour reads as a swatch, matching the map
                          polygon, while the number itself stays on Ink. It used
                          to be the number's text colour, which never rendered
                          and would have been unreadable at the pale end. */}
                    <span
                      aria-hidden
                      className='size-2.5 shrink-0 rounded-full'
                      style={{ backgroundColor: getScoreColor(score) }}
                    />
                    <span className='text-xl sm:text-2xl font-bold text-foreground leading-tight'>
                      {Math.round(score * 10)}%
                    </span>
                  </div>
                  <div className='text-xs text-muted-foreground leading-tight'>
                    {tCommon('common.score')}:{' '}
                    {score.toLocaleString(i18n.language, {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    })}
                    /10
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
        <DialogFooter className='flex flex-row flex-wrap justify-end gap-2'>
          {!hideDirections && (
            <Button
              onClick={handleDirections}
              className='flex-1 has-[>svg]:px-3 sm:flex-none sm:has-[>svg]:px-4'
            >
              <Navigation />
              {t('featureInfo.getDirections')}
            </Button>
          )}
          {onView3D && (
            <Button
              onClick={onView3D}
              className='flex-1 has-[>svg]:px-3 sm:flex-none sm:has-[>svg]:px-4'
              variant='outline'
            >
              <Mountain />
              {t('featureInfo.view3d')}
            </Button>
          )}
          {dataNerdRegion && (
            <Button
              onClick={handleDataNerd}
              className='flex-1 has-[>svg]:px-3 sm:flex-none sm:has-[>svg]:px-4'
              variant='outline'
            >
              <BarChart2 />
              {t('featureInfo.dataNerd')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
