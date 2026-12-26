/** Pure URL and size rules for bios; shared by the renderer and the tests. */
export function safeUrl(value: string, protocols: string[] = ['https:', 'http:']) {
  try {
    const url = new URL(value.trim());
    return protocols.includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}
/** Images and videos: https only, so pages never mix in insecure content. */
export const imageUrl = (value: string) => safeUrl(value, ['https:']);

/**
 * The host of an image or video that has to wait for a click because loading it shows the reader's
 * IP address to a server Taleshelf does not already use on its pages; null for the others. TMDB's
 * images are on nearly every page, so asking for them here would protect nobody.
 */
export function externalHost(url: string, ownHost: string) {
  const { host } = new URL(url);
  return host === ownHost || host === 'image.tmdb.org' ? null : host;
}

/** Width as px (≤ 1200) or percent (≤ 100); anything else is ignored. */
export function size(value: string | undefined): string | undefined {
  const match = /^(\d{1,4})(%|px)?$/.exec((value ?? '').trim());
  if (!match) return undefined;
  const number = Number(match[1]);
  if (!number) return undefined;
  return match[2] === '%' ? Math.min(100, number) + '%' : Math.min(1200, number) + 'px';
}

/** YouTube video id from a watch, short, embed or youtu.be link (or a bare id). */
export function youtubeId(value: string) {
  const raw = value.trim();
  if (/^[\w-]{11}$/.test(raw)) return raw;
  const url = safeUrl(raw, ['https:', 'http:']);
  if (!url) return null;
  const parsed = new URL(url);
  const host = parsed.hostname.replace(/^(www\.|m\.|music\.)/, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = parsed.pathname.slice(1).split('/')[0] ?? null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id =
      parsed.searchParams.get('v') ??
      /^\/(?:shorts|embed|live)\/([\w-]{11})/.exec(parsed.pathname)?.[1] ??
      null;
  }
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

/**
 * A link that shows an image or GIF on its own: a direct https image file, or a Giphy page,
 * which is turned into its GIF file. Anything else (e.g. other web pages) stays a plain link.
 */
export function directImage(value: string) {
  const url = imageUrl(value);
  if (!url) return null;
  const parsed = new URL(url);
  const host = parsed.hostname.replace(/^www\./, '');
  if (host === 'giphy.com') {
    const id = /^\/(?:gifs|stickers)\/(?:[\w-]*-)?([A-Za-z0-9]{6,})\/?$/.exec(parsed.pathname)?.[1];
    return id ? 'https://media.giphy.com/media/' + id + '/giphy.gif' : null;
  }
  return /\.(gif|png|jpe?g|webp|avif)$/i.test(parsed.pathname) ? url : null;
}
