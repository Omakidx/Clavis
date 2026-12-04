import { readFileSync, existsSync, statSync } from 'node:fs';
import { createReadStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { defineConfig, type Plugin, type ViteDevServer } from 'vite';

/**
 * Local UI preview of the Clavis extension (npm run preview:ui, http://localhost:5174).
 *
 * Every extension page is served as an ordinary web page: `/screens/<name>.html` is the REAL
 * `entrypoints/<name>/index.html` (same markup, same CSS, same React tree). Only `wxt/browser` is
 * swapped for a stand-in (preview/shims/browser.ts) that runs the REAL background router in the
 * page, with canned network replies. Nothing here is part of the extension build: wxt.config.ts
 * never sees this folder, and `npm run build` / `npm run zip` do not read it.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

/** Entry pages that have their own index.html (the extension's HTML entrypoints). */
const PAGES = ['options', 'popup', 'library', 'reader', 'sidepanel', 'onboarding', 'practice'];

/** Pages whose mounting is done by a preview module instead of the entrypoint's main.tsx. */
const CUSTOM_MAIN: Record<string, string> = {
  onboarding: '/preview/screens/onboarding-main.tsx',
};

function screens(): Plugin {
  return {
    name: 'clavis-preview-screens',
    configureServer(server: ViteDevServer) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        // PDF.js runtime data, served at /pdfjs/ like the extension build does (wxt.config.ts).
        const pdfjs = /^\/pdfjs\/(cmaps|standard_fonts|iccs|wasm)\/([\w.-]+)$/.exec(url.pathname);
        if (pdfjs) {
          const file = path.join(root, 'node_modules/pdfjs-dist', pdfjs[1]!, pdfjs[2]!);
          if (existsSync(file) && statSync(file).isFile()) {
            res.setHeader(
              'Content-Type',
              file.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream',
            );
            createReadStream(file).pipe(res);
            return;
          }
        }
        // Existing test PDFs (encrypted, corrupt, scanned, links) for the reader preview.
        const fixture = /^\/fixtures\/pdf\/([\w-]+\.pdf)$/.exec(url.pathname);
        if (fixture) {
          const file = path.join(root, 'tests/fixtures/pdf', fixture[1]!);
          if (existsSync(file)) {
            res.setHeader('Content-Type', 'application/pdf');
            createReadStream(file).pipe(res);
            return;
          }
        }
        const match = /^\/screens\/([a-z-]+)\.html$/.exec(url.pathname);
        const name = match?.[1];
        if (name !== undefined && (PAGES.includes(name) || name === 'article')) {
          try {
            const file =
              name === 'article'
                ? path.join(here, 'screens/article.html')
                : path.join(root, 'entrypoints', name, 'index.html');
            let html = readFileSync(file, 'utf8');
            const main = CUSTOM_MAIN[name] ?? `/entrypoints/${name}/main.tsx`;
            const boot = `<script type="module">import { boot, afterMount, startArticle } from '/preview/boot.ts'; await boot(${JSON.stringify(name)}); ${
              name === 'article'
                ? 'await startArticle();'
                : `await import(${JSON.stringify(main)}); await afterMount(${JSON.stringify(name)});`
            }</script>`;
            html =
              name === 'article'
                ? html.replace('<!--BOOT-->', boot)
                : html.replace(/<script type="module" src="\.\/main\.tsx"><\/script>/, boot);
            res.setHeader('Content-Type', 'text/html');
            res.end(await server.transformIndexHtml(req.url ?? '/', html));
          } catch (error) {
            next(error as Error);
          }
          return;
        }
        if (url.pathname === '/') req.url = '/preview/index.html';
        next();
      });
    },
  };
}

export default defineConfig({
  root,
  publicDir: path.join(root, 'public'),
  cacheDir: path.join(root, 'node_modules/.vite-preview'),
  plugins: [screens()],
  // The production JSX runtime, to match React's production build (see `define` below).
  oxc: { jsx: { runtime: 'automatic', development: false } },
  resolve: {
    alias: [
      { find: /^wxt\/browser$/, replacement: path.join(here, 'shims/browser.ts') },
      { find: /^wxt\/utils\/inject-script$/, replacement: path.join(here, 'shims/empty.ts') },
    ],
  },
  define: {
    // A non-empty client id makes "Sign in with Google" configured (lib/account/config.ts).
    'import.meta.env.WXT_CLAVIS_GOOGLE_CLIENT_ID': JSON.stringify(
      'preview.apps.googleusercontent.com',
    ),
    // React's production build, like the shipped extension: no StrictMode double-run of effects
    // (a second PDF download from the account would collide with the first one in the page).
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  optimizeDeps: {
    rolldownOptions: {
      transform: { define: { 'process.env.NODE_ENV': JSON.stringify('production') } },
    },
    entries: ['preview/boot.ts', 'entrypoints/*/main.tsx', 'preview/screens/*.tsx'],
    include: ['react', 'react-dom/client', 'preact', 'zod', 'pdf-lib'],
  },
  server: {
    port: 5174,
    strictPort: true,
    host: 'localhost',
    fs: { allow: [root] },
    // Extension builds and test runs write here; watching them reloaded every open preview page.
    watch: {
      ignored: [
        '**/.output/**',
        '**/.output-*/**',
        '**/.wxt/**',
        '**/test-results/**',
        '**/playwright-report/**',
        '**/coverage/**',
      ],
    },
  },
  build: { outDir: path.join(root, 'node_modules/.preview-dist'), emptyOutDir: true },
});
