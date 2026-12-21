import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  build: { target: 'es2022', sourcemap: true },
  // Headless runs of whole worlds share the CPU when the files run in parallel: generous per-test time.
  test: { environment: 'node', include: ['tests/**/*.test.ts'], testTimeout: 30000 },
});
