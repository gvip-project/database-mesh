/** Every other kind of page takes the masthead, type and colours, and still fits. */
import { expect, test } from '@playwright/test';

const ROUTES = [
  'streams/',
  'fields/',
  'databases/',
  'databases/nvd/',
  'case-studies/',
  'case-studies/cve-2026-50628-cxf/',
  'hops/mitre-cve--nvd/',
  'contribute/',
  '404.html',
];

for (const scheme of ['light', 'dark'] as const) {
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    test(`other routes at ${width} px, ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height });
      for (const route of ROUTES) {
        await page.goto(route);
        await expect(page.locator('header .brand'), route).toBeVisible();
        for (const link of await page.locator('header a').all()) await expect(link, route).toBeVisible();
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `${route} scrolls sideways`).toBeLessThanOrEqual(0);
        await page.screenshot({ path: `test-results/screenshots/route-${route.replace(/\W+/g, '-')}${width}-${scheme}.png`, fullPage: true });
      }
    });
  }
}
