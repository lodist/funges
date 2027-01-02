import { test, expect } from '@playwright/test';

// Sidebar links rendered via Radix Slot+TanStack Link — target by href directly
const sidebarLink = (page: import('@playwright/test').Page, href: string) =>
  page.locator(`[data-slot="sidebar"] a[href="${href}"]`);

// A plain click waits for the loading screen to go; a forced one lands on it.
const clickSidebarLink = async (
  page: import('@playwright/test').Page,
  href: string
) => sidebarLink(page, href).click();

test.describe('app navigation', () => {
  test('loads the home page and shows the app name', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/Funges/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });

  test('sidebar is visible on desktop', async ({ page }) => {
    // The home page has none: it leads to Terra and Huerta, which do.
    await page.goto('/species');
    await expect(page.locator('[data-slot="sidebar"]')).toBeVisible();
    // The wordmark is an image inside the home link; its accessible name is
    // the only "Funges" text on the page.
    await expect(page.getByRole('link', { name: 'Funges' })).toBeVisible();
  });

  test('navigates to the Species page', async ({ page }) => {
    await page.goto('/instructions');
    await clickSidebarLink(page, '/species');
    await expect(page).toHaveURL(/\/species/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });

  test('navigates to the Recipes page', async ({ page }) => {
    await page.goto('/species');
    await clickSidebarLink(page, '/recipes');
    await expect(page).toHaveURL(/\/recipes/);
  });

  test('navigates to the Worth Foraging Now page', async ({ page }) => {
    await page.goto('/species');
    await clickSidebarLink(page, '/worth-foraging-now');
    await expect(page).toHaveURL(/\/worth-foraging-now/);
    await expect(
      page.getByRole('heading', { name: /worth foraging now/i })
    ).toBeVisible();
  });

  test('navigates directly to a page via URL', async ({ page }) => {
    await page.goto('/species');
    await expect(page).toHaveURL(/\/species/);

    await page.goto('/recipes');
    await expect(page).toHaveURL(/\/recipes/);

    await page.goto('/worth-foraging-now');
    await expect(page).toHaveURL(/\/worth-foraging-now/);
  });

  test('the map keeps its address in another language', async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem('onboardingDismissed', 'true')
    );
    await page.goto('/de/pilzkarte/');
    // The species joins the address; the page stays the German one.
    await expect(page).toHaveURL(/\/de\/pilzkarte\?species=/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(page.locator('.maplibregl-canvas')).toBeVisible();

    await page.goto('/de/landkarte/');
    await expect(page.locator('.maplibregl-canvas')).toHaveCount(0);
  });
});
