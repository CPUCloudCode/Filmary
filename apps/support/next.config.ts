import type { NextConfig } from 'next';
// Avatars are served by the Filmary app; in production its HTTPS origin is covered by https:.
const appImages = new URL(process.env.APP_ORIGIN ?? 'http://localhost:4180').origin;
const config: NextConfig = {
  output: 'standalone',
  transpilePackages: ['@filmary/contracts', '@filmary/portal', '@filmary/ui'],
  poweredByHeader: false,
  async redirects() {
    return [
      { source: '/support', destination: '/', permanent: false },
      { source: '/support/:path*', destination: '/:path*', permanent: false },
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
