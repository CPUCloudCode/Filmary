/**
 * Readable page addresses such as `/media/5923f600-death-of-a-unicorn`: the first eight hex digits
 * of the id plus a slug of the title. The slug is decoration and only decides between the (very
 * rare) ids sharing a prefix; full ids keep working everywhere.
 */
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const refPattern = /^([0-9a-f]{8})(?:-([a-z0-9-]{0,80}))?$/;

/** Lower-case ASCII words joined by dashes ("Amélie" → "amelie"); empty for non-Latin titles. */
export function slugify(text: string, max = 60) {
  const slug = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/æ/gi, 'ae')
    .replace(/ø/gi, 'o')
    .replace(/&/g, ' and ')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    // The line above leaves at most one dash at either end; plain trims keep this linear.
    .replace(/^-/, '')
    .replace(/-$/, '');
  return slug.length <= max
    ? slug
    : slug.slice(0, max).replace(/-[^-]*$/, '') || slug.slice(0, max);
}
/** `5923f600-death-of-a-unicorn` for an id and a title. */
export function pageRef(id: string, title: string | null | undefined) {
  const slug = slugify(title ?? '');
  return id.slice(0, 8).toLowerCase() + (slug ? '-' + slug : '');
}
export type ParsedRef = { id: string } | { prefix: string; slug: string };
/** A full id, a readable reference, or null for anything else. */
export function parseRef(value: string): ParsedRef | null {
  let text: string;
  try {
    text = decodeURIComponent(value).trim();
  } catch {
    return null;
  }
  if (uuidPattern.test(text)) return { id: text.toLowerCase() };
  const match = refPattern.exec(text.toLowerCase());
  return match ? { prefix: match[1]!, slug: match[2] ?? '' } : null;
}
/** Smallest and largest id starting with the prefix (ids compare like their hex text). */
export function refRange(prefix: string) {
  return {
    gte: prefix + '-0000-0000-0000-000000000000',
    lte: prefix + '-ffff-ffff-ffff-ffffffffffff',
  };
}
