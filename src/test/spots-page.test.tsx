import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import '@/i18n';
import i18n from '@/i18n';
import SpotsPage from '@/pages/SpotsPage';
import type { SpotForecast } from '@/lib/spot-scores';
import { reset, saveSpot } from '@/lib/spots';

const forecasts = vi.hoisted(() => ({ current: new Map() }));
vi.mock('@/hooks/use-spot-scores', () => ({
  useSpotScores: () => forecasts.current,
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
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T12:00:00') });
  await i18n.changeLanguage('en');
});
afterEach(() => vi.useRealTimers());

describe('the My spots page', () => {
  it('shows a photograph until there is a spot for the map', async () => {
    const { container } = render(<SpotsPage />);
    expect(container.querySelector('header img')).toBeInTheDocument();
    expect(screen.queryByTestId('spots-map')).toBeNull();
    expect(screen.getByText(/Save the place where you are/)).toBeVisible();
  });

  it('says how a spot stands today and on the last day', async () => {
    const { id } = await spot({ id: 'mushroom' });
    forecasts.current = new Map([[id, forecast(7.2, 4.1)]]);
    render(<SpotsPage />);
    expect(await screen.findByTestId('spots-map')).toHaveTextContent('1');
    const plate = card('Porcini');
    expect(plate).toHaveTextContent('Good conditions · 7.2');
    expect(plate).toHaveTextContent(/5 Tue.*4\.1/);
    expect(plate).not.toHaveTextContent('Back in');
  });

  it('says when the season comes back once nothing scores', async () => {
    const { id } = await spot({ id: 'mushroom' });
    forecasts.current = new Map([[id, forecast(0.4, 0)]]);
    render(<SpotsPage />);
    expect(card('Porcini')).toHaveTextContent(/Back in [A-Z][a-z]+/);
    expect(card('Porcini')).not.toHaveTextContent('conditions');
  });

  it('asks for a species only where none was given', async () => {
    await spot(null);
    await spot({ name: 'Orange thing' });
    render(<SpotsPage />);
    const add = { name: 'Add a species' };
    expect(
      within(card('Species not known yet')).getByRole('button', add)
    ).toBeVisible();
    expect(within(card('Orange thing')).queryByRole('button', add)).toBeNull();
  });
});
