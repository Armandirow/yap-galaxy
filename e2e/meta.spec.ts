import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Browser } from '@playwright/test';
import { clickOpen, id, player, world } from './helpers.ts';
import { seedSky, veteran } from './sky.ts';

test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((context) => context.close()));
});

async function enter(browser: Browser, url: string, name: string) {
  const page = await player(browser, url, name);
  await page.getByRole('button', { name: 'Join this sky' }).click();
  await expect.poll(async () => (await world(page))?.players && true).toBe(true);
  return page;
}

test('a team is renamed, listed and reborn, for everyone in the room', async ({ browser }) => {
  const url = `/r/${seedSky(veteran)}?e2e=1`;
  const host = await enter(browser, url, 'Ada');
  const guest = await enter(browser, url, 'Bo');
  const name = `Weavers ${Date.now() % 100000}`;

  await host.getByRole('button', { name: 'Upgrades', exact: true }).last().click();
  await host.getByRole('button', { name: 'Scores' }).click();
  await host.getByLabel('Team name').fill(name);
  await host.getByRole('button', { name: 'Rename' }).click();
  await expect.poll(async () => (await world(guest))!.teamName).toBe(name);
  await expect(host.getByRole('listitem').filter({ hasText: `${name} (you)` })).toBeVisible({ timeout: 10_000 });

  await host.getByRole('region', { name: 'Team menu' }).getByRole('button', { name: 'Upgrades' }).click();
  await host.getByRole('button', { name: /^Rebirth the sky/ }).click();
  await host.getByRole('button', { name: /^Yes, rebirth/ }).click();
  for (const page of [host, guest]) {
    await expect.poll(async () => (await world(page))!.prestiges).toBe(1);
    expect((await world(page))!.stellar).toBe(1);
  }

  await host.getByRole('button', { name: '1 stellar' }).first().click();
  await expect.poll(async () => (await world(guest))!.upgrades.click).toBe(1);

  const visitor = await player(browser, '/', 'Cy');
  await expect(visitor.getByRole('listitem').filter({ hasText: name })).toBeVisible();
});

test('a reload keeps who you are', async ({ browser }) => {
  const page = await enter(browser, `/r/${seedSky(veteran)}?e2e=1`, 'Ada');
  await page.reload();
  await expect.poll(async () => (await world(page))?.connected.length).toBe(1);
  expect(Object.keys((await world(page))!.players)).toHaveLength(1);
});

test('the game carries on after the server restarts', async ({ browser }) => {
  const port = String(Number(process.env.PORT ?? 8788) + 11);
  const dir = mkdtempSync(join(tmpdir(), 'loom-restart-'));
  let server: ChildProcess;
  const start = async () => {
    server = spawn('node', ['src/server/index.ts'], { env: { ...process.env, PORT: port, DB_PATH: join(dir, 'loom.db') } });
    await expect.poll(() => fetch(`http://localhost:${port}/`).then((r) => r.ok, () => false)).toBe(true);
  };
  const stop = async () => {
    const gone = new Promise((resolve) => server.once('exit', resolve));
    server.kill('SIGTERM');
    await gone;
  };

  await start();
  try {
    const code = seedSky(veteran, dir);
    const page = await enter(browser, `http://localhost:${port}/r/${code}?e2e=1`, 'Ada');
    await clickOpen(page, id(-1, 0));
    await stop();
    await expect(page.getByText('Reconnecting…')).toBeVisible();
    await start();
    await expect(page.getByText('Reconnecting…')).toBeHidden({ timeout: 20_000 });
    expect((await world(page))!.stars[id(-1, 0)]?.u).toBe(1);
    await clickOpen(page, id(0, -1));
    expect(Object.keys((await world(page))!.players)).toHaveLength(1);
  } finally {
    await stop();
  }
});
