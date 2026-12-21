import type { NextConfig } from 'next';
const config: NextConfig = {
  output: 'standalone',
  transpilePackages: ['@taleshelf/ui', '@taleshelf/contracts', '@taleshelf/portal'],
  poweredByHeader: false,
  async rewrites() {
    return process.env.API_INTERNAL_URL
      ? [
          { source: '/api/:path*', destination: process.env.API_INTERNAL_URL + '/api/:path*' },
          {
            source: '/.well-known/oauth-authorization-server',
            destination: process.env.API_INTERNAL_URL + '/.well-known/oauth-authorization-server',
          },
        ]
      : [];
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
      {
        source: '/oauth/:path*',
        headers: [
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
    ];
  },
};
export default config;
