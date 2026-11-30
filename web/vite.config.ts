import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => {
  // The API port comes from the same .env file the server reads (repository root).
  const env = loadEnv(mode, resolve(import.meta.dirname, '..'), '');
  const apiPort = process.env.PORT ?? env.PORT ?? '4000';

  return {
    plugins: [react()],
    server: {
      port: 5173,
      // Same-origin in development: the API sets an HttpOnly session cookie.
      proxy: { '/api': `http://localhost:${apiPort}` },
    },
    build: { outDir: 'dist', sourcemap: true },
    test: {
      environment: 'jsdom',
      setupFiles: ['src/test-setup.ts'],
      include: ['src/**/*.test.{ts,tsx}'],
      css: false,
    },
  };
});
