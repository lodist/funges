import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { DEFAULT_MAP_SPECIES, SPECIES_DATA } from '@/data/species';
import { SPECTACLES } from '@/lib/bloom';
import {
  HABITAT_MAX_ZOOM,
  habitatAreas,
  habitatGradientCss,
  habitatLayerId,
  habitatResampling,
  habitatTilesUrl,
  hasHabitatMap,
} from '@/lib/habitat';
import { habitatShown, useMapStore } from '@/store/mapStore';

// Staging only: these need the other species' files, and only porcini in Europe has one.
const onceAllHaveOne = it.skip;

const GREEN = 'landuse_green';

/** A map that only remembers which of `ids` are visible. */
function fakeMap(ids: string[], [west, south, east, north] = [0, 40, 15, 50]) {
  const shown = new Map<string, string>();
  return {
    shown,
    map: {
      getStyle: () => ({
        layers: ids.map(id =>
          id === GREEN
            ? { id, type: 'fill', 'source-layer': 'landuse' }
            : { id }
        ),
      }),
      getBounds: () => ({
        getWest: () => west,
        getEast: () => east,
        getSouth: () => south,
        getNorth: () => north,
      }),
      setLayoutProperty: (id: string, _name: string, value: string) =>
        shown.set(id, value),
      setPaintProperty: () => {},
      getPaintProperty: () => undefined,
    } as unknown as MapLibreMap,
  };
}

const LIGHT = habitatLayerId('mushroom', 'EU', false);
const DARK = habitatLayerId('mushroom', 'EU', true);
const US_LIGHT = habitatLayerId('mushroom', 'US', false);
const TRUMPET_LIGHT = habitatLayerId('black_chant', 'EU', false);
const LAYERS = [
  GREEN,
  'hillshade',
  'mushroom_ne',
  'mushroom_se',
  LIGHT,
  DARK,
  US_LIGHT,
  TRUMPET_LIGHT,
];

describe('habitat maps', () => {
  onceAllHaveOne('exist where the species has a forecast', () => {
    expect(hasHabitatMap('mushroom', 'NE')).toBe(true);
    expect(hasHabitatMap('walnut', 'USW')).toBe(true);
    expect(hasHabitatMap('kawakawa', 'ANZ')).toBe(true);
    expect(hasHabitatMap('kawakawa', 'SE')).toBe(false);
    expect(hasHabitatMap(null, 'NE')).toBe(false);
    expect(habitatAreas('mushroom')).toEqual(['EU', 'US', 'ANZ']);
    expect(habitatAreas('truffle_b')).toEqual(['EU']);
  });

  it('are left out for the species the model has no range for', () => {
    expect(hasHabitatMap('dandelion', 'NE')).toBe(false);
    expect(habitatAreas('plantain')).toEqual([]);
  });

  onceAllHaveOne(
    'exist for the species the map opens with, or nobody finds the switch',
    () => {
      for (const region of ['NE', 'SE', 'USE', 'USW', 'ANZ'] as const)
        expect(hasHabitatMap(DEFAULT_MAP_SPECIES, region)).toBe(true);
    }
  );

  it('have one file per area, painted in the colours of the theme', () => {
    expect(habitatTilesUrl('mushroom', 'EU', false)).toMatch(
      /^habitat:\/\/ember\/\{z\}\/\{x\}\/\{y\}\/http.+\/habitat\/v\d+\/EU\/mushroom\.pmtiles$/
    );
    expect(habitatTilesUrl('mushroom', 'US', true)).toMatch(
      /^habitat:\/\/night\/.+\/USA\/mushroom\.pmtiles$/
    );
    expect(habitatGradientCss(false)).not.toBe(habitatGradientCss(true));
  });

  it('are enlarged unsmoothed from where a tile pixel outgrows a screen pixel', () => {
    expect(habitatResampling(2)).toEqual([
      'step',
      ['zoom'],
      'linear',
      HABITAT_MAX_ZOOM - 1,
      'nearest',
    ]);
    expect(habitatResampling(1)[3]).toBe(HABITAT_MAX_ZOOM);
  });

  // The store takes any layer id starting with a species code for a score layer.
  it('have layer ids no species or spectacle code can match', () => {
    const codes = [
      ...SPECIES_DATA.map(species => species.id),
      ...SPECTACLES.map(spectacle => spectacle.code),
    ];
    expect(
      codes.filter(code => LIGHT.startsWith(code) || US_LIGHT.startsWith(code))
    ).toEqual([]);
  });
});

describe('the habitat view on the map', () => {
  beforeEach(() => {
    localStorage.clear();
    useMapStore.setState({
      mapView: 'habitat',
      selectedSpecies: 'mushroom',
      forecastRegion: 'NE',
      darkLayersVisible: false,
      hillshadeVisible: true,
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    useMapStore.setState({ mapView: 'forecast', mapRef: null });
  });

  const visible = () => {
    const { map, shown } = fakeMap(LAYERS);
    useMapStore.setState({ mapRef: map });
    useMapStore.getState().updateVisibleLayers();
    return LAYERS.filter(id => shown.get(id) === 'visible');
  };

  it('replaces the forecast, the relief shading and the green patches, in the theme’s colours', () => {
    expect(visible()).toEqual([LIGHT]);
    expect(useMapStore.getState().selectedSpeciesOnMap).toBe(true);
    useMapStore.setState({ darkLayersVisible: true });
    expect(visible()).toEqual([DARK]);
  });

  it('gives the forecast back', () => {
    useMapStore.setState({ mapView: 'forecast' });
    expect(visible()).toEqual([
      GREEN,
      'hillshade',
      'mushroom_ne',
      'mushroom_se',
    ]);
  });

  onceAllHaveOne('shows the areas in view', () => {
    const { map, shown } = fakeMap(LAYERS, [-120, 30, -80, 48]);
    useMapStore.setState({ mapRef: map, forecastRegion: 'USW' });
    useMapStore.getState().updateVisibleLayers();
    expect(shown.get(US_LIGHT)).toBe('visible');
    expect(shown.get(LIGHT)).toBe('none');
  });

  onceAllHaveOne(
    'waits where there is no habitat map, without forgetting the choice',
    () => {
      useMapStore.setState({
        selectedSpecies: 'black_chant',
        forecastRegion: 'ANZ',
      });
      expect(habitatShown(useMapStore.getState())).toBe(false);
      expect(visible()).not.toContain(TRUMPET_LIGHT);
      useMapStore.setState({ forecastRegion: 'SE' });
      expect(habitatShown(useMapStore.getState())).toBe(true);
      expect(visible()).toEqual([TRUMPET_LIGHT]);
    }
  );

  it('is off without a connection: its tiles are not in the offline packages', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(visible()).toEqual([GREEN, 'mushroom_ne', 'mushroom_se']);
  });

  it('is remembered', () => {
    useMapStore.getState().setMapView('habitat');
    expect(localStorage.getItem('mapView')).toBe('habitat');
  });
});
