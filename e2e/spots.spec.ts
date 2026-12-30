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
  await expect(page.getByRole('dialog', { name: 'Porcini' })).toContainText(
    'Beech wood'
  );
  // The area under the pin stays closed.
  await expect(page.getByRole('dialog')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test.describe('with a finger', () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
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
