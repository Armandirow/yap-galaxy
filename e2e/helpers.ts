import { expect, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import { starId } from '../src/shared/map.ts';
import type { World } from '../src/shared/types.ts';

export const id = starId;

export async function player(browser: Browser, url: string, name: string, options?: BrowserContextOptions) {
  const context = await browser.newContext({ baseURL: `http://localhost:${process.env.PORT ?? 8788}`, ...options });
  const page = await context.newPage();
  page.on('pageerror', (error) => {
    throw error;
  });
  await page.goto(url);
  await page.getByLabel('Nickname').fill(name);
  return page;
}

export const world = (page: Page) => page.evaluate(() => window.__loom?.world() ?? null) as Promise<World | null>;
export const starAt = (page: Page, star: number) => page.evaluate((n) => window.__loom!.screenPos(n), star);

/** A new room with the host in it and a guest joined by link. */
export async function pair(browser: Browser, guestDevice?: BrowserContextOptions) {
  const host = await player(browser, '/?e2e=1', 'Ada', { viewport: { width: 1280, height: 800 } });
  await host.getByRole('button', { name: 'Weave a new sky' }).click();
  await host.waitForURL(/\/r\//);
  const guest = await player(browser, host.url(), 'Bo', guestDevice);
  await guest.getByRole('button', { name: 'Join this sky' }).click();
  await expect.poll(async () => (await world(host))?.connected.length).toBe(2);
  await expect.poll(async () => (await world(guest))?.connected.length).toBe(2);
  return { host, guest };
}

export async function tapStar(page: Page, star: number, touch = false) {
  const at = await starAt(page, star);
  if (touch) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
}

export async function clickOpen(page: Page, star: number, touch = false) {
  for (let i = 0; (await world(page))!.stars[star]?.u !== 1; i++) {
    expect(i, 'clicks to open a neighbour').toBeLessThan(30);
    await tapStar(page, star, touch);
    await page.waitForTimeout(150);
  }
}

/** Clicks a linked star until the pool reaches an amount. */
export async function gather(page: Page, star: number, amount: number) {
  while ((await world(page))!.starlight < amount) {
    await tapStar(page, star);
    await page.waitForTimeout(100);
  }
}

export async function dragLink(page: Page, from: number, to: number) {
  const a = await starAt(page, from);
  const b = await starAt(page, to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 5 });
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
}
