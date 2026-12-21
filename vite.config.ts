/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * Dev only (D146): `?bench` posts its finished report here, and it is written to
 * `bench/latest.json` (and a dated copy), so a bench run in any ordinary browser tab can be read back
 * without browser tooling.
 */
function benchSink(): Plugin {
  return {
    name: 'small-light-bench-sink',
    apply: 'serve',
    configureServer(server) {
      // Node's own types aren't installed here: the request and fs are used loosely.
      const fsName = 'node:fs';
      server.middlewares.use('/__bench', (req: any, res: any) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        let body = '';
        req.on('data', (c: { toString(): string }) => (body += c.toString()));
        req.on('end', async () => {
          const { mkdirSync, writeFileSync } = (await import(/* @vite-ignore */ fsName)) as any;
          mkdirSync('bench', { recursive: true });
          const stamp = new Date().toISOString().replace(/[:.]/g, '-');
          writeFileSync('bench/latest.json', body);
          writeFileSync(`bench/${stamp}.json`, body);
          res.statusCode = 204;
          res.end();
        });
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [benchSink()],
  build: { target: 'es2022', sourcemap: true },
  // Headless runs of whole worlds share the CPU when the files run in parallel: generous per-test time.
  test: { environment: 'node', include: ['tests/**/*.test.ts'], testTimeout: 30000 },
});
