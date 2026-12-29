import { test, expect } from '@playwright/test';

// Each species in the list is a link to its page.
const cards = (page: import('@playwright/test').Page) =>
  page.locator('main a[href^="/species/"]');

test.describe('species page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/species');
    // Wait for the page to be fully rendered before each test
    await expect(
      page.getByRole('heading', { name: /species database/i })
    ).toBeVisible();
  });

  test('shows the species list', async ({ page }) => {
    await expect(
      page.getByRole('heading', { name: /species database/i })
    ).toBeVisible();
    await expect(cards(page).first()).toBeVisible();
    expect(await cards(page).count()).toBeGreaterThan(5);
  });

  test('filters results by search query', async ({ page }) => {
    const input = page.getByPlaceholder(/search/i);
    await input.fill('chanterelle');

    // Only chanterelles are left, and they are there.
    await expect(
      cards(page).filter({ hasNotText: /chanterelle/i })
    ).toHaveCount(0);
    await expect(cards(page).first()).toBeVisible();

    // Clearing the search restores the full list
    await input.clear();
    await expect(cards(page).nth(5)).toBeVisible();
  });

  test('filters results by category', async ({ page }) => {
    const nettle = page.locator('main a[href="/species/nettle/"]');
    await expect(nettle).toBeVisible();

    const mushrooms = page.getByRole('button', { name: 'Mushrooms' });
    await mushrooms.click();

    await expect(mushrooms).toHaveAttribute('aria-pressed', 'true');
    await expect(nettle).toHaveCount(0);
    await expect(cards(page).first()).toBeVisible();
  });

  test('shows a no-results message for an unknown query', async ({ page }) => {
    const input = page.getByPlaceholder(/search/i);
    await input.fill('xyznotaspecies');
    await expect(page.getByText(/no species found/i)).toBeVisible();
  });

  test('search query from URL parameter pre-fills the input', async ({
    page,
  }) => {
    await page.goto('/species?q=nettle', { waitUntil: 'domcontentloaded' });
    const input = page.getByPlaceholder(/search/i);
    await expect(input).toHaveValue('nettle');
  });
});
