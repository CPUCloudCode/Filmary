'use client';
import { useQuery } from '@tanstack/react-query';
import {
  socialNetworks,
  type SocialLinks as Links,
  type SocialNetwork,
} from '@taleshelf/contracts';
import { api } from '@taleshelf/ui/api';
import { useI18n } from '../../i18n';
import { socialIcons } from './social-icons';

/** Brand names stay as the networks write them, in every language. */
const networkNames: Record<SocialNetwork, string> = {
  discord: 'Discord',
  github: 'GitHub',
  reddit: 'Reddit',
  bluesky: 'Bluesky',
  mastodon: 'Mastodon',
  instagram: 'Instagram',
  youtube: 'YouTube',
};

/** Icon links to the instance's public profiles; renders nothing until one is configured. */
export function SocialLinks() {
  const { t } = useI18n();
  const query = useQuery({
    queryKey: ['site', 'social'],
    queryFn: () => api<Links>('/site/social'),
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
  const links = socialNetworks.flatMap((network) => {
    const href = query.data?.[network];
    return href ? [{ network, href }] : [];
  });
  if (!links.length) return null;
  return (
    <ul className="footer-social" aria-label={t('footer.social')}>
      {links.map(({ network, href }) => (
        <li key={network}>
          <a
            href={href}
            target="_blank"
            // rel="me" lets Mastodon verify the profile link back to this site.
            rel={network === 'mastodon' ? 'me noreferrer' : 'noreferrer'}
            aria-label={t('footer.socialLink', { network: networkNames[network] })}
            title={networkNames[network]}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
              <path fill="currentColor" d={socialIcons[network]} />
            </svg>
          </a>
        </li>
      ))}
    </ul>
  );
}
