#!/usr/bin/env node
/**
 * Builds the icon and splash sources from the Filmary mark (apps/web/src/app/icon.svg) and lets
 * @capacitor/assets render every Android/iOS density from them. The sources are generated, not
 * committed by hand, so a logo change is one command: pnpm --dir apps/mobile native:assets
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(here, '../..');
const app = JSON.parse(readFileSync(join(root, 'apps/native.app.json'), 'utf8'));
const require = createRequire(import.meta.url);
const sharp = createRequire(require.resolve('@capacitor/assets/package.json'))('sharp');

const mark = readFileSync(join(root, 'apps/web/src/app/icon.svg'), 'utf8');
const glyph = mark.match(/<path[^>]*\/>\s*<rect x[^>]*\/>/)?.[0];
const fill = mark.match(/<rect width="28" height="28" rx="[\d.]+" fill="(#[0-9a-f]{6})"/i)?.[1];
if (!glyph || !fill) throw new Error('icon.svg changed shape; update scripts/assets.mjs');

const gradient =
  '<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>';
// The glyph spans about 19.3 x 16.8 units around (13.85, 12.6) in the 28-unit mark.
const centered = (size, width) => {
  const scale = width / 19.3;
  const x = size / 2 - 13.85 * scale;
  const y = size / 2 - 12.6 * scale;
  return `<g transform="translate(${x} ${y}) scale(${scale})">${glyph}</g>`;
};
const svg = (size, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><defs>${gradient}</defs>${body}</svg>`;
const plate = (size) =>
  `<rect width="${size}" height="${size}" fill="${fill}"/><rect width="${size}" height="${size}" fill="url(#g)"/>`;
const rounded = (x, size) =>
  `<g transform="translate(${x} ${x})"><rect width="${size}" height="${size}" rx="${size * 0.3}" fill="${fill}"/><rect width="${size}" height="${size}" rx="${size * 0.3}" fill="url(#g)"/>${centered(size, size * 0.69)}</g>`;

const out = join(here, 'assets');
mkdirSync(out, { recursive: true });
const files = {
  // Legacy and iOS icon: full-bleed plate, the OS applies its own mask.
  'icon-only.png': svg(1024, plate(1024) + centered(1024, 640)),
  // Adaptive icon: the glyph stays inside the 66 % safe zone, the plate is the background layer.
  'icon-foreground.png': svg(1024, centered(1024, 500)),
  'icon-background.png': svg(1024, plate(1024)),
  'splash.png': svg(
    2732,
    `<rect width="2732" height="2732" fill="${app.background.light}"/>` + rounded(1166, 400),
  ),
  'splash-dark.png': svg(
    2732,
    `<rect width="2732" height="2732" fill="${app.background.dark}"/>` + rounded(1166, 400),
  ),
};
for (const [name, source] of Object.entries(files))
  await sharp(Buffer.from(source)).png().toFile(join(out, name));

// Android 12+ splash icon: the system masks it to a circle of 2/3 of its size, so the round plate
// sits inside that circle and the glyph inside the plate (windowSplashScreenAnimatedIcon).
const splashIcon = svg(
  960,
  `<circle cx="480" cy="480" r="320" fill="${fill}"/><circle cx="480" cy="480" r="320" fill="url(#g)"/>` +
    centered(960, 360),
);
const drawable = join(here, 'android/app/src/main/res/drawable-nodpi');
mkdirSync(drawable, { recursive: true });
await sharp(Buffer.from(splashIcon)).png().toFile(join(drawable, 'splash_icon.png'));

const platforms = process.argv.slice(2);
const result = spawnSync(
  'pnpm',
  [
    'exec',
    'capacitor-assets',
    'generate',
    ...(platforms.length ? platforms : ['--android']),
    '--iconBackgroundColor',
    fill,
    '--iconBackgroundColorDark',
    fill,
    '--splashBackgroundColor',
    app.background.light,
    '--splashBackgroundColorDark',
    app.background.dark,
  ],
  { cwd: here, stdio: 'inherit', shell: process.platform === 'win32' },
);
process.exit(result.status ?? 1);
