import { expect, test, type Page } from '@playwright/test';

// Captures the README screenshots from the fake boards. Run with `npm run screenshots`.
const API = 'http://127.0.0.1:8010';
const OUT = '../docs/screenshots';

const nav = (page: Page, name: string) =>
  page.getByRole('navigation').getByRole('link', { name, exact: true }).click();

const shoot = async (page: Page, name: string) => {
  // Let charts fill and map tiles arrive before the capture
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(2_500);
  await page.screenshot({ path: `${OUT}/${name}.png` });
};

const scenario = async (page: Page, name: string) => {
  expect((await page.request.post(`${API}/test/scenario/${name}`)).ok()).toBeTruthy();
};

test('README screenshots', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 18.5204, longitude: 73.8567 });

  await page.goto('/');
  await nav(page, 'Settings');
  await page.getByRole('button', { name: 'Open site setup' }).click();
  await page.getByRole('spinbutton', { name: 'Devices to add' }).fill('3');
  await page.getByRole('button', { name: 'Add devices' }).click();
  for (const [number, x] of [[1, 520], [2, 640], [3, 760]]) {
    await expect(page.getByRole('status').filter({ hasText: `Click the map to place node ${number}` })).toBeVisible();
    await page.locator('.leaflet-container').click({ position: { x, y: 300 } });
  }
  await shoot(page, 'site-setup');

  await page.goto('/');
  await expect(page.getByRole('status').filter({ hasText: 'Live System' })).toBeVisible();
  await page.waitForTimeout(8_000);
  await shoot(page, 'dashboard');

  for (const [label, file] of [
    ['Fleet Nodes', 'fleet'],
    ['Live Map', 'map'],
    ['Node Comparison', 'compare'],
    ['Telemetry History', 'history'],
    ['Reports', 'reports'],
    ['Settings', 'settings']
  ] as const) {
    if (label === 'Live Map') {
      await page.goto('/map');
    } else {
      if (page.url().endsWith('/map')) await page.goto('/');
      await nav(page, label);
    }
    await shoot(page, file);
  }

  await page.goto('/');
  await scenario(page, 'electrocution');
  const alarm = page.getByRole('alertdialog');
  await expect(alarm).toBeVisible();
  await shoot(page, 'voltage-emergency');
  await page.keyboard.press('Escape');
  await expect(alarm).toBeHidden();
  await page.goto('/alerts');
  await expect(page.getByRole('heading', { level: 1, name: 'Alerts & Hazards' })).toBeVisible();
  await shoot(page, 'alerts');
  await scenario(page, 'normal');
});
