import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeoJSONFeature } from 'maplibre-gl';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from '@/i18n';
import FeatureInfoModal from '@/components/FeatureInfoModal';
import { RegionRules } from '@/components/PickingRules';
import RULES from '@/data/picking-rules.json';
import { inForce, loadPickingRules } from '@/lib/picking-rules';
import { LANGUAGES } from '@/lib/languages';

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }));

const area = (
  geometry: GeoJSON.Geometry,
  properties: Record<string, number> = { boletus_score: 7.2 }
) => ({ type: 'Feature', properties, geometry }) as unknown as GeoJSONFeature;
const point = (lng: number, lat: number, properties?: Record<string, number>) =>
  area({ type: 'Point', coordinates: [lng, lat] }, properties);

const TODAY = '2026-12-29';
const regionsAt = async (feature: GeoJSONFeature) =>
  (await loadPickingRules()).at(feature, TODAY).map(([id]) => id);

describe('which rules hold where', () => {
  it.each([
    ['Verona', 10.99, 45.44, 'it-veneto'],
    ['Bolzano', 11.35, 46.5, 'it-bolzano'],
    ['Soria', -2.47, 41.76, 'es-castilla-y-leon'],
    ['Lugano', 8.95, 46.0, 'ch-ticino'],
    ['Besançon', 6.02, 47.24, 'fr-doubs'],
    ['Paris', 2.35, 48.85, 'france'],
    ['Portland', -122.68, 45.52, 'oregon'],
    ['Sydney', 151.2, -33.87, 'new-south-wales'],
    ['Vladivostok', 131.9, 43.1, 'russia'],
  ])('%s', async (_, lng, lat, region) => {
    expect(await regionsAt(point(lng, lat))).toEqual([region]);
  });

  it.each([
    ['San Marino', 12.45, 43.94],
    ['Washington, DC', -77.03, 38.9],
    ['the Atlantic', -20, 45],
    ['Tokyo', 139.7, 35.7],
  ])('none in %s', async (_, lng, lat) => {
    expect(await regionsAt(point(lng, lat))).toEqual([]);
  });

  it('lists both sides of a border, the middle of the area first', async () => {
    // Across Lake Garda, most of it in Veneto.
    const cell = area({
      type: 'Polygon',
      coordinates: [
        [
          [10.55, 45.6],
          [10.95, 45.6],
          [10.95, 45.65],
          [10.55, 45.65],
          [10.55, 45.6],
        ],
      ],
    });
    expect(await regionsAt(cell)).toEqual(['it-veneto', 'it-lombardia']);
  });

  it('asks again once a yearly rule has run out', () => {
    const rule = {
      permit: 'none',
      limit: 'none',
      until: '2027-05-31',
    } as const;
    expect(inForce(rule, '2027-05-31').permit).toBe('none');
    expect(inForce(rule, '2027-06-01')).toMatchObject({ permit: 'unknown' });
    expect(inForce(rule, '2027-06-01').limit).toBeUndefined();
  });
});

describe('the line in the area panel', () => {
  beforeEach(() => i18n.changeLanguage('en'));
  const open = (feature: GeoJSONFeature) =>
    render(<FeatureInfoModal feature={feature} open onClose={vi.fn()} />);

  it('says the permit and the limit, and opens to the details', async () => {
    const user = userEvent.setup();
    open(point(10.99, 45.44));
    const line = await screen.findByRole('button', { name: /^Veneto:/ });
    expect(line).toHaveTextContent('Veneto: Permit needed, up to 3 kg a day');
    expect(screen.queryByText('Only in daylight.')).not.toBeInTheDocument();
    // It scrolls with the species, so that it takes no fixed room from them.
    expect(line.closest('.overflow-y-auto')).toContainElement(
      screen.getByText('Boletus')
    );

    await user.click(line);
    expect(
      screen.getByText('Picking days: Tuesday, Friday, and Sunday.')
    ).toBeInTheDocument();
    expect(screen.getByText('Only in daylight.')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Official source' })
    ).toHaveAttribute(
      'href',
      'https://www.regione.veneto.it/web/enti-locali/raccolta-funghi'
    );
    expect(screen.getByText(/^Checked on December 29, 2026/)).toBeVisible();
  });

  it('only says whom to ask where the rules are not clear', async () => {
    const user = userEvent.setup();
    open(point(-99, 31)); // Texas
    const line = await screen.findByRole('button', { name: /^Texas:/ });
    expect(line).toHaveTextContent('Texas: Ask the park first');
    await user.click(line);
    expect(screen.getByText(/don't mention mushrooms/)).toBeInTheDocument();
    expect(screen.queryByText(/daily limit/)).not.toBeInTheDocument();
  });

  it('says that truffles have their own rules, where the list has any', async () => {
    const user = userEvent.setup();
    const { unmount } = open(point(10.99, 45.44));
    await user.click(await screen.findByRole('button', { name: /^Veneto:/ }));
    expect(screen.queryByText(/truffles/)).toBeNull();
    unmount();
    open(point(10.99, 45.44, { boletus_score: 7, truffle_b_score: 7 }));
    await user.click(await screen.findByRole('button', { name: /^Veneto:/ }));
    expect(screen.getByText(/don't cover truffles/)).toBeInTheDocument();
  });

  it('stays away from lists without mushrooms to eat', async () => {
    await loadPickingRules();
    const { unmount } = open(point(10.99, 45.44, { dandelion_score: 8 }));
    expect(screen.queryByText('Mushroom picking rules')).toBeNull();
    unmount();
    open(point(10.99, 45.44, { liberty_cap_score: 8, truffle_b_score: 7 }));
    // Time for a line that should not come.
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(screen.queryByText('Mushroom picking rules')).toBeNull();
  });
});

describe('every rule in every language', () => {
  const ids = Object.keys(RULES.regions);

  it('has a source unless there is nothing to cite', () => {
    const bare = Object.entries(RULES.regions)
      .filter(([, rule]) => !('source' in rule))
      .map(([id]) => id);
    for (const id of bare)
      expect(RULES.regions[id as keyof typeof RULES.regions].permit).toBe(
        'unknown'
      );
  });

  it.each(LANGUAGES.map(({ code }) => code))(
    'reads whole in %s',
    async language => {
      await i18n.changeLanguage(language);
      const ownWords = i18n.t('map:pickingRules.reserves');
      if (language !== 'en')
        expect(ownWords).not.toBe(
          i18n.t('map:pickingRules.reserves', { lng: 'en' })
        );
      for (const id of ids) {
        const { container, unmount } = render(
          <RegionRules
            rule={RULES.regions[id as keyof typeof RULES.regions] as never}
            checked={RULES.checked}
            truffles
          />
        );
        fireEvent.click(within(container).getByRole('button'));
        expect(container).toHaveTextContent(ownWords);
        // No key left as it is, no value missing.
        expect(container.textContent, id).not.toMatch(
          /pickingRules|list_of_species|\{\{|undefined|Invalid/
        );
        unmount();
      }
    },
    60_000
  );
});
