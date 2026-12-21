#!/usr/bin/env node
/**
 * Builds the icon and splash sources from the Taleshelf mark (packages/ui/src/brand.ts) and lets
 * @capacitor/assets render every Android/iOS density from them. The sources are generated, not
 * committed by hand, so a logo change is one command: pnpm --dir apps/mobile native:assets
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(here, '../..');
const app = JSON.parse(readFileSync(join(root, 'apps/native.app.json'), 'utf8'));
const require = createRequire(import.meta.url);
const sharp = createRequire(require.resolve('@capacitor/assets/package.json'))('sharp');
const { BRAND, LEAN_TRANSFORM, MARK_BOOKS, MARK_LEAN, shelfPath } = await import(
  pathToFileURL(join(root, 'packages/ui/src/brand.ts')).href
);
const fill = BRAND.colors.violet;

/**
 * Books and leaning book centred in a square of `size`, `scale` units per mark unit (64 grid); the
 * shelf runs past both edges like on the app icon.
 */
const art = (size, scale) => {
  const x = size / 2 - 36.3 * scale;
  const y = size / 2 - 33.2 * scale;
  const reach = size / scale;
  return (
    `<g transform="translate(${x} ${y}) scale(${scale})">` +
    `<path fill="#fff" d="${MARK_BOOKS + shelfPath(-reach, reach + 64)}"/>` +
    `<path fill="${BRAND.colors.violetPale}" transform="${LEAN_TRANSFORM}" d="${MARK_LEAN}"/></g>`
  );
};
const svg = (size, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${body}</svg>`;
const plate = (size) => `<rect width="${size}" height="${size}" fill="${fill}"/>`;
/** Rounded icon for the splash screens. */
const rounded = (offset, size) =>
  `<defs><clipPath id="r"><rect x="${offset}" y="${offset}" width="${size}" height="${size}" rx="${size * 0.23}"/></clipPath></defs>` +
  `<g clip-path="url(#r)"><rect x="${offset}" y="${offset}" width="${size}" height="${size}" fill="${fill}"/>` +
  `<g transform="translate(${offset} ${offset})">${art(size, (size / 100) * 1.28)}</g></g>`;

const out = join(here, 'assets');
mkdirSync(out, { recursive: true });
const files = {
  // Legacy and iOS icon: full-bleed plate, the OS applies its own mask.
  'icon-only.png': svg(1024, plate(1024) + art(1024, 13.1)),
  // Adaptive icon: the books stay inside the 66 % safe zone, the plate is the background layer.
  'icon-foreground.png': svg(1024, art(1024, 9.2)),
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
// sits inside that circle and the books inside the plate (windowSplashScreenAnimatedIcon).
const splashIcon = svg(
  960,
  `<defs><clipPath id="c"><circle cx="480" cy="480" r="320"/></clipPath></defs>` +
    `<g clip-path="url(#c)"><circle cx="480" cy="480" r="320" fill="${fill}"/>${art(960, 6.4)}</g>`,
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
