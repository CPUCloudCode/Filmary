import { redirect } from 'next/navigation';
export function supportRedirect(
  path: string,
  query?: Record<string, string | string[] | undefined>,
): never {
  const url = new URL(path, process.env.SUPPORT_ORIGIN ?? 'http://localhost:4185');
  for (const [key, value] of Object.entries(query ?? {})) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value])
      url.searchParams.append(key, item);
  }
  redirect(url.href);
}
