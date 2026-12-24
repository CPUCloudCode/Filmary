#!/usr/bin/env node
/**
 * Renders every Taleshelf brand file from packages/ui/src/brand.ts, so a logo change is one command:
 *
 *   node scripts/brand-assets.mjs
 *
 * Writes the favicons (web, support, staff, login theme), the PWA icons, the login theme's logo
 * macros, the banner of the e-mails, the picture of link previews, the 1024 px source the native icon tools read (apps/desktop, apps/mobile) and the media
 * kit under apps/web/public/brand/taleshelf (SVG, PNG and one ZIP). PNGs come from sharp, the ZIP
 * from fflate; both are already dependencies of the workspace.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// sharp comes with Next.js (image optimisation), fflate with the worker (exports).
const web = createRequire(join(root, 'apps/web/package.json'));
const sharp = createRequire(web.resolve('next/package.json'))('sharp');
const { zipSync, strToU8 } = createRequire(join(root, 'apps/worker/package.json'))('fflate');
const brand = await import(pathToFileURL(join(root, 'packages/ui/src/brand.ts')).href);
const {
  BRAND,
  LEAN_TRANSFORM,
  MARK_BOOKS,
  MARK_BOOKS_SMALL,
  MARK_INK,
  MARK_INK_SMALL,
  MARK_LEAN,
  WORDMARK,
  shelfPath,
} = brand;
const c = BRAND.colors;
const n = (value) => +value.toFixed(3);

/* ───────────── Artwork ───────────── */
/** Free-standing mark on the 64 grid. */
const mark = ({ ink, lean, small = false }) =>
  `<path fill="${ink}" d="${small ? MARK_INK_SMALL : MARK_INK}"/>` +
  `<path fill="${lean}" transform="${LEAN_TRANSFORM}" d="${MARK_LEAN}"/>`;

/** App icon on a 100 grid: tile, books, and a shelf that runs past both edges. */
const tileVariants = {
  violet: { bg: c.violet, ink: '#ffffff', lean: c.violetPale },
  night: { bg: '#15161b', ink: c.inkOnDark, lean: c.violetOnDark },
  paper: { bg: '#ffffff', ink: c.ink, lean: c.violet },
};
function tileArt(variant = 'violet', { small = false, scale = 1.28 } = {}) {
  const v = tileVariants[variant];
  const tx = 50 - 36.3 * scale;
  const ty = 50 - 33.2 * scale;
  return (
    `<g transform="translate(${n(tx)} ${n(ty)}) scale(${scale})">` +
    `<path fill="${v.ink}" d="${(small ? MARK_BOOKS_SMALL : MARK_BOOKS) + shelfPath(-60, 124)}"/>` +
    `<path fill="${v.lean}" transform="${LEAN_TRANSFORM}" d="${MARK_LEAN}"/></g>`
  );
}
/** Rounded app icon (favicon, PWA "any", media kit). */
function appIcon(variant = 'violet', { small = false, radius = 23, id = 'tile' } = {}) {
  return (
    `<defs><clipPath id="${id}"><rect width="100" height="100" rx="${radius}"/></clipPath></defs>` +
    `<g clip-path="url(#${id})"><rect width="100" height="100" fill="${tileVariants[variant].bg}"/>` +
    tileArt(variant, { small }) +
    '</g>'
  );
}
/** Full-bleed square: platforms that apply their own mask (maskable, iOS, Android). */
const squareIcon = (variant = 'violet', scale = 1.28) =>
  `<rect width="100" height="100" fill="${tileVariants[variant].bg}"/>` +
  tileArt(variant, { scale });

/** Wordmark: cap height `cap`, baseline at y. */
const word = (fill, cap, x, y) => {
  const s = cap / WORDMARK.capHeight;
  return {
    svg: `<path fill="${fill}" transform="translate(${n(x - WORDMARK.leftBearing * s)} ${n(y)}) scale(${n(s)})" d="${WORDMARK.path}"/>`,
    width: (WORDMARK.width - WORDMARK.leftBearing) * s,
  };
};

const svg = (width, height, body, title = 'Taleshelf') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(width)} ${n(height)}" width="${n(width)}" height="${n(height)}" role="img"><title>${title}</title>${body}</svg>\n`;

/** Horizontal logo: mark at 64 units, wordmark standing on the books' floor (y = 50). */
function logo(ink, lean) {
  const w = word(ink, 29, 64 + 9, 50);
  const width = 64 + 9 + w.width + 4;
  const body = mark({ ink, lean }) + w.svg;
  return { width, height: 64, body, svg: svg(width, 64, body) };
}
function stacked(ink, lean) {
  const w = word(ink, 22, 0, 0);
  const width = Math.max(w.width + 8, 96);
  const x = (width - w.width) / 2;
  const body =
    `<g transform="translate(${n((width - 64) / 2)} 0)">${mark({ ink, lean })}</g>` +
    word(ink, 22, x, 90).svg;
  return { width, height: 96, svg: svg(width, 96, body) };
}
function wordOnly(ink) {
  const w = word(ink, 29, 2, 31);
  return { width: w.width + 4, height: 38, svg: svg(w.width + 4, 38, w.svg) };
}

/* ───────────── Badges of the support and staff portals (28 grid of the former icons) ───────────── */
const badge = {
  support:
    '<circle cx="22" cy="22" r="6.4" fill="#16a36a" stroke="#fff" stroke-width="1.4"/><path d="M20.1 20.6a1.95 1.95 0 1 1 2.7 1.8c-.5.2-.8.6-.8 1.1v.3" fill="none" stroke="#fff" stroke-width="1.35" stroke-linecap="round"/><circle cx="22" cy="25.4" r=".8" fill="#fff"/>',
  staff:
    '<circle cx="22" cy="22" r="6.4" fill="#e8962e" stroke="#fff" stroke-width="1.4"/><path d="M22 18.4l2.9 1.1v2.2c0 1.9-1.2 3.3-2.9 4-1.7-.7-2.9-2.1-2.9-4v-2.2z" fill="#fff"/>',
};
const withBadge = (kind) =>
  appIcon('violet', { small: true }) + `<g transform="scale(${n(100 / 28)})">${badge[kind]}</g>`;

/* ───────────── Output helpers ───────────── */
const written = [];
function put(rel, content) {
  const path = join(root, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  written.push(rel);
}
/** Renders at (at least) the target size, so PNGs are sharp; `units` is the SVG's own width. */
const png = (source, width, height = width, units = 100) =>
  sharp(Buffer.from(source), { density: Math.min(2400, Math.ceil((72 * width) / units) + 1) })
    .resize(width, height)
    .png({ compressionLevel: 9 })
    .toBuffer();
const plain = (width, height, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${body}</svg>`;

/* ───────────── Favicons and PWA icons ───────────── */
const favicon = plain(100, 100, appIcon('violet', { small: true }));
put('apps/web/src/app/icon.svg', favicon + '\n');
put('apps/identity/themes/taleshelf/login/resources/img/favicon.svg', favicon + '\n');
put('apps/support/src/app/icon.svg', plain(100, 100, withBadge('support')) + '\n');
put('apps/staff/src/app/icon.svg', plain(100, 100, withBadge('staff')) + '\n');
put(
  'apps/support/src/app/apple-icon.png',
  await png(
    plain(100, 100, squareIcon() + `<g transform="scale(${n(100 / 28)})">${badge.support}</g>`),
    180,
  ),
);
put(
  'apps/staff/src/app/apple-icon.png',
  await png(
    plain(100, 100, squareIcon() + `<g transform="scale(${n(100 / 28)})">${badge.staff}</g>`),
    180,
  ),
);

const rounded = plain(100, 100, appIcon('violet'));
put('apps/web/public/icons/icon-192.png', await png(rounded, 192));
put('apps/web/public/icons/icon-512.png', await png(rounded, 512));
// Maskable: the mask may cut to an 80 % circle, so the art shrinks into that safe zone.
const maskable = plain(100, 100, squareIcon('violet', 1.02));
put('apps/web/public/icons/maskable-192.png', await png(maskable, 192));
put('apps/web/public/icons/maskable-512.png', await png(maskable, 512));
put('apps/web/public/icons/apple-touch-icon.png', await png(plain(100, 100, squareIcon()), 180));
// Source for `tauri icon` (desktop) and the mobile asset script.
put('apps/desktop/src-tauri/icons/source.svg', rounded + '\n');

/* ───────────── Banner of the e-mails, picture of link previews ───────────── */
/** Spines on a shelf at `floor`: [x, width, height, colour]; `lean` marks the leaning book. */
const spine = (floor, [x, w, h, fill, lean]) =>
  (lean ? `<g transform="rotate(-15 ${x} ${floor})">` : '') +
  `<rect x="${x}" y="${floor - h}" width="${w}" height="${h}" rx="2" fill="${fill}"/>` +
  `<rect x="${x}" y="${floor - h + 8}" width="${w}" height="1.6" fill="${c.night}" opacity=".45"/>` +
  (lean ? '</g>' : '');
/**
 * Head of every e-mail (packages/utils/src/mail.ts and the login server's e-mail theme): the logo
 * on the night background and a shelf of spines that runs past the right edge. It is a picture
 * because mail programs strip SVG and recolour text in dark mode. Lies under /icons/, which stays
 * reachable while the site is behind the access password. 560 units wide, rendered at 2x.
 */
{
  const [width, height, floor] = [560, 128, 99];
  // x, width, height, colour; muted tones of the covers on the sign-in page, one leaning book.
  const spines = [
    [366, 17, 52, '#2f8a63'],
    [386, 12, 43, c.inkOnDark],
    [401, 21, 60, '#2b7fab'],
    [425, 14, 48, '#a9527f'],
    [452, 15, 54, c.violetOnDark, true],
    [477, 19, 56, '#b8892a'],
    [499, 13, 45, '#3a3d4a'],
    [515, 22, 63, c.violet],
    [540, 15, 50, '#c0602f'],
  ];
  const w = word(c.inkOnDark, 20, 0, 0);
  const banner =
    `<rect width="${width}" height="${height}" fill="${c.night}"/>` +
    `<g transform="translate(29 40) scale(.72)">${mark({ ink: c.inkOnDark, lean: c.violetOnDark })}</g>` +
    `<g transform="translate(82 76)">${w.svg}</g>` +
    spines.map((book) => spine(floor, book)).join('') +
    `<rect x="348" y="${floor}" width="230" height="3.4" rx="1.7" fill="${c.inkOnDark}"/>`;
  put(
    'apps/web/public/icons/mail-banner.png',
    await sharp(await png(plain(width, height, banner), width * 2, height * 2, width))
      .png({ palette: true, compressionLevel: 9 })
      .toBuffer(),
  );
}

/**
 * Picture messengers and social networks show next to a link (SHARE_IMAGE in packages/contracts):
 * 1200 x 630, the logo inside the middle square that some of them crop to, no words to translate.
 * Lies under /icons/ like the banner, so it also loads during the closed alpha.
 */
{
  const [width, height, floor] = [600, 315, 163];
  const [green, blue, rose, gold, slate, rust] = [
    '#2f8a63',
    '#2b7fab',
    '#a9527f',
    '#b8892a',
    '#3a3d4a',
    '#c0602f',
  ];
  // Drawn at 1.55x, so the shelf is 387 units wide.
  const spines = [
    [-6, 17, 50, gold],
    [14, 21, 60, c.violet],
    [38, 13, 44, slate],
    [54, 16, 52, rust],
    [73, 12, 43, c.inkOnDark],
    [88, 19, 57, green],
    [118, 14, 47, rose],
    [135, 22, 62, blue],
    [160, 13, 45, c.inkOnDark],
    [176, 17, 53, gold],
    [207, 15, 54, c.violetOnDark, true],
    [234, 20, 58, rust],
    [257, 13, 46, slate],
    [273, 22, 63, c.violet],
    [306, 16, 51, green],
    [325, 12, 42, c.inkOnDark],
    [340, 19, 59, rose],
    [362, 14, 48, blue],
    [379, 17, 55, gold],
  ];
  const brandLogo = logo(c.inkOnDark, c.violetOnDark);
  const scale = 1.32;
  const picture =
    `<rect width="${width}" height="${height}" fill="${c.night}"/>` +
    `<g transform="translate(${n((width - brandLogo.width * scale) / 2)} 48) scale(${scale})">${brandLogo.body}</g>` +
    `<g transform="scale(1.55)">${spines.map((book) => spine(floor, book)).join('')}` +
    `<rect x="-4" y="${floor}" width="400" height="3.4" fill="${c.inkOnDark}"/></g>`;
  put(
    'apps/web/public/icons/share-preview.png',
    await sharp(await png(plain(width, height, picture), width * 2, height * 2, width))
      .flatten({ background: c.night })
      .png({ palette: true, compressionLevel: 9 })
      .toBuffer(),
  );
}

/* ───────────── Login theme macros ───────────── */
{
  const rel = 'apps/identity/themes/taleshelf/login/template.ftl';
  const ftl = readFileSync(join(root, rel), 'utf8');
  const macros = `<#-- brand:start (generated by scripts/brand-assets.mjs) -->
<#macro mark size=28>
<svg class="rl-mark" width="\${(size * 1.16)?round}" height="\${size}" viewBox="${brand.MARK_VIEWBOX}" aria-hidden="true" focusable="false">
  <path fill="currentColor" d="${MARK_INK_SMALL}"/>
  <path class="rl-mark-lean" transform="${LEAN_TRANSFORM}" d="${MARK_LEAN}"/>
</svg>
</#macro>

<#-- The books alone, as a placeholder inside illustrative posters. -->
<#macro reel size=22>
<svg class="rl-reel" width="\${size}" height="\${size}" viewBox="${brand.MARK_VIEWBOX}" aria-hidden="true" focusable="false">
  <path fill="currentColor" d="${MARK_INK_SMALL}"/>
  <path fill="currentColor" transform="${LEAN_TRANSFORM}" d="${MARK_LEAN}"/>
</svg>
</#macro>
<#-- brand:end -->`;
  const start = ftl.includes('<#-- brand:start')
    ? ftl.indexOf('<#-- brand:start')
    : ftl.indexOf('<#macro mark');
  const endMarker = ftl.includes('<#-- brand:end -->') ? '<#-- brand:end -->' : null;
  const end = endMarker
    ? ftl.indexOf(endMarker) + endMarker.length
    : ftl.indexOf('</#macro>', ftl.indexOf('<#macro reel')) + '</#macro>'.length;
  if (start < 0 || end < start)
    throw new Error('template.ftl changed shape; update brand-assets.mjs');
  put(rel, ftl.slice(0, start) + macros + ftl.slice(end));
}

/* ───────────── Media kit ───────────── */
const kit = 'apps/web/public/brand/taleshelf/';
const kitFiles = {};
async function asset(name, source, pngWidth, pngHeight) {
  put(kit + name + '.svg', source.svg);
  kitFiles[name + '.svg'] = strToU8(source.svg);
  if (pngWidth) {
    const height = pngHeight ?? Math.round((pngWidth * source.height) / source.width);
    const buffer = await png(source.svg, pngWidth, height, source.width);
    put(kit + name + '.png', buffer);
    kitFiles[name + '.png'] = new Uint8Array(buffer);
  }
}
const markAsset = (ink, lean) => ({ width: 64, height: 64, svg: svg(64, 64, mark({ ink, lean })) });
const iconAsset = (variant) => ({
  width: 100,
  height: 100,
  svg: svg(100, 100, appIcon(variant, { id: 'tile-' + variant })),
});

await asset('taleshelf-logo', logo(c.ink, c.violet), 2000);
await asset('taleshelf-logo-on-dark', logo(c.inkOnDark, c.violetOnDark), 2000);
await asset('taleshelf-logo-black', logo('#000000', '#000000'), 2000);
await asset('taleshelf-logo-white', logo('#ffffff', '#ffffff'), 2000);
await asset('taleshelf-logo-stacked', stacked(c.ink, c.violet), 1200);
await asset('taleshelf-logo-stacked-on-dark', stacked(c.inkOnDark, c.violetOnDark), 1200);
await asset('taleshelf-mark', markAsset(c.ink, c.violet), 1024);
await asset('taleshelf-mark-on-dark', markAsset(c.inkOnDark, c.violetOnDark), 1024);
await asset('taleshelf-mark-black', markAsset('#000000', '#000000'), 1024);
await asset('taleshelf-mark-white', markAsset('#ffffff', '#ffffff'), 1024);
await asset('taleshelf-wordmark', wordOnly(c.ink), 2000);
await asset('taleshelf-wordmark-white', wordOnly('#ffffff'), 2000);
await asset('taleshelf-app-icon', iconAsset('violet'), 1024);
await asset('taleshelf-app-icon-night', iconAsset('night'), 1024);
await asset('taleshelf-app-icon-paper', iconAsset('paper'), 1024);

const colorList = [
  ['Violet', c.violet, 'Accent: the leaning book, app icon, links'],
  ['Violet on dark', c.violetOnDark, 'Accent on dark backgrounds'],
  ['Pale violet', c.violetPale, 'Leaning book on the violet app icon'],
  ['Ink', c.ink, 'Books, shelf and wordmark on light backgrounds'],
  ['Paper', c.inkOnDark, 'Books, shelf and wordmark on dark backgrounds'],
  ['Night', c.night, 'Dark background'],
];
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ');
kitFiles['README.txt'] = strToU8(
  [
    'Taleshelf media kit',
    '',
    'Name: Taleshelf (one word, capital T and S).',
    'Typeface: Figtree (SIL Open Font License 1.1), wordmark at weight 760, -0.03 em tracking.',
    'Clear space: keep at least the width of the tall book (about 1/5 of the mark height) free on every side.',
    'Minimum size: mark 16 px high, logo 96 px wide.',
    'Please do not recolour, stretch, rotate, outline or add effects to the logo.',
    '',
    'Colours',
    ...colorList.map(([name, hex, use]) => `  ${name.padEnd(15)} ${hex}  rgb(${rgb(hex)})  ${use}`),
    '',
  ].join('\n'),
);
const zip = zipSync(kitFiles, { level: 9, mtime: new Date('2026-12-20T00:00:00Z') });
put(kit + 'taleshelf-media-kit.zip', zip);

console.log('Brand files written:\n  ' + written.join('\n  '));
