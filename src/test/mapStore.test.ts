import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { getSpeciesOptions } from '@/data/species';
import { BLOOM_CODE, bloomFillColor, unixDay } from '@/lib/bloom';
import { forecastOpacity } from '@/lib/forecast';
import {
  forecastRegionForCoordinate,
  layerRegion,
  MAP_THEMES,
  resolveDataNerdRegion,
  useMapStore,
} from '@/store/mapStore';

describe('forecastRegionForCoordinate', () => {
  it.each([
    [[7.3, 47.8], 'NE'],
    [[12.5, 41.9], 'SE'],
    [[-74, 40.7], 'USE'],
    [[-122.4, 37.8], 'USW'],
    [[151.2, -33.9], 'ANZ'], // Sydney
    [[174.8, -41.3], 'ANZ'], // Wellington
    [[37.6, 55.75], 'RU'], // Moscow
    [[30.3, 59.94], 'RU'], // St Petersburg
    [[20.5, 54.71], 'RU'], // Kaliningrad
    [[49.12, 55.79], 'RU'], // Kazan
    [[82.92, 55.03], 'RU'], // Novosibirsk
    [[129.73, 62.03], 'RU'], // Yakutsk
    [[131.89, 43.12], 'RU'], // Vladivostok
    [[177.5, 64.73], 'RU'], // Anadyr
    [[24.94, 60.17], 'NE'], // Helsinki, over the border
    [[36.23, 49.99], 'NE'], // Kharkiv, Ukraine
    [[33.52, 44.6], 'SE'], // Sevastopol: Crimea stays out
  ] as const)('maps %s to %s', (coordinate, expected) => {
    expect(forecastRegionForCoordinate([...coordinate])).toBe(expected);
  });
});

const NE_CENTER: [number, number] = [7.3359, 47.7508];
const USE_CENTER: [number, number] = [-74, 40.7];

describe('regional species options', () => {
  beforeEach(() => {
    localStorage.clear();
    useMapStore.setState({
      userLocation: null,
      forecastRegion: 'NE',
      selectedSpecies: 'mushroom',
      speciesOptions: getSpeciesOptions('NE'),
    });
  });

  it('removes species that have no layer in the selected region', () => {
    useMapStore.getState().setCenter(USE_CENTER);
    const state = useMapStore.getState();

    expect(state.speciesOptions.some(option => option.code === 'parasol')).toBe(
      false
    );
    expect(state.speciesOptions.some(option => option.code === 'chant')).toBe(
      true
    );
  });

  // The species list must follow the viewport even once a GPS fix exists: the fix
  // says where the user stands, not what the map is showing.
  it('updates the species list when panning away from the geolocated region', () => {
    useMapStore.setState({
      userLocation: USE_CENTER,
      forecastRegion: 'USE',
      speciesOptions: getSpeciesOptions('USE'),
    });
    useMapStore.getState().setCenter(NE_CENTER);
    const { speciesOptions, forecastRegion } = useMapStore.getState();

    expect(forecastRegion).toBe('NE');
    expect(speciesOptions.some(option => option.code === 'chant')).toBe(true);
    expect(speciesOptions.some(option => option.code === 'masterwort')).toBe(
      true
    );
    expect(speciesOptions.some(option => option.code === 'pacific_chant')).toBe(
      false
    );
  });

  // setCenter runs on MapLibre's `move` event, i.e. every animation frame.
  it('leaves the species list untouched while panning inside one region', () => {
    const before = useMapStore.getState().speciesOptions;
    useMapStore.getState().setCenter([7.4, 47.8]);
    useMapStore.getState().setCenter([7.5, 47.9]);
    const state = useMapStore.getState();

    expect(state.speciesOptions).toBe(before);
    expect(state.center).toEqual([7.5, 47.9]);
  });

  // Panning must never change the species: the region just has no layer for it.
  it('keeps the selected species in a region that does not forecast it', () => {
    useMapStore.getState().setSelectedSpecies('masterwort'); // NE/SE only
    useMapStore.getState().setCenter(USE_CENTER);
    const state = useMapStore.getState();

    expect(state.selectedSpecies).toBe('masterwort');
    expect(state.speciesOptions.some(o => o.code === 'masterwort')).toBe(false);
    expect(localStorage.getItem('selectedSpecies')).toBe('masterwort');
  });

  it('replaces a code that is not a map species at all', () => {
    useMapStore.setState({ selectedSpecies: 'no-such-species' });
    useMapStore.getState().setCenter(USE_CENTER);

    // What is in season: the map opens on it.
    expect(useMapStore.getState().selectedSpecies).toBe('in-season');
  });

  // MapPage mirrors the URL's ?species here, falling back to the default when the
  // query names no map species. That fallback must not overwrite what the user
  // last picked.
  it('does not persist a species mirrored from the URL', () => {
    useMapStore.getState().setSelectedSpecies('masterwort');
    useMapStore.getState().syncSelectedSpecies('mushroom');

    expect(useMapStore.getState().selectedSpecies).toBe('mushroom');
    expect(localStorage.getItem('selectedSpecies')).toBe('masterwort');
  });

  it('filters the catalog per region', () => {
    expect(
      getSpeciesOptions('USE').some(option => option.code === 'garlic')
    ).toBe(false);
    expect(
      getSpeciesOptions('NE').some(option => option.code === 'garlic')
    ).toBe(true);
    expect(
      getSpeciesOptions('NE').some(option => option.code === 'pacific_chant')
    ).toBe(false);
    expect(
      getSpeciesOptions('USE').some(option => option.code === 'pacific_chant')
    ).toBe(true);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('layerRegion', () => {
  it.each([
    ['mushroom_ne', 'ne'],
    ['mushroom_se', 'se'],
    ['mushroom_use', 'use'],
    ['mushroom_usw', 'usw'],
    ['walnut_se_numbers', 'se'],
  ])('extracts %s -> %s', (id, expected) => {
    expect(layerRegion(id)).toBe(expected);
  });

  it('returns null for a layer id with no known region suffix', () => {
    expect(layerRegion('background')).toBeNull();
  });
});

describe('resolveDataNerdRegion', () => {
  it.each([
    ['mushroom_ne', 'NE'],
    ['mushroom_se', 'SE'],
    ['mushroom_use', 'USE'],
    ['mushroom_usw', 'USW'],
    ['walnut_se_numbers', 'SE'],
    ['shaggy_mane_anz', 'ANZ'],
    ['mushroom_ru', 'RU'],
  ])('resolves %s -> %s', (id, expected) => {
    expect(resolveDataNerdRegion(id)).toBe(expected);
  });

  it('returns null for an unrecognized layer id (no false-positive region match)', () => {
    expect(resolveDataNerdRegion('background')).toBeNull();
  });
});

describe('setMapStyleIndex', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('defaults to index 0 (Light) with no stored preference', () => {
    expect(useMapStore.getState().mapStyleIndex).toBe(0);
    expect(useMapStore.getState().mapStyle).toBe('/funges_style.json');
    expect(useMapStore.getState().darkLayersVisible).toBe(false);
  });

  it('sets the style URL, index, and persists to localStorage for a light theme', () => {
    useMapStore.getState().setMapStyleIndex(2);
    const state = useMapStore.getState();
    expect(state.mapStyleIndex).toBe(2);
    expect(state.mapStyle).toBe('/funges_style_positron.json');
    expect(state.darkLayersVisible).toBe(false);
    expect(localStorage.getItem('mapStyleIndex')).toBe('2');
  });

  it('marks darkLayersVisible for Dark and Dark Matter indexes', () => {
    useMapStore.getState().setMapStyleIndex(1);
    expect(useMapStore.getState().darkLayersVisible).toBe(true);

    useMapStore.getState().setMapStyleIndex(3);
    expect(useMapStore.getState().darkLayersVisible).toBe(true);
  });

  it('selects the Topographic style at index 4', () => {
    useMapStore.getState().setMapStyleIndex(4);
    const state = useMapStore.getState();
    expect(state.mapStyle).toBe('/funges_style_topographic.json');
    expect(state.darkLayersVisible).toBe(false);
  });

  it('ignores out-of-range indexes and leaves state untouched', () => {
    useMapStore.getState().setMapStyleIndex(2);
    useMapStore.getState().setMapStyleIndex(99);
    expect(useMapStore.getState().mapStyleIndex).toBe(2);
    expect(localStorage.getItem('mapStyleIndex')).toBe('2');
  });
});

describe('the pins of My spots', () => {
  it('show until they are hidden, and the choice is kept', () => {
    expect(useMapStore.getState().spotsVisible).toBe(true);
    useMapStore.getState().setSpotsVisible(false);
    expect(useMapStore.getState().spotsVisible).toBe(false);
    expect(localStorage.getItem('spotsVisible')).toBe('false');
    useMapStore.getState().setSpotsVisible(true);
  });

  it('can leave out some kinds, and the choice is kept', () => {
    const { setSpotKindVisible } = useMapStore.getState();
    setSpotKindVisible('berry', false);
    setSpotKindVisible('mushroom', false);
    expect(useMapStore.getState().spotKindsHidden).toEqual([
      'mushroom',
      'berry',
    ]);
    expect(localStorage.getItem('spotKindsHidden')).toBe('mushroom,berry');
    setSpotKindVisible('mushroom', true);
    setSpotKindVisible('berry', true);
    expect(useMapStore.getState().spotKindsHidden).toEqual([]);
  });
});

describe('MAP_THEMES', () => {
  it('has exactly 5 themes, each pointing at a valid style index', () => {
    expect(MAP_THEMES).toHaveLength(5);
    const indexes = MAP_THEMES.map(theme => theme.styleIndex).sort();
    expect(indexes).toEqual([0, 1, 2, 3, 4]);
  });

  it('includes light, dark, white, darkmatter, and topographic', () => {
    expect(MAP_THEMES.map(theme => theme.id).sort()).toEqual([
      'dark',
      'darkmatter',
      'light',
      'topographic',
      'white',
    ]);
  });
});

describe('offline viewport persistence', () => {
  beforeEach(() => localStorage.clear());

  it('persists the last map center and zoom for an offline restart', () => {
    useMapStore.getState().setCenter([-105.5, 39]);
    useMapStore.getState().setZoom(8);

    expect(localStorage.getItem('mapCenter')).toBe('[-105.5,39]');
    expect(localStorage.getItem('mapZoom')).toBe('8');
  });
});

describe('getUserLocation', () => {
  it('keeps precise coordinates on-device', async () => {
    const position = {
      coords: {
        latitude: 47.7508,
        longitude: 7.3359,
      },
    } as GeolocationPosition;
    const fetchSpy = vi.fn();

    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('navigator', {
      ...navigator,
      geolocation: {
        getCurrentPosition: vi.fn(success => success(position)),
      },
    });

    await expect(useMapStore.getState().getUserLocation()).resolves.toBe(
      position
    );

    expect(useMapStore.getState().userLocation).toEqual([7.3359, 47.7508]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

// The selection outlives region changes, so layer visibility has to cover every
// map species, and the "no forecast here" notice has to follow what was drawn.
describe('updateVisibleLayers with a selection from another region', () => {
  const US_WEST_VIEW = { w: -124, e: -110, s: 35, n: 48 };

  function fakeMap(layerIds: string[], view = US_WEST_VIEW) {
    const visibility: Record<string, string> = {};
    const set: string[] = [];
    const paint: Record<string, unknown> = {};
    const map = {
      getStyle: () => ({ layers: layerIds.map(id => ({ id })) }),
      getBounds: () => ({
        getWest: () => view.w,
        getEast: () => view.e,
        getSouth: () => view.s,
        getNorth: () => view.n,
      }),
      setLayoutProperty: (id: string, _key: string, value: string) => {
        visibility[id] = value;
      },
      getPaintProperty: () => undefined,
      setPaintProperty: (id: string, key: string, value: unknown) => {
        paint[id] = value;
        set.push(`${id} ${key}`);
      },
    };
    return { visibility, paint, set, map: map as unknown as MapLibreMap };
  }

  function run(selectedSpecies: string, layerIds: string[]) {
    const { visibility, map } = fakeMap(layerIds);
    useMapStore.setState({
      mapRef: map,
      selectedSpecies,
      forecastRegion: 'USW',
      speciesOptions: getSpeciesOptions('USW'),
    });
    useMapStore.getState().updateVisibleLayers();
    return visibility;
  }

  it('draws a US-East species in a US-West view and hides the old one', () => {
    const visibility = run('smooth_chant', [
      'smooth_chant_use',
      'pacific_chant_usw',
    ]);

    expect(visibility.smooth_chant_use).toBe('visible');
    expect(visibility.pacific_chant_usw).toBe('none');
    expect(useMapStore.getState().selectedSpeciesOnMap).toBe(true);
  });

  it('fades the areas by their score, without outlines', () => {
    const { visibility, set, map } = fakeMap(['mushroom_ne', 'mushroom_ru'], {
      w: 20,
      e: 40,
      s: 55,
      n: 62,
    });
    useMapStore.setState({ mapRef: map, selectedSpecies: 'mushroom' });
    useMapStore.getState().updateVisibleLayers();

    expect(visibility).toEqual({
      mushroom_ne: 'visible',
      mushroom_ru: 'visible',
    });
    expect(set).toEqual([
      'mushroom_ne fill-opacity',
      'mushroom_ne fill-antialias',
      'mushroom_ru fill-opacity',
      'mushroom_ru fill-antialias',
    ]);
  });

  it('paints what is in season by the best of the list where the map is', () => {
    const { visibility, paint, map } = fakeMap(
      ['in-season_usw', 'in-season_ne', 'mushroom_usw'],
      US_WEST_VIEW
    );
    const inSeason = {
      USW: { species: ['rose_hips', 'matsutake'] },
      NE: { species: ['oyster-mushroom'] },
    };
    useMapStore.setState({
      mapRef: map,
      selectedSpecies: 'in-season',
      forecastRegion: 'USW',
      inSeason,
    });
    useMapStore.getState().updateVisibleLayers();

    expect(visibility).toEqual({
      'in-season_usw': 'visible',
      'in-season_ne': 'none', // Europe is out of view
      mushroom_usw: 'none',
    });
    expect(paint['in-season_usw']).toBe(false); // fill-antialias, set last
    const opacity = JSON.stringify(forecastOpacity(inSeason.USW.species, 0));
    expect(opacity).toContain('"max"');
    expect(opacity).toContain('matsutake_score');

    // Nothing to paint until the list is there.
    useMapStore.setState({ inSeason: null });
    useMapStore.getState().updateVisibleLayers();
    expect(visibility['in-season_usw']).toBe('none');
  });

  it('draws the cherry blossom layer, coloured for the slider day', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 3, 15));
    const { visibility, paint, map } = fakeMap([
      'cherry_blossom_usw',
      'cherry_blossom_ne',
      'mushroom_usw',
    ]);
    useMapStore.setState({
      mapRef: map,
      selectedSpecies: BLOOM_CODE,
      activeDay: 3,
    });
    useMapStore.getState().updateVisibleLayers();
    useMapStore.setState({ activeDay: 0 });

    expect(visibility.cherry_blossom_usw).toBe('visible');
    expect(visibility.cherry_blossom_ne).toBe('none'); // Europe is out of view
    expect(visibility.mushroom_usw).toBe('none');
    expect(paint.cherry_blossom_usw).toEqual(
      bloomFillColor(unixDay(new Date()) + 3)
    );
    expect(useMapStore.getState().selectedSpeciesOnMap).toBe(true);
  });

  it('hides the cherry blossom layer out of season', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 7, 1));
    const { visibility, map } = fakeMap(['cherry_blossom_usw']);
    useMapStore.setState({ mapRef: map, selectedSpecies: BLOOM_CODE });
    useMapStore.getState().updateVisibleLayers();

    expect(visibility.cherry_blossom_usw).toBe('none');
    expect(useMapStore.getState().selectedSpeciesOnMap).toBe(false);
  });

  it('hides a Europe-only selection over the US and reports nothing drawn', () => {
    const visibility = run('parasol', ['parasol_ne', 'mushroom_usw']);

    expect(visibility.parasol_ne).toBe('none');
    expect(visibility.mushroom_usw).toBe('none');
    expect(useMapStore.getState().selectedSpeciesOnMap).toBe(false);
  });
});
