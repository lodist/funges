import React, { useState } from 'react';
import { ChevronDown } from '@/lib/icons';
import { useTranslation } from 'react-i18next';
import { useMapStore } from '@/store/mapStore';
import { BAND_SURFACE_CLASS } from '@/lib/band-surface';
import { cn } from '@/lib/utils';
import { getSpeciesImage } from '@/lib/utils';
import { getSpeciesById } from '@/data/species';
import { bloomInSeason, spectacleByCode, type BloomRegion } from '@/lib/bloom';
import { IN_SEASON_CODE } from '@/lib/in-season';
import SpeciesSelectorFullscreen from './SpeciesSelectorFullscreen';
import { useInSeasonWords } from '@/hooks/use-in-season-words';
import { InSeasonPicture, InSeasonRow } from './InSeason';
import { motion, AnimatePresence } from 'framer-motion';

interface SpeciesSelectorProps {
  className?: string;
}

const SpeciesSelector: React.FC<SpeciesSelectorProps> = ({
  className = '',
}) => {
  const { t } = useTranslation('map');
  const { t: tSpecies } = useTranslation('species');
  const { selectedSpecies, selectedSpeciesOnMap, forecastRegion } =
    useMapStore();
  const isInSeason = selectedSpecies === IN_SEASON_CODE;
  const inSeason = useInSeasonWords();

  const [isOpen, setIsOpen] = useState(false);

  // One trigger, not two. The tile and the pill were separate branches of the
  // same control: the pill was the unreachable one (the store boots to a
  // species and never clears it back to null), so it shipped untested — a
  // `justify-between` with no `flex` to justify, and a 32px box under the 44px
  // floor. It was still reachable through a stale persisted code, which is the
  // one path that has to keep working, so the tile now degrades into that state
  // instead of a second component doing it badly.
  //
  // Resolved from the whole catalog, not the region's options: the selection
  // survives panning into a region that has no forecast for it.
  const species = selectedSpecies ? getSpeciesById(selectedSpecies) : undefined;
  // A spectacle (cherry blossom, ...) is picked like a species but has no catalog
  // entry; its picture sits with the species' in src/assets/species.
  const spectacle = spectacleByCode(selectedSpecies);
  // The region the map is centred on: its season, its "starts on" line.
  const here = forecastRegion.toLowerCase() as BloomRegion;
  const selected = spectacle
    ? {
        id: spectacle.code,
        emoji: spectacle.emoji,
        name: t(`${spectacle.keys}.name`),
        scientificName: spectacle.scientificName,
      }
    : species && {
        id: species.id,
        emoji: species.emoji,
        name: tSpecies(`list_of_species.${species.nameKey}`),
        scientificName: species.scientificName || species.id,
      };

  const speciesName = isInSeason
    ? inSeason.title
    : selected
      ? selected.name
      : null;

  return (
    <div className={cn('relative', className)}>
      <motion.button
        type='button'
        onClick={() => setIsOpen(!isOpen)}
        aria-haspopup='dialog'
        aria-expanded={isOpen}
        // The name is announced once. It used to arrive three times — the img
        // alt, the heading and, through the binomial, a third partial read —
        // and none of them said what the button does.
        aria-label={
          speciesName ? `${t('species.select')}: ${speciesName}` : undefined
        }
        // Trailhead (#213): floating map control. The depth is the `raised`
        // role, not a hand-rolled `shadow-[0_2px_10px_rgba(0,0,0,0.18)]` — that
        // value tracked neither the scale nor the dark-theme inset highlight
        // that is the real depth cue there.
        //
        // The fill is opaque `--card`, and it is deliberately NOT the nav
        // glass. Measured: 90%-white glass over the darkest pixel the map can
        // put under it composites to rgb(230,230,230), where the 12px binomial
        // (Stone) reads **4.32:1** — under the 4.5:1 floor. This is what the
        // Glass Scope Rule means by "not text-heavy": two lines of type over an
        // unpredictable ground is the case glass cannot carry. Opaque, the same
        // two lines read **16.02:1** and **5.29:1** on Field Paper and
        // **10.20:1** and **7.84:1** on Night Surface, on every tile the map
        // can produce. The 5% translucency this drops was never visible; the
        // `backdrop-blur-sm` behind it was blurring almost nothing for a
        // compositing layer.
        //
        // Hover is `.elevation-interactive`, the sanctioned escalation to
        // raised-hover: the surface gets heavier, it does not move and it does
        // not swap its fill. Every fill tried for that hover so far has been
        // theme-blind on one side or the other.
        className={cn(
          // On the band, like the map's dock: the two things that say what the map
          // shows wear the same green, the tools stay glass.
          'elevation-raised elevation-interactive focus-ring',
          BAND_SURFACE_CLASS,
          'flex h-16 items-center gap-3 rounded-card py-2 pl-2 pr-3 text-left',
          // `truncate` needs a bound to truncate against. Without one the tile
          // grew with the name and walked toward the map controls at top-right.
          'max-w-[min(18rem,calc(100vw-5.5rem))]'
        )}
        whileTap={{ scale: 0.95 }}
        // Motion (#225): a spring is deliberate for press feedback — it is
        // the one place the scale does not apply. The `duration: 0.2` that
        // used to sit here was discarded by framer-motion (stiffness and
        // damping override it), so it only ever documented a lie.
        // The matching `whileHover` scale had no such licence and is gone;
        // Weight-Not-Movement owns hover.
        transition={{ type: 'spring', stiffness: 400, damping: 25 }}
      >
        {isInSeason && <InSeasonPicture className='h-12 w-12' />}
        {selected && (
          <span
            aria-hidden='true'
            className='relative flex h-12 w-12 flex-shrink-0 items-center justify-center overflow-hidden rounded-lg bg-secondary text-lg'
          >
            {/* The emoji sits underneath as the fallback rather than beside the
                image as a branch. `getSpeciesImage` only builds a URL and never
                returns null for a missing file, so the old ternary on its
                return value could not reach the emoji — a missing .webp painted
                a broken-image glyph instead. `key` remounts the img per species
                so the hidden flag cannot survive a selection change. */}
            {selected.emoji}
            <img
              key={selected.id}
              src={getSpeciesImage(selected.id) ?? undefined}
              alt=''
              className='absolute inset-0 h-full w-full object-cover object-center'
              loading='lazy'
              onError={e => {
                e.currentTarget.hidden = true;
              }}
            />
            {/* The 10% black wash that used to sit here darkened the one asset
                the whole recognition strategy rests on and carried no text to
                make legible. */}
          </span>
        )}

        <span className='min-w-0 flex-1'>
          {/* A span, not an h3. `h1,h2,h3` take Space Grotesk from a global base
              rule, so a 14px heading here put the display face on a label and
              opened a heading level inside a map control with no section under
              it. Label is Public Sans. */}
          <span className='block truncate text-sm font-semibold leading-tight text-happy-50'>
            {speciesName ?? t('species.select')}
          </span>
          {selected && (
            <span className='mt-1 block truncate text-xs italic leading-tight text-happy-100'>
              {selected.scientificName}
            </span>
          )}
          {isInSeason && inSeason.names && (
            <span className='mt-1 block truncate text-xs leading-tight text-happy-100'>
              {inSeason.names}
            </span>
          )}
        </span>

        {/* The tile had no affordance at all — only the unreachable pill drew a
            chevron. 16px is the system's inline icon size; the pill's 12px was
            below it. */}
        <ChevronDown
          aria-hidden='true'
          className={cn(
            'h-4 w-4 flex-shrink-0 text-happy-100 transition-transform duration-base',
            isOpen && 'rotate-180'
          )}
        />
      </motion.button>

      <InSeasonRow className='mt-2' />

      {/* Without this an empty map reads as a bug: the species is still
          selected, the region just has no layer for it. Same opaque card as the
          tile above, for the same contrast reasons. */}
      {/* The live region stays mounted and only its content changes: many
          screen readers skip a status element that arrives already filled. */}
      {/* Cherry blossom is drawn from 1 February to 30 June; outside that the same
          notice says when it starts, or its empty map reads as a bug too. */}
      <div role='status'>
        {isInSeason && inSeason.few && (
          <p className='elevation-raised mt-2 max-w-[min(18rem,calc(100vw-5.5rem))] rounded-card bg-card px-3 py-2 text-xs text-muted-foreground'>
            {t('species.littleInSeason')}
          </p>
        )}
        {selected &&
          (spectacle &&
          spectacle.regions.includes(here) &&
          !bloomInSeason(new Date(), spectacle, here) ? (
            <p className='elevation-raised mt-2 max-w-[min(18rem,calc(100vw-5.5rem))] rounded-card bg-card px-3 py-2 text-xs text-muted-foreground'>
              {t([
                `${spectacle.keys}.offSeason_${here}`,
                `${spectacle.keys}.offSeason`,
              ])}
            </p>
          ) : (
            !selectedSpeciesOnMap && (
              <p className='elevation-raised mt-2 max-w-[min(18rem,calc(100vw-5.5rem))] rounded-card bg-card px-3 py-2 text-xs text-muted-foreground'>
                {t('species.notForecastHere', { species: speciesName })}
              </p>
            )
          ))}
      </div>

      {/* Gated here rather than inside the child. AnimatePresence only plays an
          exit when the element it wraps unmounts, and the child's own
          `if (!isOpen) return null` kept it mounted forever — so the panel's
          exit animation had never once run. */}
      <AnimatePresence>
        {isOpen && (
          <SpeciesSelectorFullscreen
            isOpen={isOpen}
            onClose={() => setIsOpen(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
};

export default SpeciesSelector;
