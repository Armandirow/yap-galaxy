import { expect, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import type { RoomState } from '../src/shared/types.ts';

export async function player(browser: Browser, url: string, name: string, options?: BrowserContextOptions) {
  const context = await browser.newContext({ baseURL: 'http://localhost:8788', ...options });
  const page = await context.newPage();
  await page.goto(url);
  await page.getByLabel('Nickname').fill(name);
  return page;
}

export const state = (page: Page) => page.evaluate(() => window.__loom?.state() ?? null) as Promise<RoomState | null>;
export const starAt = (page: Page, id: number) => page.evaluate((n) => window.__loom!.screenPos(n), id);

/** A new room with the host in it and a guest joined by link. */
export async function pair(browser: Browser, guestDevice?: BrowserContextOptions) {
  const host = await player(browser, '/?e2e=1', 'Ada', { viewport: { width: 1280, height: 800 } });
  await host.getByRole('button', { name: 'Weave a new sky' }).click();
  await host.waitForURL(/\/r\//);
  const guest = await player(browser, host.url(), 'Bo', guestDevice);
  await guest.getByRole('button', { name: 'Join this sky' }).click();
  await expect.poll(async () => (await state(host))?.connected.length).toBe(2);
  await expect.poll(async () => (await state(guest))?.connected.length).toBe(2);
  return { host, guest };
}

export async function tapStar(page: Page, id: number) {
  const at = await starAt(page, id);
  await page.mouse.click(at.x, at.y);
}

/** Harvests the three starting stars until the pool reaches an amount. */
export async function gather(page: Page, amount: number) {
  for (let i = 0; (await state(page))!.starlight < amount; i++) {
    await tapStar(page, i % 3);
    await page.waitForTimeout(130);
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
