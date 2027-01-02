import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import '@/i18n';
import i18n from '@/i18n';
import SpotsPage from '@/pages/SpotsPage';
import type { SpotForecast } from '@/lib/spot-scores';
import { reset, saveSpot } from '@/lib/spots';
import { useMapStore } from '@/store/mapStore';

const forecasts = vi.hoisted(() => ({ current: new Map() }));
vi.mock('@/hooks/use-spot-scores', () => ({
  useSpotScores: () => forecasts.current,
}));
// An iPhone hands the file to its share sheet.
vi.mock('@/lib/platform', async original => ({
  ...(await original<typeof import('@/lib/platform')>()),
  isAppleMobileDevice: () => true,
}));
vi.mock('@/components/SEO', () => ({ default: () => null }));
vi.mock('@/lib/relief', () => ({ drawRelief: async () => false }));
// No WebGL here: the map only says which spots it was given.
vi.mock('@/components/SpotsMap', () => ({
  default: ({ spots }: { spots: { id: string }[] }) => (
    <div data-testid='spots-map'>{spots.length}</div>
  ),
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a href='#'>{children}</a>,
  useNavigate: () => vi.fn(),
}));

const curves = vi.hoisted(() => ({ current: {} }));
vi.mock('@/lib/season-atlas-files', async original => ({
  ...(await original<typeof import('@/lib/season-atlas-files')>()),
  fetchAtlasCurves: async () => curves.current,
}));
const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SpotsPage />
    </QueryClientProvider>
  );

const spot = (species: { id?: string; name?: string } | null, lat = 46.2) =>
  saveSpot({ lat, lon: 9, species, found: '2026-10-03', note: '' });
const forecast = (today: number, last: number): SpotForecast => ({
  region: 'se',
  scores: { mushroom: today },
  lastDay: { mushroom: last },
});
const card = (name: string) =>
  screen.getByRole('heading', { name }).closest('li')!;

beforeEach(async () => {
  localStorage.clear();
  reset();
  forecasts.current = new Map();
  curves.current = {};
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T12:00:00') });
  await i18n.changeLanguage('en');
});
afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'canShare');
  Reflect.deleteProperty(navigator, 'share');
});

describe('the My spots page', () => {
  it('shows a photograph until there is a spot for the map', async () => {
    const { container } = renderPage();
    expect(container.querySelector('header img')).toBeInTheDocument();
    expect(screen.queryByTestId('spots-map')).toBeNull();
    expect(screen.getByText(/Save the place where you are/)).toBeVisible();
  });

  it('says how a spot stands today and on the last day', async () => {
    const { id } = await spot({ id: 'mushroom' });
    forecasts.current = new Map([[id, forecast(7.2, 4.1)]]);
    renderPage();
    expect(await screen.findByTestId('spots-map')).toHaveTextContent('1');
    const plate = card('Porcini');
    expect(plate).toHaveTextContent('Good conditions · 7.2');
    expect(plate).toHaveTextContent(/5 Tue.*4\.1/);
    expect(plate).not.toHaveTextContent('Back in');
  });

  it('shows the season alone once nothing scores', async () => {
    const { id } = await spot({ id: 'mushroom' });
    forecasts.current = new Map([[id, forecast(0.4, 0)]]);
    renderPage();
    expect(card('Porcini')).toHaveTextContent('JFMAMJJASOND');
    expect(card('Porcini')).not.toHaveTextContent('conditions');
  });

  it('gives the season found around the spot, wherever the visitor is', async () => {
    const found = {
      records: 2139,
      curve: [0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0, 0],
    };
    curves.current = {
      'australia-and-new-zealand': { saffron_milk_cap: found },
    };
    useMapStore.setState({ forecastRegion: 'NE' });
    await spot({ id: 'saffron_milk_cap' }, -37.5);
    await saveSpot({
      lat: -37.5,
      lon: 145,
      species: { id: 'morel' },
      found: '2026-10-03',
      note: '',
    });
    await saveSpot({
      lat: -37.5,
      lon: 145,
      species: { id: 'saffron_milk_cap' },
      found: '2026-10-03',
      note: '',
    });
    renderPage();
    // At 9 degrees east there is no map: the south's autumn, by the calendar.
    const caps = () =>
      screen
        .getAllByRole('heading', { name: 'Saffron Milk Cap' })
        .map(heading => heading.closest('li')!.textContent);
    await vi.waitFor(() =>
      expect(caps().some(text => text!.includes('Apr–Jul'))).toBe(true)
    );
    expect(caps().some(text => text!.includes('Mar–May'))).toBe(true);
    expect(card('Morel')).toHaveTextContent('Sep–Nov');
  });

  it('shows a spot on the map without following the visitor', async () => {
    await spot({ id: 'mushroom' });
    useMapStore.setState({ userLocation: [12.5, 41.9] });
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Show on map' }));
    expect(useMapStore.getState()).toMatchObject({
      center: [9, 46.2],
      showUserLocation: false,
    });
  });

  it('says how the file fared', async () => {
    const share = vi.fn<(data: ShareData) => Promise<void>>();
    Object.assign(navigator, { canShare: () => true, share });
    await saveSpot({
      lat: 46.2,
      lon: 9,
      species: null,
      found: '2026-10-03',
      note: '',
      photo: 'lost', // not in the browser's storage
    });
    renderPage();
    const status = screen.getByRole('status');
    const press = () =>
      userEvent.click(screen.getByRole('button', { name: 'Save to a file' }));
    const fails = (name: string) =>
      share.mockRejectedValueOnce(new DOMException('', name));

    fails('DataError');
    await press();
    expect(status).toHaveTextContent('The file could not be saved.');
    fails('NotAllowedError');
    await press();
    expect(status).toHaveTextContent('The file is ready.');
    share.mockResolvedValueOnce();
    await press();
    expect(status).toHaveTextContent('1 photo could not be read');
    // The second tap shares the file that was ready.
    const [, second, third] = share.mock.calls.map(([data]) => data.files?.[0]);
    expect(third).toBe(second);

    await userEvent.click(screen.getByRole('checkbox'));
    fails('AbortError');
    await press();
    expect(status).toBeEmptyDOMElement();
  });

  it('asks for a species only where none was given', async () => {
    await spot(null);
    await spot({ name: 'Orange thing' });
    renderPage();
    const add = { name: 'Add a species' };
    expect(
      within(card('Species not known yet')).getByRole('button', add)
    ).toBeVisible();
    expect(within(card('Orange thing')).queryByRole('button', add)).toBeNull();
  });
});
