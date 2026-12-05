import type { NextConfig } from 'next';
// Avatars are served by the Filmary app; in production its HTTPS origin is covered by https:.
const appImages = new URL(process.env.APP_ORIGIN ?? 'http://localhost:4180').origin;
const config: NextConfig = {
  basePath: '/staff',
  output: 'standalone',
  transpilePackages: ['@filmary/contracts', '@filmary/portal', '@filmary/ui'],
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
          {
            key: 'Content-Security-Policy',
            value:
              "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' " +
              appImages +
              " https: data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
          },
        ],
      },
    ];
  },
};
export default config;
