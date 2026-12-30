import { devices, expect, test } from '@playwright/test';
import { clickOpen, dragLink, gather, id, pair, starAt, tapStar, world } from './helpers.ts';

// Each open page keeps rendering, so they are closed between tests.
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((context) => context.close()));
});

test('stars opened on one screen open on the other', async ({ browser }, info) => {
  const { host, guest } = await pair(browser, devices['iPhone 14']);

  await clickOpen(host, id(-1, 0));
  await expect.poll(async () => (await world(guest))!.stars[id(-1, 0)]?.u).toBe(1);
  await clickOpen(guest, id(0, -1), true);
  await expect.poll(async () => (await world(host))!.stars[id(0, -1)]?.u).toBe(1);
  await expect(guest.getByTestId('unlocked')).toHaveText(/^2 /);

  // Holding still repeats the click.
  const locked = id(-1, -1);
  const at = await starAt(host, locked);
  await host.mouse.move(at.x, at.y);
  await host.mouse.down();
  await host.waitForTimeout(1200);
  await host.mouse.up();
  await expect.poll(async () => (await world(guest))!.stars[locked]?.p ?? 0).toBeGreaterThanOrEqual(3);

  await host.screenshot({ path: info.outputPath('desktop-opening.png') });
  await guest.screenshot({ path: info.outputPath('phone-opening.png') });
});

test('three links make one structure that both players see', async ({ browser }, info) => {
  const { host, guest } = await pair(browser, devices['iPhone 14']);
  const [a, b, c] = [id(0, 0), id(1, 0), id(0, 1)];
  const links = async () => Object.keys((await world(host))!.links).length;

  for (const [from, to] of [[a, b], [b, c], [c, a]] as const) {
    const before = await links();
    // The dearest of these links, between two far-jittered neighbours, is under 60.
    if (before > 0) await gather(host, a, 60);
    await dragLink(host, from, to);
    await expect.poll(links).toBe(before + 1);
  }

  for (const page of [host, guest]) {
    await expect.poll(async () => Object.keys((await world(page))!.structures).length).toBe(1);
    await expect(page.getByTestId('rate')).not.toHaveText('+0.0/s');
  }
  await host.waitForTimeout(2500);
  await host.screenshot({ path: info.outputPath('desktop-structure.png') });
  await guest.screenshot({ path: info.outputPath('phone-structure.png') });

  // Its one slot takes a click generator, which the other player sees working.
  await gather(host, a, 100);
  await host.getByRole('button', { name: /^Build/ }).click();
  await host.getByRole('button', { name: /^Build Click generator/ }).click();
  await expect.poll(async () => Object.values((await world(guest))!.structures)[0]!.buildings.length).toBe(1);
  const before = (await world(guest))!.runUnlocked;
  await expect.poll(async () => (await world(guest))!.runUnlocked, { timeout: 15_000 }).toBeGreaterThan(before);
  await guest.getByRole('button', { name: /^Build/ }).tap();
  await expect(guest.getByRole('region', { name: 'Structure' })).toContainText('Click generator · level 1');
  await host.screenshot({ path: info.outputPath('desktop-building.png') });
  await guest.screenshot({ path: info.outputPath('phone-building.png') });
});

test('a phone links by tapping, after seeing the price', async ({ browser }) => {
  const { host, guest } = await pair(browser, devices['iPhone 14']);
  const [a, b] = [id(0, 0), id(1, 0)];
  await tapStar(guest, a, true);
  await expect(guest.getByText('Link it to earn')).toBeVisible();
  await guest.getByRole('button', { name: 'Link', exact: true }).tap();
  // A slow finger is still a tap while a link is waiting for its second star.
  const to = await starAt(guest, b);
  await guest.mouse.click(to.x, to.y, { delay: 500 });
  expect(Object.keys((await world(guest))!.links)).toHaveLength(0);
  await guest.getByRole('button', { name: 'Link · free' }).tap();
  await expect.poll(async () => Object.keys((await world(host))!.links).length).toBe(1);

  // Tapping the link offers to take it back.
  const [from, end] = [await starAt(guest, a), await starAt(guest, b)];
  await guest.touchscreen.tap((from.x + end.x) / 2, (from.y + end.y) / 2);
  await guest.getByRole('button', { name: /^Unravel/ }).tap();
  await expect.poll(async () => Object.keys((await world(host))!.links).length).toBe(0);
});
