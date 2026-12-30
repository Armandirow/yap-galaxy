import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from './server.ts';

const dist = fileURLToPath(new URL('../../dist', import.meta.url));

const server = await createServer({
  port: Number(process.env.PORT ?? 8788),
  now: Date.now,
  tickMs: 100,
  dbPath: process.env.DB_PATH ?? fileURLToPath(new URL('../../data/loom.db', import.meta.url)),
  staticDir: existsSync(dist) ? dist : undefined,
  allowedOrigins: process.env.ALLOWED_ORIGINS?.split(',').map((o) => o.trim()).filter(Boolean),
});
console.log(`Constellation Loom listening on http://localhost:${server.port}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void server.close().then(() => process.exit(0));
  });
}
