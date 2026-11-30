import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // All suites share one test database, so they must not run side by side.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
    // Explicit values win over the developer's .env file, keeping runs reproducible.
    env: { NODE_ENV: 'test', DEMO_MODE: 'true', PLANT_TZ: 'Asia/Jerusalem' },
  },
});
