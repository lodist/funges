import { expect, test, type Page } from '@playwright/test';

const lists = {
  updated_at: '2027-01-02T00:00:00Z',
  regions: {
    SE: { species: ['oyster-mushroom', 'rose_hips'] },
    USW: { species: ['matsutake'], few: true },
  },
};

async function openMap(page: Page, path = '/map') {
  await page.goto(path, { waitUntil: 'commit' });
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible({
    timeout: 45_000,
  });
  await expect(page.locator('img[src*="loading_squirrel"]')).toHaveCount(0, {
    timeout: 45_000,
  });
}

const tile = (page: Page) =>
  page.getByRole('button', { name: /^Select Species/ });
const photos = (page: Page) =>
  page.getByRole('group', { name: 'In season now' });

test.beforeEach(async ({ page }) => {
  await page.route('**/data/in_season.json', route =>
    route.fulfill({ json: lists })
  );
  await page.addInitScript(() => {
    localStorage.setItem('onboardingDismissed', 'true');
    localStorage.setItem('mapZoom', '6');
    if (!localStorage.getItem('mapCenter'))
      localStorage.setItem('mapCenter', '[11.5,43.5]');
  });
});

test('the map opens on what is in season, and one of them is a tap away', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openMap(page);
  await expect(page).toHaveURL(/species=in-season/);
  await expect(tile(page)).toContainText('Oyster Mushroom, Rose Hips');

  const all = photos(page).getByRole('button', { name: 'In season now' });
  const roseHips = photos(page).getByRole('button', { name: 'Rose Hips' });
  await roseHips.click();
  await expect(page).toHaveURL(/species=rose_hips/);
  await expect(roseHips).toHaveAttribute('aria-pressed', 'true');

  await all.click();
  await expect(page).toHaveURL(/species=in-season/);
  await expect(all).toHaveAttribute('aria-pressed', 'true');

  // A habitat is one species': the switch leads to the first on the list.
  await page.getByRole('button', { name: 'Habitat', exact: true }).click();
  await expect(page).toHaveURL(/species=oyster-mushroom/);
});

test('a look at one species is not what the map opens with next time', async ({
  page,
}) => {
  await openMap(page);
  await photos(page).getByRole('button', { name: 'Rose Hips' }).click();
  await openMap(page);
  await expect(page).toHaveURL(/species=in-season/);
});

test('a species chosen before is kept, and the list leads back', async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('selectedSpecies'))
      localStorage.setItem('selectedSpecies', 'mushroom');
  });
  await openMap(page);
  await expect(page).toHaveURL(/species=mushroom/);
  await expect(photos(page)).toHaveCount(0);

  await tile(page).click();
  await page.getByRole('button', { name: /^In season now/ }).click();
  await expect(photos(page)).toBeVisible();
  await openMap(page);
  await expect(page).toHaveURL(/species=in-season/);
});

test('where little is out, the map says so', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('mapCenter', '[-120,44]')
  );
  await openMap(page);
  await expect(
    page.getByText('Not much is out around here right now.')
  ).toBeVisible();
});
