import { devices, expect, test, type Page } from '@playwright/test';
import { player, world } from './helpers.ts';
import { seedSky, veteran } from './sky.ts';
import { starId } from '../src/shared/map.ts';

test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((context) => context.close()));
});

/** Nothing scrolls sideways, and everything that can be pressed is big enough for a finger. */
async function fits(page: Page, where: string) {
  const found = await page.evaluate(() => ({
    wide: document.documentElement.scrollWidth - innerWidth,
    small: [...document.querySelectorAll('button, input')]
      .map((el) => ({ // A checkbox is pressed through the whole of its label.
        box: ((el as HTMLInputElement).type === 'checkbox' ? el.closest('label')! : el).getBoundingClientRect(), name: el.getAttribute('aria-label') || el.textContent?.trim() || el.outerHTML }))
      .filter(({ box }) => box.width > 0 && box.bottom > 0 && (box.width < 43.5 || box.height < 43.5))
      .map(({ box, name }) => `${name} ${Math.round(box.width)}x${Math.round(box.height)}`),
  }));
  expect(found, where).toEqual({ wide: 0, small: [] });
}

test('everything fits a phone', async ({ browser }, info) => {
  const code = seedSky((w) => {
    veteran(w);
    w.starlight = 1e6;
    const stars = [starId(0, 0), starId(1, 0), starId(0, 1)];
    const links = stars.map((a, k) => {
      const b = stars[(k + 1) % 3]!;
      const link = { id: w.nextId++, a: Math.min(a, b), b: Math.max(a, b), by: 'seed', paid: 0 };
      w.links[link.id] = link;
      return link.id;
    });
    const structure = w.nextId++;
    w.structures[structure] = { id: structure, stars, links, weavers: 1, target: null, buildings: [] };
  });
  const page = await player(browser, `/r/${code}?e2e=1`, 'Ada', devices['iPhone 14']);
  await fits(page, 'invitation');
  await page.getByRole('button', { name: 'Join this sky' }).tap();
  await expect.poll(async () => (await world(page))?.connected.length).toBe(1);
  await fits(page, 'sky');
  await page.screenshot({ path: info.outputPath('phone-sky.png') });

  await page.getByRole('button', { name: /^Build/ }).tap();
  await fits(page, 'structure panel');
  await page.getByRole('button', { name: /^Build Booster/ }).tap();
  await expect.poll(async () => Object.values((await world(page))!.structures)[0]!.buildings.length).toBe(1);
  await page.screenshot({ path: info.outputPath('phone-panel.png') });
  await page.getByRole('button', { name: 'Close' }).tap();

  await page.getByRole('button', { name: 'Upgrades', exact: true }).tap();
  for (const tab of ['Team', 'Scores', 'Upgrades']) {
    await page.getByRole('region', { name: 'Team menu' }).getByRole('button', { name: tab }).tap();
    await fits(page, `${tab} tab`);
    await page.screenshot({ path: info.outputPath(`phone-${tab}.png`) });
  }
  await page.getByRole('button', { name: 'Close' }).tap();
  await page.getByRole('button', { name: 'Emotes' }).tap();
  await fits(page, 'emotes');
  await page.getByRole('button', { name: '🎉' }).tap();
  await expect(page.getByText('Ada 🎉')).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).tap();
  await fits(page, 'settings');

  await page.goto('/');
  await fits(page, 'home');
});
