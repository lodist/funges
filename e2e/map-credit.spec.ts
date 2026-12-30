import { expect, test } from '@playwright/test';

// The licence of the basemap's data asks for it, wherever the map is shown.
for (const [name, viewport] of [
  ['a phone', { width: 360, height: 640 }],
  ['a computer', { width: 1280, height: 800 }],
] as const)
  test(`the map credits OpenStreetMap on ${name}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript(() =>
      localStorage.setItem('onboardingDismissed', 'true')
    );
    await page.goto('/map');
    const credit = page.getByRole('link', { name: '© OpenStreetMap' });
    await expect(credit).toBeInViewport({ ratio: 1 });
    await expect(credit).toHaveAttribute(
      'href',
      'https://www.openstreetmap.org/copyright'
    );
  });
