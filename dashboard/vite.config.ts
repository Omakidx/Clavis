import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { privacyPage } from './build/privacy-page.ts';

interface ProxyReq {
  getHeader(name: string): unknown;
  setHeader(name: string, value: string): void;
}

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  plugins: [react(), privacyPage({ source: here('../docs/privacy-policy.md') })],
  resolve: {
    alias: [
      // shared/ is outside this package: force its `zod` import to this package's copy (design §9).
      { find: /^zod$/, replacement: here('./node_modules/zod/index.js') },
      { find: '@shared', replacement: here('../shared') },
    ],
  },
  server: {
    port: 5173,
    // The API (and the Google OAuth redirect flow) is same-origin in production.
    // In dev the page is on :5173 but the API's Origin check expects its own origin (:8787), so the
    // proxy presents requests from this dev page as same-origin. Dev server only; never in a build.
    proxy: Object.fromEntries(
      ['/v1', '/auth'].map((path) => [
        path,
        {
          target: 'http://localhost:8787',
          configure: (proxy: { on: (e: 'proxyReq', f: (req: ProxyReq) => void) => void }) => {
            proxy.on('proxyReq', (req) => {
              if (req.getHeader('origin') === 'http://localhost:5173') {
                req.setHeader('origin', 'http://localhost:8787');
              }
            });
          },
        },
      ]),
    ),
  },
  build: { outDir: 'dist', sourcemap: false, emptyOutDir: true },
});
