import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The Worker's address, read as the session module loads (huerta-api.test.ts).
vi.hoisted(() => vi.stubEnv('VITE_HUERTA_API', 'https://w.test'));

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import '@/i18n';
import { reset } from '@/lib/gardens';
import { CROPS } from '@/lib/huerta';
import { setSession } from '@/lib/huerta-session';
import CropPage from '@/pages/CropPage';

const ids = CROPS.map(crop => crop.id);
const ADVICE = {
  day: '9999-01-01',
  crops: ids,
  place: {
    name: 'Munich',
    frost: '',
    soil: 9,
    nights: 4,
    rain: 4,
    water: 10,
    statuses: ids.map(id => (id === 'carrot' ? 'n' : 's')).join(''),
  },
};
const YEAR = {
  crops: ids,
  hardy: ids.map(() => -9),
  place: {
    name: 'Munich',
    months: '00e0f0'.repeat(ids.length),
    temps: Array(12).fill(10),
    soil: [5.1, 20, 40],
    climate: [306, 116, 329, 88, 155, 265, 177, 246, -8],
  },
};
const NEEDS = {
  carrot: { frost: 'hardy', soil: [4, 24], night: null, days: 70 },
};

const calls = vi.fn(async (url: string) => {
  if (url.includes('/v1/advice')) return Response.json(ADVICE);
  if (url.includes('/v1/year')) return Response.json(YEAR);
  if (url.includes('/v1/crops')) return Response.json(NEEDS);
  return new Response(null, { status: 404 });
});

function openCarrot() {
  window.history.replaceState(null, '', '/huerta/crops/carrot/');
  const router = createRouter({
    routeTree: createRootRoute({ component: CropPage }),
    history: createMemoryHistory({
      initialEntries: ['/huerta/crops/carrot/'],
    }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}

const garden = (place: object | null) => {
  localStorage.setItem(
    'huerta-gardens',
    JSON.stringify([
      {
        id: 'g1',
        name: '',
        place,
        updated: 1,
        plan: {
          garden: { width: 4, length: 6, shape: 'rect' },
          sections: [],
        },
      },
    ])
  );
  setSession({ token: 't', email: 'someone@example.test' });
  reset();
};

describe("a crop's page", () => {
  beforeEach(() => {
    localStorage.clear();
    calls.mockClear();
    vi.stubGlobal('fetch', calls);
  });
  afterEach(() => {
    setSession(null);
    reset();
    vi.unstubAllGlobals();
  });

  it('tells a gardener about their own garden', async () => {
    garden({ lat: 48.12, lon: 11.62 });
    openCarrot();
    expect(await screen.findByText('Sow now')).toBeVisible();
    expect(screen.getByText('This week around Munich')).toBeVisible();
    expect(
      await screen.findByText('Soil 9 °C. It goes in between 4 and 24 °C.')
    ).toBeVisible();
    expect(
      await screen.findByRole('heading', { name: 'Its year around Munich' })
    ).toBeVisible();
    // The frost it takes at this place, and the soil the map has for it.
    expect(screen.getByText(/It takes frost down to about/)).toBeVisible();
    expect(screen.getByText(/Best at pH 5.5 to 7. Your soil/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'View on map' })).toBeVisible();
    // The way back is the crop list, not Huerta's front page.
    expect(screen.getByRole('link', { name: 'Crops' })).toHaveAttribute(
      'href',
      '/huerta/crops'
    );
    // The first page of the file also loads the app's code.
  }, 15_000);

  it('asks nothing about a place for a visitor', async () => {
    openCarrot();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Carrot' })
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Huerta' })).toHaveAttribute(
      'href',
      '/huerta'
    );
    expect(screen.queryByText(/This week around/)).toBeNull();
    expect(
      screen.getByRole('link', { name: /Sign in to plan your garden/ })
    ).toBeVisible();
    expect(calls).not.toHaveBeenCalled();
  });

  it('reads like the public page when the garden has no place, or the Worker is out of reach', async () => {
    garden(null);
    openCarrot();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Carrot' })
    ).toBeVisible();
    expect(calls).not.toHaveBeenCalled();
    document.body.innerHTML = '';

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('offline')))
    );
    garden({ lat: 48.12, lon: 11.62 });
    openCarrot();
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(
      screen.getByRole('heading', { level: 1, name: 'Carrot' })
    ).toBeVisible();
    expect(screen.queryByText(/This week around/)).toBeNull();
  });
});
