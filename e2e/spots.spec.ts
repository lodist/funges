import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

/** Open the map; its first picture hides the loader. */
async function openMap(page: Page) {
  await page.goto('/map?species=mushroom', { waitUntil: 'commit' });
  await expect(page.locator('canvas.maplibregl-canvas')).toBeVisible({
    timeout: 45_000,
  });
  await expect(page.locator('img[src*="loading_squirrel"]')).toHaveCount(0, {
    timeout: 45_000,
  });
}

/** The middle of the map, free of controls. */
async function mapMiddle(page: Page) {
  const box = await page.locator('canvas.maplibregl-canvas').boundingBox();
  if (!box) throw new Error('No map');
  return {
    x: Math.round(box.x + box.width / 2),
    y: Math.round(box.y + box.height / 2),
  };
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('onboardingDismissed', 'true');
    localStorage.setItem('mapCenter', '[9,46.2]');
    localStorage.setItem('mapZoom', '9');
  });
});

test('a place marked on the map is still there after a reload', async ({
  page,
}) => {
  test.slow(); // three maps to load
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await openMap(page);
  const { x, y } = await mapMiddle(page);
  await page.mouse.click(x, y, { button: 'right' });

  // The species list takes the form's place, and its title.
  const form = page.getByRole('dialog');
  await form.getByRole('button', { name: /Add a species/ }).click();
  await form.getByRole('textbox', { name: /own name/ }).fill('edulis');
  await form.getByRole('button', { name: /Boletus edulis/ }).click();
  await form.getByLabel('Note').fill('Beech wood');
  await form.getByRole('button', { name: 'Save spot' }).click();
  await expect(form).toHaveCount(0);

  const pin = page.getByRole('button', { name: /^Porcini, / });
  await expect(pin).toBeVisible();
  // A theme change builds a new map.
  await page.getByRole('button', { name: 'Map theme' }).click();
  await page.locator('[data-slot="map-theme-item"]').nth(1).click();
  await expect(pin).toBeVisible({ timeout: 45_000 });

  await openMap(page);
  await expect(pin).toHaveCount(1);
  await pin.click();
  const opened = page.getByRole('dialog', { name: 'Porcini' });
  await expect(opened).toBeVisible();
  // The area under the pin stays closed.
  await expect(page.getByRole('dialog')).toHaveCount(1);
  // The note shows in the form only.
  await expect(opened).not.toContainText('Beech wood');
  await opened.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Note')).toHaveValue('Beech wood');
  expect(errors).toEqual([]);
});

/** Two spots close together, `apart` degrees from north to south. */
const keepTwoSpots = (page: Page, apart: number) =>
  page.addInitScript(apart => {
    const spot = { lon: 9, note: '', found: '2026-10-03', updated: 1 };
    localStorage.setItem(
      'my-spots',
      JSON.stringify([
        { ...spot, id: 'a', lat: 46.2, species: { name: 'North' } },
        { ...spot, id: 'b', lat: 46.2 - apart, species: { name: 'South' } },
      ])
    );
  }, apart);

test('hidden pins stay hidden until they are asked for', async ({ page }) => {
  test.slow(); // three maps to load
  await keepTwoSpots(page, 0.02);
  await openMap(page);
  const pins = page.locator('.my-spot-marker');
  await expect(pins).toHaveCount(2);
  const menu = page.getByRole('button', { name: 'My spots', exact: true });
  await menu.click();
  await page.getByRole('menuitem', { name: 'Hide my spots' }).click();
  await expect(pins).toHaveCount(0);

  await openMap(page);
  await menu.click();
  await expect(
    page.getByRole('menuitem', { name: 'Show my spots' })
  ).toBeVisible();
  await expect(pins).toHaveCount(0);
  // Showing them leaves the menu open, for the kinds.
  await page.getByRole('menuitem', { name: 'Show my spots' }).click();
  await expect(pins).toHaveCount(2);
  await expect(
    page.getByRole('menuitemcheckbox', { name: 'Flowers' })
  ).toBeVisible();
  await page.getByRole('menuitem', { name: 'Hide my spots' }).click();
  await expect(pins).toHaveCount(0);
  await expect(page.getByRole('menu')).toHaveCount(0); // it fades out first
  await menu.click();
  await page.getByRole('menuitem', { name: 'My spots', exact: true }).click();
  await page.getByRole('button', { name: 'Show on map' }).first().click();
  await expect(pins).toHaveCount(2, { timeout: 45_000 });
});

test('a spot shown on the map stays there after Locate me', async ({
  page,
  context,
}) => {
  test.slow(); // two maps to load
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 41.9, longitude: 12.5 }); // Rome
  await keepTwoSpots(page, 0.02);
  await openMap(page);
  const at = () => page.evaluate(() => localStorage.getItem('mapCenter'));
  await page.getByRole('button', { name: 'Get My Location' }).click();
  await expect.poll(at, { timeout: 15_000 }).toMatch(/^\[12\.[45]/);

  await page.getByRole('button', { name: 'My spots', exact: true }).click();
  await page.getByRole('menuitem', { name: 'My spots', exact: true }).click();
  await page.getByRole('button', { name: 'Show on map' }).first().click();
  const pin = page.locator('.my-spot-marker').first();
  await expect(pin).toBeInViewport({ timeout: 45_000 });
  await page.waitForTimeout(3000); // the flight to Rome would have begun
  expect(await at()).toMatch(/^\[(9|8\.99)/);
  await expect(pin).toBeInViewport();
});

test('the menu picks which kinds of spots show', async ({ page }) => {
  await keepTwoSpots(page, 0.02); // both with a name of their own
  await openMap(page);
  const pins = page.locator('.my-spot-marker');
  await expect(pins).toHaveCount(2);
  await page.getByRole('button', { name: 'My spots', exact: true }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Mushrooms' }).click();
  await expect(pins).toHaveCount(2);
  const unknown = page.getByRole('menuitemcheckbox', { name: 'Unclassified' });
  await unknown.click();
  await expect(pins).toHaveCount(0);
  await unknown.click();
  await expect(pins).toHaveCount(2);
});

test.describe('with a finger', () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test('of two close pins, the one touched opens', async ({ page }) => {
    await keepTwoSpots(page, 0.015); // about 16 pixels at zoom 9
    await openMap(page);
    for (const name of ['North', 'South']) {
      const box = await page
        .getByRole('button', { name: new RegExp(`^${name}, `) })
        .boundingBox();
      if (!box) throw new Error('No pin');
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await expect(page.getByRole('dialog', { name })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
  });

  test('a long press opens the form, a pan does not', async ({ page }) => {
    await openMap(page);
    const { x, y } = await mapMiddle(page);
    const cdp = await page.context().newCDPSession(page);
    const touch = (
      type: 'touchStart' | 'touchMove' | 'touchEnd',
      points: { x: number; y: number }[]
    ) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    const form = page.getByRole('dialog', { name: 'Save a spot' });

    await touch('touchStart', [{ x, y }]);
    await touch('touchMove', [{ x: x + 40, y }]);
    await page.waitForTimeout(800);
    await touch('touchEnd', []);
    await expect(form).toHaveCount(0);

    await touch('touchStart', [{ x, y }]);
    await expect(form).toBeVisible();
    await touch('touchEnd', []);
    await page.waitForTimeout(300);
    await expect(page.getByRole('dialog')).toHaveCount(1);
  });
});

test('on the page, a photo on the map leads to its card', async ({ page }) => {
  await keepTwoSpots(page, 0.02);
  await page.goto('/spots');
  // Too close to tell apart from afar; the page's map starts close enough.
  const south = page.getByRole('button', { name: /^South, / });
  await expect(south).toBeVisible({ timeout: 45_000 });
  const card = page.getByRole('listitem').filter({ hasText: 'South' });
  await card.hover();
  await south.click();
  await expect(card).toBeFocused();
  await expect(card).toBeInViewport();
});

test('the list saves to a file and loads from it', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 46.2, longitude: 9, accuracy: 8 });
  await page.goto('/spots');
  await page.getByRole('button', { name: 'Save where I am' }).click();
  const form = page.getByRole('dialog');
  await expect(form.getByText('46.20000, 9.00000')).toBeVisible();
  await form.getByRole('button', { name: /Add a species/ }).click();
  await form.getByRole('textbox', { name: /own name/ }).fill('Orange thing');
  await page.keyboard.press('Enter');
  await form.getByRole('button', { name: 'Save spot' }).click();
  const found = page.getByText('Orange thing');
  await expect(found).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save to a file' }).click();
  const path = await (await download).path();
  expect(await readFile(path, 'utf8')).toContain('Orange thing');

  await page.getByRole('button', { name: 'Edit' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit spot' });
  await edit.getByRole('button', { name: 'Delete spot' }).click();
  await edit.getByRole('button', { name: 'Delete spot' }).click();
  await expect(found).toHaveCount(0);

  await page.getByLabel('Load from a file').setInputFiles(path);
  await expect(page.getByText('1 spot loaded.')).toBeVisible();
  await expect(found).toBeVisible();
});

test('a photo stays with its spot, without the position in it', async ({
  page,
}) => {
  /** What the browser has kept, as the browser sees it. */
  const stored = () =>
    page.evaluate(
      () =>
        new Promise<{ text: string; width: number; height: number }[]>(
          (resolve, reject) => {
            const request = indexedDB.open('funges-spots');
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
              const db = request.result;
              const all = db.transaction('photos').objectStore('photos');
              const photos = all.getAll();
              photos.onsuccess = () => {
                db.close();
                resolve(
                  Promise.all(
                    photos.result.map(async ({ bytes, type }) => {
                      const image = await createImageBitmap(
                        new Blob([bytes], { type })
                      );
                      return {
                        text: new TextDecoder('latin1').decode(bytes),
                        width: image.width,
                        height: image.height,
                      };
                    })
                  )
                );
              };
            };
          }
        )
    );
  const original = await readFile('e2e/fixtures/photo-with-position.jpg');
  expect(original.toString('latin1')).toContain('SecretCam');

  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation({ latitude: 46.2, longitude: 9 });
  await page.goto('/spots');
  await page.getByRole('button', { name: 'Save where I am' }).click();
  await page
    .getByTestId('spot-gallery')
    .setInputFiles('e2e/fixtures/photo-with-position.jpg');
  await expect(
    page.getByRole('button', { name: 'Remove this photo' })
  ).toBeVisible();
  await page.getByRole('button', { name: 'Save spot' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const [photo] = await stored();
  // Taken on its side (120 x 80, turned by its EXIF): kept upright.
  expect(photo).toMatchObject({ width: 80, height: 120 });
  expect(photo.text).not.toContain('Exif');
  expect(photo.text).not.toContain('SecretCam');

  await page.reload();
  const thumbnail = page.getByRole('button', { name: 'Enlarge' });
  await expect(thumbnail).toBeVisible();

  const save = async () => {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save to a file' }).click();
    return (await download).path();
  };
  const full = await save();
  await page.getByRole('checkbox').click();
  const light = await save();
  expect(await readFile(full, 'utf8')).toContain('data:image/jpeg;base64,');
  expect(await readFile(light, 'utf8')).not.toContain('base64');

  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Delete spot' }).click();
  await page.getByRole('button', { name: 'Delete spot' }).click();
  await expect(thumbnail).toHaveCount(0);
  await expect.poll(async () => (await stored()).length).toBe(0);

  await page.getByLabel('Load from a file').setInputFiles(full);
  await expect(thumbnail).toBeVisible();
  expect(await stored()).toHaveLength(1);
});
