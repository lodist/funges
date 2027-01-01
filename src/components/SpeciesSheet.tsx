import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ScorecardLine } from '@/components/ForecastScorecard';
import { ConditionsMeter, SeasonBar } from '@/components/SpeciesSignals';
import { SpeciesParts } from '@/components/guide/SpeciesParts';
import type { Recipe } from '@/data/recipes';
import type { SpeciesWithTranslations } from '@/data/species';
import { AlertTriangle, MapPin } from '@/lib/icons';
import { getSpeciesImage } from '@/lib/utils';
import { southern, speciesSeasons } from '@/lib/seasons';
import { useMapStore } from '@/store/mapStore';

interface SpeciesSheetProps {
  species: SpeciesWithTranslations | null;
  /** Today's score near the reader or in their region; absent = not scoring. */
  score?: number;
  /** Where `score` was read: "North Europe", "Within 100 km of you". */
  scopeLabel?: string;
  recipes: Recipe[];
  onClose: () => void;
}

/** Everything the catalog knows about one species, opened from its tile. */
export function SpeciesSheet({
  species,
  score,
  scopeLabel,
  recipes,
  onClose,
}: SpeciesSheetProps) {
  return (
    <Dialog open={species !== null} onOpenChange={open => !open && onClose()}>
      {species ? (
        <SpeciesBody
          species={species}
          score={score}
          scopeLabel={scopeLabel}
          recipes={recipes}
        />
      ) : null}
    </Dialog>
  );
}

/** The sheet's content. The species' own page (SpeciesDetailPage) opens on a
 *  scene instead and shares `SpeciesParts`. */
function SpeciesBody({
  species,
  score,
  scopeLabel,
  recipes,
}: Omit<SpeciesSheetProps, 'species' | 'onClose'> & {
  species: SpeciesWithTranslations;
}) {
  const { t } = useTranslation(['species', 'common']);
  const seasons = speciesSeasons(species.season);
  // Southern months where the reader is in Australia/New Zealand, or the species only is.
  const south = southern(
    useMapStore(state => state.forecastRegion),
    species.forecastRegions
  );

  const regions = (species.forecastRegions ?? []).map(region =>
    t(`common:worthForagingNow.regions.${region}`)
  );
  const image = getSpeciesImage(species.id);

  return (
    <DialogContent className='sm:max-w-3xl'>
      <div className='grid gap-6 sm:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]'>
        {image ? (
          <img
            src={image}
            alt={`${species.name} (${species.scientificName})`}
            className='aspect-square w-full rounded-card bg-muted object-cover'
          />
        ) : null}
        <div className='flex min-w-0 flex-col gap-5'>
          {/* The close button floats over the top right; the header keeps
              clear of it. */}
          <DialogHeader className='gap-1 pr-12 text-left sm:text-left'>
            <DialogTitle className='text-3xl leading-tight font-semibold hyphens-auto break-words'>
              {species.name}
            </DialogTitle>
            <DialogDescription className='text-base text-muted-foreground italic'>
              {species.scientificName}
            </DialogDescription>
          </DialogHeader>

          {species.psychoactive ? (
            <Badge variant='warning' className='whitespace-normal'>
              <AlertTriangle />
              {t('sheet.psychoactive')}
            </Badge>
          ) : null}

          {scopeLabel ? (
            <div className='flex flex-col gap-2'>
              <p className='type-micro text-muted-foreground'>
                {t('sheet.today', { place: scopeLabel })}
              </p>
              {score !== undefined ? (
                <ConditionsMeter score={score} />
              ) : (
                <p className='text-sm text-foreground'>{t('sheet.notToday')}</p>
              )}
            </div>
          ) : null}

          {/* Why to believe the meter: how today's forecast did on this
              species' recent finds, when there are enough. */}
          <ScorecardLine speciesId={species.id} />

          <div className='flex flex-col gap-2'>
            <p className='type-micro text-muted-foreground'>
              {t('season')}
              {seasons.length > 0
                ? ` · ${seasons
                    .map(season => t(`seasons.${season}`))
                    .join(', ')}`
                : null}
            </p>
            <SeasonBar seasons={seasons} south={south} />
          </div>

          <dl className='grid grid-cols-2 gap-4 text-sm'>
            {species.habitat ? (
              <div>
                <dt className='type-micro text-muted-foreground'>
                  {t('habitat')}
                </dt>
                <dd className='mt-1 text-foreground'>
                  {t(`habitats.${species.habitat}`)}
                </dd>
              </div>
            ) : null}
            {regions.length > 0 ? (
              <div>
                <dt className='type-micro text-muted-foreground'>
                  {t('sheet.whereItGrows')}
                </dt>
                <dd className='mt-1 text-foreground'>{regions.join(', ')}</dd>
              </div>
            ) : null}
          </dl>
        </div>
      </div>

      <p className='leading-relaxed text-foreground'>{species.description}</p>

      <SpeciesParts species={species} recipes={recipes} />

      <div className='flex flex-wrap gap-3'>
        <Button asChild>
          <Link to='/map' search={{ species: species.id }}>
            <MapPin />
            {t('viewOnMap')}
          </Link>
        </Button>
      </div>
    </DialogContent>
  );
}
