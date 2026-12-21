import type { NextConfig } from 'next';
const config: NextConfig = {
  basePath: '/staff',
  output: 'standalone',
  transpilePackages: ['@taleshelf/contracts', '@taleshelf/portal', '@taleshelf/ui'],
  poweredByHeader: false,
  // Earlier versions addressed areas with query parameters (/staff?area=team&ticket=…).
  async redirects() {
    const query = (key: string, value = '(?<id>[0-9a-f-]{36})') => [
      { type: 'query' as const, key, value },
    ];
    return [
      { source: '/', has: query('ticket'), destination: '/tickets/:id', permanent: false },
      { source: '/', has: query('idea'), destination: '/ideas/:id', permanent: false },
      { source: '/', has: query('area', 'faqs'), destination: '/faq', permanent: false },
      {
        source: '/',
        has: query('area', '(?<area>tickets|reports|ideas|roadmap|team|audit)'),
        destination: '/:area',
        permanent: false,
      },
    ];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};
export default config;
