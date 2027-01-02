import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SpeciesSelector from '@/components/SpeciesSelector';

/**
 * The map's species trigger used to be two buttons: a photo tile for the
 * resolved case and a pill for the unresolved one. The pill was the branch
 * nobody could reach through the UI — the store boots to a species and never
 * clears it — so it shipped untested, with a `justify-between` and no `flex` to
 * justify against and a 32px box under the 44px floor. It was still reachable
 * through a stale persisted code, which is the one path that has to keep
 * working.
 *
 * These assertions pin the collapse: one trigger, both states, and a panel that
 * actually unmounts so its exit animation can run. Store and i18n are mocked
 * directly rather than wrapped in providers, following MobileNavbar.test.tsx.
 */

const { selectedSpecies, onMap, inSeason, select } = vi.hoisted(() => ({
  selectedSpecies: { current: 'mushroom' as string | null },
  onMap: { current: true },
  inSeason: { current: { species: [] as string[], few: false } },
  select: vi.fn(),
}));

vi.mock('@/store/mapStore', () => ({
  useMapStore: (pick = (state: object): unknown => state) =>
    pick({
      selectedSpecies: selectedSpecies.current,
      selectedSpeciesOnMap: onMap.current,
      forecastRegion: 'NE',
    }),
  inSeasonHere: () => inSeason.current,
}));
vi.mock('@/hooks/use-select-map-species', () => ({
  useSelectMapSpecies: () => select,
}));

vi.mock('react-i18next', () => ({
  useTranslation: (ns: string) => ({
    t: (key: string) =>
      ns === 'species' && key.endsWith('.name') ? 'Boletus' : key,
  }),
}));

vi.mock('@/components/SpeciesSelectorFullscreen', () => ({
  default: ({ isOpen }: { isOpen: boolean }) => (
    <div data-testid='panel'>{String(isOpen)}</div>
  ),
}));

beforeEach(() => {
  selectedSpecies.current = 'mushroom';
  onMap.current = true;
  inSeason.current = { species: [], few: false };
  select.mockClear();
});

describe('SpeciesSelector trigger', () => {
  // Panning no longer swaps the species, so a selection with nothing drawn in
  // view must still render as itself and say why the map is empty.
  it('keeps an undrawn selection and explains the empty map', () => {
    selectedSpecies.current = 'parasol';
    onMap.current = false;
    render(<SpeciesSelector />);

    expect(screen.getByRole('button')).toHaveAttribute(
      'aria-label',
      'species.select: Boletus'
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'species.notForecastHere'
    );
  });

  // The live region is always mounted (so it is announced when it fills) and
  // simply stays empty while the selection is drawn.
  it('keeps the status region empty while the selection is drawn', () => {
    render(<SpeciesSelector />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('renders exactly one trigger, and it clears the touch floor', () => {
    render(<SpeciesSelector />);
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(1);
    // h-11 is the floor; the tile is h-16. A class assertion rather than a
    // measurement, because jsdom has no layout.
    expect(buttons[0].className).toMatch(/\bh-16\b/);
  });

  it('names the action as well as the species, and only once', () => {
    render(<SpeciesSelector />);
    const btn = screen.getByRole('button');
    expect(btn).toHaveAttribute('aria-label', 'species.select: Boletus');
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    expect(btn).toHaveAttribute('aria-haspopup', 'dialog');
    // The thumbnail is decorative: the species name used to arrive a third
    // time through the img alt.
    expect(btn.querySelector('img')).toHaveAttribute('alt', '');
  });

  it('opens no heading level inside a map control', () => {
    render(<SpeciesSelector />);
    // `h1,h2,h3` take the display face from a global base rule, so the species
    // name was rendering in Space Grotesk at a Label size as well as landing in
    // the page outline with no section under it.
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('degrades to the select prompt when the persisted code no longer resolves', () => {
    selectedSpecies.current = 'a_species_that_was_removed';
    render(<SpeciesSelector />);
    const btn = screen.getByRole('button');
    expect(btn).toBeInTheDocument();
    expect(btn).toHaveTextContent('species.select');
    // No thumbnail and no binomial to invent for a species we cannot resolve.
    expect(btn.querySelector('img')).toBeNull();
    expect(btn).not.toHaveAttribute('aria-label');
  });

  it('mounts the panel only while open, so its exit can play', async () => {
    render(<SpeciesSelector />);
    expect(screen.queryByTestId('panel')).toBeNull();
    await userEvent.click(screen.getByRole('button'));
    expect(screen.getByTestId('panel')).toHaveTextContent('true');
    expect(screen.getByRole('button')).toHaveAttribute('aria-expanded', 'true');
  });

  it('shows nothing where a photo is loading, and the emoji only if it fails', () => {
    render(<SpeciesSelector />);
    const btn = screen.getByRole('button');
    expect(btn).not.toHaveTextContent('🍄');
    expect(btn.querySelector('.bg-secondary')).toBeNull();
    // getSpeciesImage only builds a URL and never returns null for a missing
    // file, so the fallback has to hang on the error.
    fireEvent.error(btn.querySelector('img')!);
    expect(btn.querySelector('img')).toBeNull();
    expect(btn).toHaveTextContent('🍄');
  });
});

describe('what is in season', () => {
  const row = () => screen.queryByRole('group', { name: 'groups.now' });
  const pressed = () =>
    within(row()!)
      .getAllByRole('button')
      .map(button => button.getAttribute('aria-pressed') === 'true');

  beforeEach(() => {
    selectedSpecies.current = 'in-season';
    inSeason.current = {
      species: ['oyster-mushroom', 'rose_hips'],
      few: false,
    };
  });

  it('opens as a view of its own, with its species as photos', async () => {
    render(<SpeciesSelector />);
    expect(
      screen.getByRole('button', { name: 'species.select: groups.now' })
    ).toHaveTextContent('Boletus, Boletus');
    expect(pressed()).toEqual([true, false, false]);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();

    await userEvent.click(within(row()!).getAllByRole('button')[2]);
    // A look at one of them is not what the map opens with next time.
    expect(select).toHaveBeenCalledWith('rose_hips', { remember: false });
  });

  it('keeps the photos, and the way back, while one of them is on the map', () => {
    selectedSpecies.current = 'rose_hips';
    render(<SpeciesSelector />);
    expect(pressed()).toEqual([false, false, true]);
  });

  it('leaves the map to any other species', () => {
    selectedSpecies.current = 'parasol';
    render(<SpeciesSelector />);
    expect(row()).toBeNull();
  });

  it('says so where little is out, instead of blaming the species', () => {
    inSeason.current = { species: ['parasol'], few: true };
    onMap.current = false;
    render(<SpeciesSelector />);
    expect(screen.getByRole('status')).toHaveTextContent(
      /^species\.littleInSeason$/
    );
  });
});
