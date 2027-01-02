import { expect, test } from '@playwright/test';

async function waitForServiceWorker(page: import('@playwright/test').Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) return;
    await new Promise<void>(resolve => {
      navigator.serviceWorker.addEventListener(
        'controllerchange',
        () => resolve(),
        { once: true }
      );
    });
  });
}

test('production app shell reloads and switches every map style offline', async ({
  page,
  context,
}) => {
  await page.goto('/map');
  await waitForServiceWorker(page);
  const dismissOnboarding = page.getByRole('button', {
    name: 'Start exploring',
  });
  if (await dismissOnboarding.isVisible()) await dismissOnboarding.click();
  await page.reload();
  await expect(page.locator('#app-splash')).toBeHidden();
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
  await context.grantPermissions(['geolocation'], {
    origin: 'http://127.0.0.1:4173',
  });
  await context.setGeolocation({ longitude: 10.68, latitude: 59.2 });

  await context.setOffline(true);
  await expect(page.getByText(/you're offline/i)).toBeVisible();

  // Each theme's name and description, as map.json words them.
  const themes = [
    'Dark Easy on the eyes at night.',
    'White Clean and minimal.',
    'Dark Matter Black, high-contrast map.',
    'Topographic Hiking map with trails.',
    'Light The classic bright map.',
  ];
  for (const theme of themes) {
    await page.getByRole('button', { name: 'Map theme' }).click();
    await page.getByRole('button', { name: theme, exact: true }).click();
    await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
  }

  await page.reload();
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Nearby Recipes' })
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Get My Location' })
  ).toBeVisible();
  await page.getByRole('button', { name: 'Get My Location' }).click();
  await expect(page.locator('.maplibregl-user-location-dot')).toBeVisible();

  await page.goto('/instructions');
  await expect(
    page.getByText('Using the map offline', { exact: true })
  ).toBeVisible();

  // Vite's development server cannot load route modules after DevTools is set
  // offline. The production service worker precaches the built route chunk, so
  // a direct offline navigation must still render the species database.
  await page.goto('/species');
  await expect(
    page.getByRole('heading', { name: 'Species Database' })
  ).toBeVisible();
  await expect(
    page.getByText('Golden Chanterelle', { exact: true }).first()
  ).toBeVisible();
});

// The phone bar links to /identify without the slash the server redirects to;
// the other is its address in German. One load a test: Playwright's offline
// does not outlast the service worker's first answer.
for (const [path, name] of [
  ['/identify', 'Identify a mushroom or plant by picture'],
  ['/de/pilze-bestimmen/', 'Pilz oder Pflanze per Foto bestimmen'],
]) {
  test(`photo ID opens offline at ${path}, still cross-origin isolated`, async ({
    page,
    context,
  }) => {
    await page.goto('/map');
    await waitForServiceWorker(page);
    await context.setOffline(true);

    // Never opened online.
    await page.goto(path);
    await expect(page.getByRole('heading', { name })).toBeVisible();
    expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  });
}

test('my spots can be saved and seen without a connection', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 46.2, longitude: 9, accuracy: 8 });
  await page.addInitScript(() =>
    localStorage.setItem('onboardingDismissed', 'true')
  );
  await page.goto('/spots');
  await waitForServiceWorker(page);
  await context.setOffline(true);
  await page.reload();

  await page.getByRole('button', { name: 'Save where I am' }).click();
  await page.getByLabel('Note').fill('Beech wood');
  await page
    .getByTestId('spot-gallery')
    .setInputFiles('e2e/fixtures/photo-with-position.jpg');
  await expect(
    page.getByRole('button', { name: 'Remove this photo' })
  ).toBeVisible();
  await page.getByRole('button', { name: 'Save spot' }).click();
  // The form closes once the spot and its photo are kept.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Enlarge image' })
  ).toBeVisible();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Note')).toHaveValue('Beech wood');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // Google Maps needs a connection.
  await expect(page.getByRole('link', { name: 'Navigate' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Show on map' }).click();
  await expect(page.locator('.my-spot-marker')).toBeVisible({
    timeout: 20_000,
  });
});
