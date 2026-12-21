import type { NextConfig } from 'next';
const config: NextConfig = {
  output: 'standalone',
  transpilePackages: ['@taleshelf/contracts', '@taleshelf/portal', '@taleshelf/ui'],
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
        ],
      },
    ];
  },
};
export default config;
