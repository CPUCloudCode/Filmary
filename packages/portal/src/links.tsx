'use client';
import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import { createContext, useContext, type AnchorHTMLAttributes, type ReactNode } from 'react';

/**
 * Which Next.js application renders the portal component. Links inside the same
 * application navigate client-side; everything else becomes an absolute link.
 */
export type PortalApp = 'support' | 'staff' | 'web';
interface PortalOrigins {
  appOrigin: string;
  supportOrigin: string;
  app?: PortalApp;
}
export const PortalLinksContext = createContext<PortalOrigins>({
  appOrigin: '',
  supportOrigin: '',
  app: 'web',
});
export function PortalLinksProvider({
  appOrigin,
  supportOrigin,
  app = 'web',
  children,
}: {
  appOrigin: string;
  supportOrigin: string;
  app?: PortalApp;
  children: ReactNode;
}) {
  return (
    <PortalLinksContext.Provider value={{ appOrigin, supportOrigin, app }}>
      {children}
    </PortalLinksContext.Provider>
  );
}
export function usePortalLinks() {
  return useContext(PortalLinksContext);
}

/**
 * Canonical portal paths: `/support/...` is the public support site, `/staff/...` the
 * staff panel, `/api/...` the current origin's BFF, everything else the Taleshelf app.
 */
export function portalHref(href: string, origins: { appOrigin: string; supportOrigin: string }) {
  if (!href.startsWith('/') || href.startsWith('//') || href.startsWith('/api/')) return href;
  if (/^\/support(?:[/?#]|$)/.test(href)) return origins.supportOrigin + (href.slice(8) || '/');
  if (/^\/(?:staff|roadmap|changelog|tickets|ideas|report)(?:[/?#]|$)/.test(href))
    return origins.supportOrigin + href;
  return origins.appOrigin + href;
}
/** Path inside the current Next.js app (after its basePath), or null when it lives elsewhere. */
export function localHref(href: string, app: PortalApp | undefined): string | null {
  if (app === 'support' && /^\/support(?:[/?#]|$)/.test(href)) {
    const rest = href.slice(8);
    return rest.startsWith('/') ? rest : '/' + rest;
  }
  if (app === 'staff' && /^\/staff(?:[/?#]|$)/.test(href)) {
    const rest = href.slice(6);
    return rest.startsWith('/') ? rest : '/' + rest;
  }
  return null;
}
export function PortalLink({
  href = '',
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href?: string }) {
  const origins = usePortalLinks();
  const local = localHref(href, origins.app);
  if (local !== null && !props.target) return <NextLink {...props} href={local} />;
  return <a {...props} href={portalHref(href, origins)} />;
}
/** Absolute URL for an image path served by the Taleshelf app (avatars, banners). */
export function useAppAsset(path: string | null | undefined) {
  const { appOrigin } = usePortalLinks();
  if (!path) return null;
  return path.startsWith('/') && !path.startsWith('//') ? appOrigin + path : path;
}
/** Programmatic navigation with the same rules as PortalLink. */
export function usePortalNavigate() {
  const router = useRouter();
  const origins = usePortalLinks();
  return (href: string) => {
    const local = localHref(href, origins.app);
    if (local !== null) router.push(local);
    else window.location.assign(portalHref(href, origins));
  };
}
