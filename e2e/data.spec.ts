import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

test.describe('data reports', () => {
  test('region search param pre-selects the region', async ({ page }) => {
    await page.goto('/data?region=USE', { waitUntil: 'domcontentloaded' });

    const button = page.getByRole('button', { name: 'US East' });
    await expect(button).toHaveAttribute('aria-pressed', 'true');
  });

  test('with no region param, defaults to North Europe', async ({ page }) => {
    await page.goto('/data', { waitUntil: 'domcontentloaded' });

    const button = page.getByRole('button', { name: 'North Europe' });
    await expect(button).toHaveAttribute('aria-pressed', 'true');
  });

  test('a press on the map looks closer, and back', async ({ page }) => {
    await page.goto('/data', { waitUntil: 'domcontentloaded' });

    const area = page
      .getByRole('group', { name: 'Weather map: North Europe' })
      .getByRole('button', { name: /Scandinavia/ });
    await area.click();
    await expect(area).toHaveAttribute('aria-pressed', 'true');
    await page
      .getByRole('button', { name: 'Scandinavia: back to the whole region' })
      .click();
    await expect(area).toHaveAttribute('aria-pressed', 'false');
  });

  test('an older data file still gets the real outlines', async ({ page }) => {
    // Before 25 Dec 2026 the file's zones were ovals, and Central Europe was
    // in the North's file.
    await page.route('**/data/data_nerd.json', async route => {
      // From disk: fetching the 5 MB again now and then took ten seconds.
      const file = JSON.parse(
        readFileSync('public/data/data_nerd.json', 'utf8')
      );
      for (const region of Object.values<{
        zones_geo: unknown;
        data: { zone: string }[];
      }>(file.regions)) {
        region.zones_geo = { type: 'FeatureCollection', features: [] };
        region.data = region.data.filter(r => r.zone !== 'central_europe');
      }
      await route.fulfill({ json: file });
    });
    await page.goto('/data?region=SE');
    const map = page.getByRole('group', { name: /^Weather map/ });
    await expect(map.getByRole('button', { name: /^France/ })).toBeVisible();
    const missing = map.getByRole('button', { name: /^Central Europe/ });
    await missing.click();
    await expect(missing).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('No data for this area.')).toBeVisible();
  });

  test('the days can be stepped through with the keyboard', async ({
    page,
  }) => {
    await page.goto('/data', { waitUntil: 'domcontentloaded' });

    const strip = page.getByRole('slider', { name: 'Day shown' });
    await strip.press('Home');
    await expect(strip).toHaveAttribute('aria-valuenow', '0');
    await strip.press('ArrowRight');
    await expect(strip).toHaveAttribute('aria-valuenow', '1');
    await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  });

  test('the old address of the test leads to its page', async ({ page }) => {
    await page.goto('/data#scorecard', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveURL(/\/data\/forecast-test/);
    await expect(
      page.getByRole('heading', { level: 1, name: /times in 100/ })
    ).toBeVisible();
  });

  test('the test can be narrowed to one place', async ({ page }) => {
    await page.goto('/data/forecast-test');
    const picker = page.getByRole('combobox', { name: 'Place or mushroom' });
    await expect(picker).toHaveText('All finds');
    await picker.click();
    await page.getByRole('option', { name: 'Sweden' }).click();
    await expect(picker).toHaveText('Sweden');

    // Days have no result per country: back to all the finds, and Sweden
    // again on return.
    await page.getByRole('button', { name: 'When to go' }).click();
    await expect(picker).toHaveText('All finds');
    await page.getByRole('button', { name: 'Where to go' }).click();
    await expect(picker).toHaveText('Sweden');
  });

  test('a place in the list shows its dots on the same page', async ({
    page,
  }) => {
    await page.goto('/data/forecast-test');
    const row = page.getByRole('button', { name: /^Sweden/ });
    await row.click();
    await expect(page).toHaveURL(/\/data\/forecast-test$/);
    await expect(row).toHaveAttribute('aria-pressed', 'true');
    const picker = page.getByRole('combobox', { name: 'Place or mushroom' });
    await expect(picker).toHaveText('Sweden');
    await expect(picker).toBeInViewport();
  });

  test('a test that did not load says so', async ({ page }) => {
    await page.route('**/data/scorecard.json', route => route.abort());
    await page.goto('/data/forecast-test');
    await expect(page.getByText('The data could not be loaded.')).toBeVisible();
    await expect(
      page.getByRole('link', { name: /Season atlas/ }).last()
    ).toBeVisible();
  });

  test('a phone goes between the reports by a menu', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/data');
    await page.getByRole('button', { name: 'Data reports: Right now' }).click();
    await expect(page.getByRole('menuitemradio')).toHaveCount(5);
    await page.getByRole('menuitemradio', { name: 'Forecast test' }).click();
    await expect(page).toHaveURL(/\/data\/forecast-test$/);
    await expect(
      page.getByRole('button', { name: 'Data reports: Forecast test' })
    ).toBeVisible();
  });
});
