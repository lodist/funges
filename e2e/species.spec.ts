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

  // The plate opens a page, and the way back leads to where the reader was.
  for (const way of ['Back', 'the link above the page']) {
    test(`${way} returns to the same plate and filters`, async ({ page }) => {
      const mushrooms = page.getByRole('button', { name: 'Mushrooms' });
      const input = page.getByPlaceholder(/search/i);
      await mushrooms.click();
      await input.fill('e');
      const plate = cards(page).last();
      const href = (await plate.getAttribute('href'))!;
      await plate.scrollIntoViewIfNeeded();
      const before = (await plate.boundingBox())!.y;

      await plate.click();
      const title = page.locator('article h1');
      await expect(title).toBeInViewport();
      await expect(page).toHaveURL(new RegExp(`${href}$`));
      await expect(page.getByRole('dialog')).toHaveCount(0);

      if (way === 'Back') await page.goBack();
      else {
        // On through another page first.
        const name = await title.textContent();
        await page.locator('a[rel="next"]').click();
        await expect(title).not.toHaveText(name!);
        await page.locator('main main a').first().click();
      }
      await expect(input).toHaveValue('e');
      await expect(mushrooms).toHaveAttribute('aria-pressed', 'true');
      await expect(plate).toHaveAttribute('href', href);
      await expect
        .poll(async () => Math.abs((await plate.boundingBox())!.y - before))
        .toBeLessThan(3);
    });
  }

  test('from the menu the list starts afresh', async ({ page }) => {
    const input = page.getByPlaceholder(/search/i);
    await input.fill('nettle');
    await cards(page).first().click();
    await expect(page.locator('article h1')).toBeVisible();
    await page.goto('/map');
    await page.goto('/species');
    await expect(input).toHaveValue('');
  });
});

// The lists once said "Mar–May" from one word in the catalog, beside a countdown
// measured from real finds.
test.describe('one season per species', () => {
  for (const { where, center, months, place } of [
    {
      where: 'in Australia',
      center: '[145,-37.5]',
      months: 'Apr–Jul',
      place: 'Australia and New Zealand',
    },
    {
      where: 'in Europe',
      center: '[9,46.2]',
      months: 'Aug–Nov',
      place: 'Europe',
    },
  ]) {
    test(`the plate and the page say the same ${where}`, async ({ page }) => {
      await page.addInitScript(at => {
        localStorage.setItem('onboardingDismissed', 'true');
        localStorage.setItem('mapCenter', at);
      }, center);
      // Without today's scores every plate shows its months.
      await page.route('**/data/worth_foraging_now.json*', route =>
        route.abort()
      );
      await page.goto('/species');
      const plate = page.locator('main a[href="/species/saffron-milk-cap/"]');
      await expect(plate.first()).toContainText(months);
      await plate.first().click();
      const facts = page.locator('article dl');
      await expect(facts).toContainText(`${months} in ${place}`);
      await expect(
        page.getByText(new RegExp(`main season in ${place}`))
      ).toBeVisible();
    });
  }
});

// Where most readers arrive from a search: each page has to lead on.
test.describe('a page of its own', () => {
  test('the deadliest look-alike stands open, the others fold', async ({
    page,
  }) => {
    await page.goto('/species/oyster-mushroom/');
    const folds = page.locator('article details', {
      has: page.locator('summary i'),
    });
    await expect(folds).toHaveCount(3);
    await expect(folds.first()).toContainText('Angel wing');
    await expect(folds.first()).toContainText('Deadly');
    await expect(folds.first().locator('p').first()).toBeVisible();
    await expect(folds.last().locator('p').first()).toBeHidden();
    await folds.last().locator('summary').click();
    await expect(folds.last().locator('p').first()).toBeVisible();
  });

  for (const { path, name, next } of [
    { path: '/species/giant-puffball/', name: 'Giant Puffball', next: 1 },
    { path: '/huerta/crops/carrot/', name: 'Carrot', next: 1 },
  ]) {
    test(`${name} leads on to the others`, async ({ page }) => {
      await page.goto(path);
      const title = page.locator('article h1');
      await expect(title).toHaveText(name);

      // The list of them all is in the page while it is folded.
      const index = page.locator('article details', { has: page.locator('a') });
      expect(await index.locator('a').count()).toBeGreaterThan(60);
      await expect(index.locator('a').first()).toBeHidden();
      await index.locator('summary').click();
      await expect(index.locator('a').first()).toBeVisible();

      // The arrows turn to another page and back.
      await page.locator('a[rel="next"]').click();
      await expect(title).not.toHaveText(name);
      await page.locator('a[rel="prev"]').click();
      await expect(title).toHaveText(name);

      // The picker leads anywhere.
      await page.locator('main [role="combobox"]').first().click();
      await page.getByRole('option').nth(next).click();
      await expect(title).not.toHaveText(name);
    });
  }

  test('a page opened from the foot of another starts at its top', async ({
    page,
  }) => {
    await page.goto('/species/giant-puffball/');
    const title = page.locator('article h1');
    await expect(title).toHaveText('Giant Puffball');
    const next = page.locator('article ul a[href^="/species/"]').first();
    await next.scrollIntoViewIfNeeded();
    await expect(title).not.toBeInViewport();
    await next.click();
    await expect(title).not.toHaveText('Giant Puffball');
    await expect(title).toBeInViewport();
    // And Back goes down to where the reader was.
    await page.goBack();
    await expect(title).toHaveText('Giant Puffball');
    await expect(title).not.toBeInViewport();
  });

  test('a score shows only near the reader', async ({ page }) => {
    await page.goto('/species/oyster-mushroom/');
    await expect(page.locator('article h1')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Use my location' })
    ).toBeVisible();
    await expect(page.getByText(/^Today · /)).toHaveCount(0);
  });
});
