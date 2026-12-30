import { configDefaults, defineConfig } from 'vitest/config';

// The bot playthroughs take minutes, so they run at milestones only: pnpm test:pacing.
const slow = process.env.PACING ? [] : ['test/shared/pacing.test.ts'];

export default defineConfig({
  test: { include: ['test/**/*.test.ts'], exclude: [...configDefaults.exclude, ...slow] },
});
