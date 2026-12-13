'use client';
import { useEffect } from 'react';
import { ExternalLink } from 'lucide-react';

/** Hands the browser over to the installed app once, with a button for browsers that ask. */
export function OpenApp({ href, label }: { href: string; label: string }) {
  useEffect(() => {
    window.location.href = href;
  }, [href]);
  return (
    <a className="button button-lg button-primary" href={href}>
      <ExternalLink size={18} /> {label}
    </a>
  );
}
