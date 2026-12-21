#!/usr/bin/env node
/**
 * Writes the few local files of a native shell into <target>: the offline/error page (from the
 * web app's offline page, so wording and look stay in one place), a start page that opens the
 * configured origin, and the icon (also inlined in the offline page). Everything else the shells load live from TALESHELF_APP_ORIGIN.
 *
 *   node scripts/native-offline.mjs apps/mobile/www
 *   TALESHELF_APP_ORIGIN=http://localhost:4180 node scripts/native-offline.mjs apps/desktop/dist
 */
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = resolve(process.argv[2] ?? '');
if (!process.argv[2]) throw new Error('Usage: native-offline.mjs <target directory>');
const app = JSON.parse(await readFile(join(root, 'apps/native.app.json'), 'utf8'));
const origin = new URL(process.env.TALESHELF_APP_ORIGIN || app.productionOrigin).origin;

// Inline, because Android serves the error page under the remote origin, where a relative
// icon.svg would go to the (unreachable) server.
const icon =
  'data:image/svg+xml;base64,' +
  Buffer.from(await readFile(join(root, 'apps/web/src/app/icon.svg'))).toString('base64');
// "Try again" goes back to the live app instead of reloading this local page. The desktop shell
// returns to its start page, which checks the connection first (see below).
const retry = `<script>
      function taleshelfRetry() {
        if (window.__TAURI__) location.replace('index.html');
        else location.replace(${JSON.stringify(origin + '/')});
      }
    </script>
  </head>`;
const source = await readFile(join(root, 'apps/web/public/offline.html'), 'utf8');
const offline = source
  .replaceAll('/icon.svg', icon)
  .replace('</head>', retry)
  .replace('onclick="location.reload()"', 'onclick="taleshelfRetry()"')
  .replace(
    "window.addEventListener('online', () => location.reload());",
    "window.addEventListener('online', () => taleshelfRetry());",
  );
if (offline.includes('location.reload()') || !offline.includes('onclick="taleshelfRetry()"'))
  throw new Error('apps/web/public/offline.html changed; update scripts/native-offline.mjs');

const start = `<!doctype html>
<html lang="de">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>${app.name}</title>
    <style>
      html { background: ${app.background.dark}; color-scheme: dark light; }
      @media (prefers-color-scheme: light) { html { background: ${app.background.light}; } }
    </style>
  </head>
  <body>
    <script>
      // Reach the live app first; without a connection show the local offline page instead of
      // the WebView's own error screen. The desktop shell checks in Rust: a fetch from this
      // page cannot tell, because the API blocks cross-origin reads (CORP) like a network error.
      const live = ${JSON.stringify(origin + '/')};
      const check = window.__TAURI__
        ? window.__TAURI__.core.invoke('reachable')
        : Promise.resolve(true);
      check
        .catch(() => true)
        .then((online) => location.replace(online ? live : 'offline.html'));
    </script>
  </body>
</html>
`;

await mkdir(target, { recursive: true });
await writeFile(join(target, 'offline.html'), offline);
await writeFile(join(target, 'index.html'), start);
await copyFile(join(root, 'apps/web/src/app/icon.svg'), join(target, 'icon.svg'));
console.log(`Native shell files for ${origin} written to ${target}`);
