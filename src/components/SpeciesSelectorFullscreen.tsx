import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Input } from '@/components/ui/input';
import { Search, X } from '@/lib/icons';
import { useTranslation } from 'react-i18next';
import { useMapStore } from '@/store/mapStore';
import { cn } from '@/lib/utils';
import { getSpeciesImage } from '@/lib/utils';
import { useOfflineStore } from '@/store/offlineStore';
import { usePWA } from '@/hooks/use-pwa';
import { CATEGORY_FILTERS, SPECIES_DATA, speciesNameKey } from '@/data/species';
import { CATEGORY_ICONS } from '@/lib/categoryIcons';
import { CategoryChips } from '@/components/CategoryChips';
import { SPECTACLES } from '@/lib/bloom';
import { IN_SEASON_CODE } from '@/lib/in-season';
import { useSelectMapSpecies } from '@/hooks/use-select-map-species';
import { useInSeasonWords } from '@/hooks/use-in-season-words';
import { InSeasonPicture } from '@/components/InSeason';
import { Button } from './ui/button';
import { motion } from 'framer-motion';
import { DURATION_BASE, EASE_STANDARD } from '@/lib/motion';
import { useIsMobile } from '@/hooks/use-mobile';

// The panel unmounts on close, so the chosen category lives here: someone
// browsing mushrooms who opens the panel again lands back on mushrooms.
// ponytail: module scope = remembered for the session, not across reloads.
let lastCategory = 'all';

interface SpeciesSelectorFullscreenProps {
  isOpen: boolean;
  onClose: () => void;
  className?: string;
}

const SpeciesSelectorFullscreen: React.FC<SpeciesSelectorFullscreenProps> = ({
  isOpen,
  onClose,
  className = '',
}) => {
  const { t } = useTranslation('map');
  const { t: tSpecies } = useTranslation('species');
  const { selectedSpecies, speciesOptions } = useMapStore();
  const select = useSelectMapSpecies();
  const inSeason = useInSeasonWords();
  const { cached } = useOfflineStore();
  // ponytail: offline caching is per-continent (no per-species data files exist),
  // so we can't tell which species a cached continent actually covers here —
  // treat "any continent cached" as "species are available offline".
  const hasAnyCachedRegion = Object.keys(cached).length > 0;
  const { isOnline } = usePWA();
  const isMobile = useIsMobile();

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setCategory] = useState(lastCategory);
  const setSelectedCategory = (category: string) => {
    lastCategory = category;
    setCategory(category);
  };

  // Close on escape key
  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    if (isOpen) {
      document.addEventListener('keydown', handleEscape);
      // Prevent body scroll when modal is open
      document.body.style.overflow = 'hidden';
    }

    return () => {
      document.removeEventListener('keydown', handleEscape);
      document.body.style.overflow = 'unset';
    };
  }, [isOpen, onClose]);

  // Category options for quick filters
  const categories = [
    { value: 'all', label: tSpecies('allTypes'), icon: CATEGORY_ICONS.all },
    ...CATEGORY_FILTERS.map(({ value, labelKey }) => ({
      value,
      label: tSpecies(labelKey),
      icon: CATEGORY_ICONS[value],
    })),
    {
      value: 'spectacle',
      label: t('bloom.spectacles'),
      icon: CATEGORY_ICONS.spectacle,
    },
  ];

  // Species, plus the spectacle layers under "Spectacles": they are picked like
  // a species but are not in the catalog, so each brings its own name.
  const options = [
    ...speciesOptions.map(option => {
      const speciesData = SPECIES_DATA.find(item => item.id === option.code);
      return {
        code: option.code,
        emoji: option.emoji,
        category: speciesData?.category as string | undefined,
        name: tSpecies(`list_of_species.${speciesNameKey(option.code)}`),
        scientificName: speciesData?.scientificName || option.code,
        image: getSpeciesImage(option.code),
      };
    }),
    // Unlike a species, every spectacle is offered everywhere: people travel to
    // see one, so an Australian can pick bluebells and read "No forecast here".
    ...SPECTACLES.map(spectacle => ({
      code: spectacle.code,
      emoji: spectacle.emoji,
      category: 'spectacle' as string | undefined,
      name: t(`${spectacle.keys}.name`),
      scientificName: spectacle.scientificName,
      image: getSpeciesImage(spectacle.code),
    })),
  ];

  // Filter and sort species based on search term and category
  const filteredSpecies = options
    .filter(option => {
      const term = searchTerm.toLowerCase();
      const matchesSearch =
        option.name.toLowerCase().includes(term) ||
        option.scientificName.toLowerCase().includes(term);
      const matchesCategory =
        selectedCategory === 'all' || option.category === selectedCategory;
      return matchesSearch && matchesCategory;
    })
    .sort((a, b) => a.scientificName.localeCompare(b.scientificName));

  const handleSpeciesSelect = (speciesCode: string) => {
    select(speciesCode, { remember: true });
    onClose();
  };

  const offline = !isOnline && !hasAnyCachedRegion;
  // Not one of the species found, so it stands above them and is not counted.
  const offersInSeason =
    selectedCategory === 'all' &&
    inSeason.species.length > 0 &&
    inSeason.title.toLowerCase().includes(searchTerm.toLowerCase());

  if (!isOpen) return null;

  // Portalled to <body>: the trigger sits in the map's `z-20` corner wrapper,
  // a stacking context that otherwise traps this overlay below the map's
  // right-hand control buttons (also `z-20`, later in the DOM).
  return createPortal(
    <motion.div
      layoutId='species-selector'
      initial={{ opacity: 0, scale: 0.8, y: 20 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.8, y: 20 }}
      transition={{ duration: DURATION_BASE, ease: EASE_STANDARD }}
      className={cn(
        'fixed inset-0 z-60 bg-black/15 backdrop-blur-lg',
        'flex flex-col w-full h-full',
        className
      )}
    >
      {/* Header */}
      <div className='flex items-center gap-4 px-6 py-4 bg-white/3 backdrop-blur-lg'>
        <div className='relative flex-1 max-w-md lg:max-w-lg xl:max-w-xl mx-auto'>
          <Search className='absolute left-3 top-1/2 transform -translate-y-1/2 text-white/60 h-5 w-5' />
          <Input
            type='text'
            placeholder={t('species.search')}
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            className='pl-12 pr-4 h-10 text-lg border-white/30 bg-white/20 text-white placeholder:text-white/60 focus:border-white/50 focus:ring-white/20 backdrop-blur-sm w-full'
            autoFocus={!isMobile}
          />
        </div>

        <Button
          variant='ghost'
          size='icon'
          onClick={onClose}
          aria-label={t('common:common.close')}
          className='bg-white/20 hover:bg-white/40 text-white border-white/30 hover:border-white/50 flex-shrink-0'
        >
          <X className='size-5' />
        </Button>
      </div>

      {/* Quick Filters */}
      <div className='px-6 py-3 bg-white/3 backdrop-blur-lg'>
        <CategoryChips
          tone='glass'
          chips={categories}
          value={selectedCategory}
          onChange={setSelectedCategory}
        />

        {/* Results Count */}
        <div className='text-sm text-white/60 mt-3 text-center'>
          {tSpecies('search.found')} {filteredSpecies.length}{' '}
          {tSpecies('search.species')}
        </div>
      </div>

      {/* Species grid */}
      <div className='flex-1 overflow-hidden bg-white/3 backdrop-blur-lg'>
        <div className='h-full overflow-y-auto p-6'>
          {offersInSeason && (
            <button
              type='button'
              disabled={offline}
              onClick={() => handleSpeciesSelect(IN_SEASON_CODE)}
              aria-pressed={selectedSpecies === IN_SEASON_CODE}
              className={cn(
                'focus-ring mb-4 flex w-full items-center gap-4 rounded-card p-3 text-left transition-shadow duration-base',
                'hover:shadow-[0_6px_20px_rgba(0,0,0,0.14)] disabled:cursor-not-allowed disabled:opacity-50',
                selectedSpecies === IN_SEASON_CODE
                  ? 'bg-secondary shadow-[0_6px_20px_rgba(0,0,0,0.14)]'
                  : 'bg-card shadow-[0_2px_16px_rgba(0,0,0,0.10)]'
              )}
            >
              <InSeasonPicture className='size-16' />
              <span className='min-w-0'>
                <span className='block font-semibold text-foreground'>
                  {inSeason.title}
                </span>
                <span className='mt-1 block text-sm text-muted-foreground'>
                  {inSeason.names}
                </span>
              </span>
            </button>
          )}
          {filteredSpecies.length === 0 ? (
            <motion.div
              className='text-center text-white/80 py-12'
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
            >
              <Search className='mx-auto mb-4 text-white/40 h-16 w-16' />
              <p className='text-lg font-medium'>{t('species.noResults')}</p>
              <p className='text-sm text-white/60'>
                {t(
                  'species.noResultsDescription',
                  'Nessuna specie trovata con questo nome'
                )}
              </p>
              {/* Clear filters button */}
              {(searchTerm !== '' || selectedCategory !== 'all') && (
                <Button
                  variant='outline'
                  onClick={() => {
                    setSearchTerm('');
                    setSelectedCategory('all');
                  }}
                  className='mt-4 bg-white/20 border-white/30 text-white hover:bg-white/30 hover:border-white/50'
                >
                  {tSpecies('search.clear')}
                </Button>
              )}
            </motion.div>
          ) : (
            <div className='grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4'>
              {filteredSpecies.map((species, _index) => {
                const disabled = offline;
                const isSelected = selectedSpecies === species.code;

                return (
                  <motion.button
                    key={species.code}
                    onClick={() =>
                      !disabled && handleSpeciesSelect(species.code)
                    }
                    disabled={disabled}
                    tabIndex={disabled ? -1 : 0}
                    title={
                      disabled ? t('species.notAvailableOffline') : species.name
                    }
                    aria-disabled={disabled}
                    // Trailhead (#213): no border — selection is a shadow
                    // lift + tint + the corner checkmark badge, not a ring.
                    className={cn(
                      'group relative bg-card rounded-card border-0 transition-all duration-base hover:shadow-[0_6px_20px_rgba(0,0,0,0.14)]',
                      'p-4 text-center min-h-[140px] flex flex-col items-center justify-center',
                      'hover:scale-105 active:scale-95',
                      disabled
                        ? 'opacity-50 cursor-not-allowed'
                        : isSelected
                          ? 'shadow-[0_6px_20px_rgba(0,0,0,0.14)] bg-secondary scale-105'
                          : 'shadow-[0_2px_16px_rgba(0,0,0,0.10)]'
                    )}
                  >
                    {/* Selection indicator */}
                    {isSelected && (
                      <div className='absolute -top-3 -right-3 w-8 h-8 bg-happy-600 rounded-full flex items-center justify-center shadow-[0_2px_8px_rgba(0,0,0,0.18)] border-2 border-white'>
                        <div className='w-3 h-3 bg-white rounded-full' />
                      </div>
                    )}

                    {/* Species Image */}
                    <div
                      className={cn(
                        'relative w-16 h-16 bg-secondary bg-secondary overflow-hidden rounded-lg mb-3',
                        'flex-shrink-0 transition-transform duration-base group-hover:scale-110'
                      )}
                    >
                      {species.image ? (
                        <img
                          src={species.image}
                          alt={species.name}
                          className='w-full h-full object-cover object-center'
                          loading='lazy'
                        />
                      ) : (
                        <div className='w-full h-full flex items-center justify-center text-2xl'>
                          {species.emoji}
                        </div>
                      )}
                      <div className='absolute inset-0 bg-black/10' />
                    </div>

                    {/* Species name */}
                    <div className='flex-1 min-w-0'>
                      <h3
                        className={cn(
                          'font-semibold text-foreground leading-tight mb-1 break-words text-sm',
                          isSelected && 'text-secondary-foreground'
                        )}
                      >
                        {species.name}
                      </h3>

                      {/* Scientific name */}
                      <p className='text-xs text-muted-foreground italic leading-tight break-words'>
                        {species.scientificName}
                      </p>
                    </div>

                    {/* Offline indicator */}
                    {disabled && (
                      <div className='absolute top-2 left-2'>
                        <div className='w-2 h-2 bg-destructive rounded-full' />
                      </div>
                    )}
                  </motion.button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </motion.div>,
    document.body
  );
};

export default SpeciesSelectorFullscreen;
