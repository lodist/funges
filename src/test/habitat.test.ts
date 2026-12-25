import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { DEFAULT_MAP_SPECIES, SPECIES_DATA } from '@/data/species';
import { SPECTACLES } from '@/lib/bloom';
import {
  HABITAT_MAX_ZOOM,
  habitatGradientCss,
  habitatLayerId,
  habitatResampling,
  habitatTilesUrl,
  hasHabitatMap,
} from '@/lib/habitat';
import { habitatShown, useMapStore } from '@/store/mapStore';

const GREEN = 'landuse_green';

/** A map that only remembers which of `ids` are visible. */
function fakeMap(ids: string[]) {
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
        getWest: () => 0,
        getEast: () => 15,
        getSouth: () => 40,
        getNorth: () => 50,
      }),
      setLayoutProperty: (id: string, _name: string, value: string) =>
        shown.set(id, value),
      setPaintProperty: () => {},
      getPaintProperty: () => undefined,
    } as unknown as MapLibreMap,
  };
}

const LIGHT = habitatLayerId('mushroom', false);
const DARK = habitatLayerId('mushroom', true);
const TRUMPET_LIGHT = habitatLayerId('black_chant', false);
const LAYERS = [
  GREEN,
  'hillshade',
  'mushroom_ne',
  'mushroom_se',
  LIGHT,
  DARK,
  TRUMPET_LIGHT,
];

describe('habitat maps', () => {
  it('exist for the drawn species, in Europe only', () => {
    expect(hasHabitatMap('mushroom', 'NE')).toBe(true);
    expect(hasHabitatMap('liberty_cap', 'SE')).toBe(true);
    expect(hasHabitatMap('mushroom', 'USE')).toBe(false);
    expect(hasHabitatMap('walnut', 'NE')).toBe(false);
    expect(hasHabitatMap(null, 'NE')).toBe(false);
  });

  it('exist for the species the map opens with, or nobody finds the switch', () => {
    expect(hasHabitatMap(DEFAULT_MAP_SPECIES, 'NE')).toBe(true);
  });

  it('have one tileset per theme', () => {
    expect(habitatTilesUrl('mushroom', false)).toMatch(
      /^pmtiles:\/\/.+\/habitat-mushroom-ember\.pmtiles$/
    );
    expect(habitatTilesUrl('mushroom', true)).toMatch(/-night\.pmtiles$/);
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
    expect(codes.filter(code => LIGHT.startsWith(code))).toEqual([]);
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

  it('waits where there is no habitat map, without forgetting the choice', () => {
    useMapStore.setState({ forecastRegion: 'USE' });
    expect(habitatShown(useMapStore.getState())).toBe(false);
    expect(visible()).toContain('mushroom_ne');
    useMapStore.setState({ forecastRegion: 'SE' });
    expect(habitatShown(useMapStore.getState())).toBe(true);
  });

  it('is off without a connection: its tiles are not in the offline packages', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(visible()).toEqual([GREEN, 'mushroom_ne', 'mushroom_se']);
  });

  it('is remembered', () => {
    useMapStore.getState().setMapView('habitat');
    expect(localStorage.getItem('mapView')).toBe('habitat');
  });
});
