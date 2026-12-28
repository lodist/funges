import { expect, test } from '@playwright/test';

// A theme change builds a new map. Going between light and dark also changes the
// habitat tiles, which must wait for that map's style or the page crashes.
test('the habitat view survives a change to the dark theme', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/habitat/v*/**/*.pmtiles', route => route.abort());
  await page.addInitScript(() => {
    localStorage.setItem('onboardingDismissed', 'true');
    localStorage.setItem('mapView', 'habitat');
    localStorage.setItem('mapStyleIndex', '0');
    localStorage.setItem('mapCenter', '[9,47]');
    localStorage.setItem('mapZoom', '4');
  });
  // The loader shows until a map is in: only a loaded map can hit the crash.
  const loader = page.locator('img[src*="loading_squirrel"]');
  const mapLoads = async () => {
    await expect(loader).toBeVisible({ timeout: 45_000 });
    await expect(loader).toHaveCount(0, { timeout: 45_000 });
  };
  // Not waiting for the page to finish loading: by then the loader can be gone.
  await page.goto('/map?species=mushroom', { waitUntil: 'commit' });
  await mapLoads();

  const habitat = page.getByRole('button', { name: 'Habitat', exact: true });
  await expect(habitat).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Map theme' }).click();
  await page.locator('[data-slot="map-theme-item"]').nth(1).click();
  await mapLoads();

  await expect(habitat).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});
