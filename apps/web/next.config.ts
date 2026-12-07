import type { NextConfig } from 'next';
const config: NextConfig = {
  output: 'standalone',
  transpilePackages: ['@filmary/ui', '@filmary/contracts', '@filmary/portal'],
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
          // Bios link external https images and videos by URL (never uploaded); they cannot
          // run scripts. Scripts, frames and connections stay limited as before.
          {
            key: 'Content-Security-Policy',
            value:
              "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; media-src 'self' https:; font-src 'self'; frame-src https://www.youtube-nocookie.com; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
          },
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
