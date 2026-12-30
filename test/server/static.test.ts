import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { get } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestServer, type TestServer } from './helpers.ts';

const root = mkdtempSync(join(tmpdir(), 'loom-static-'));
let server: TestServer;

beforeAll(async () => {
  mkdirSync(join(root, 'dist/assets'), { recursive: true });
  writeFileSync(join(root, 'dist/index.html'), '<title>app</title>');
  writeFileSync(join(root, 'dist/assets/a.js'), 'export {}');
  writeFileSync(join(root, 'secret.txt'), 'secret');
  server = await startTestServer({ staticDir: join(root, 'dist') });
});
afterAll(async () => {
  await server.close();
  rmSync(root, { recursive: true, force: true });
});

const fetchPath = (path: string) =>
  new Promise<{ status: number; type: string; body: string }>((resolve, reject) => {
    get({ host: '127.0.0.1', port: server.port, path }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode!, type: res.headers['content-type'] ?? '', body }));
    }).on('error', reject);
  });

describe('static files', () => {
  it('serves the app at / and at room links', async () => {
    for (const path of ['/', '/r/ABCDEFGHIJ', '/?e2e=1']) {
      expect(await fetchPath(path)).toMatchObject({ status: 200, body: '<title>app</title>' });
    }
  });

  it('serves built assets with their type', async () => {
    expect(await fetchPath('/assets/a.js')).toMatchObject({ status: 200, body: 'export {}' });
    expect((await fetchPath('/assets/a.js')).type).toContain('javascript');
  });

  it('refuses to leave the folder and 404s the rest', async () => {
    for (const path of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/nope.js', '/%']) {
      expect((await fetchPath(path)).status).toBe(404);
    }
  });
});
