import { devices, expect, test } from '@playwright/test';
import { dragLink, gather, pair, state } from './helpers.ts';

test('two players see one constellation woven from three links', async ({ browser }) => {
  const { host, guest } = await pair(browser, devices['iPhone 14']);
  const links = async () => (await state(host))!.links.length;

  for (const [a, b] of [[0, 1], [1, 2], [2, 0]] as const) {
    const before = await links();
    // The longest possible starting link costs 20 x 1.12^2.
    await gather(host, 26);
    await dragLink(host, a, b);
    await expect.poll(links).toBe(before + 1);
  }

  for (const page of [host, guest]) {
    await expect.poll(async () => (await state(page))!.constellations.length).toBe(1);
    await expect(page.getByText('woven 3 / 15')).toBeVisible();
  }
});
