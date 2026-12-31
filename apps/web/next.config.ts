import type { NextConfig } from 'next';

const apiOrigin = process.env.API_URL?.replace(/\/$/, '');

const nextConfig: NextConfig = {
  transpilePackages: ['@flowbooks/shared'],
  // Must stay external. Bundling this package into the Next server uses the
  // react-server build, whose internals the PDF reconciler cannot read, and
  // every invoice PDF then 500s. The browser still bundles it for offline PDFs.
  serverExternalPackages: ['@react-pdf/renderer'],
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.alias = {
        ...(config.resolve.alias ?? {}),
        canvas: false,
        encoding: false,
      };
    }
    return config;
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '10mb',
    },
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '**' },
    ],
  },
  // Retired invoice designs are no longer offered in the dashboard.
  // Preserve invoice IDs and query parameters when opening old bookmarks.
  async redirects() {
    return [2, 3, 6, 7].map((version) => ({
      source: `/invoices-v${version}/:path*`,
      destination: '/invoices/:path*',
      permanent: false,
    }));
  },
  async rewrites() {
    if (!apiOrigin) return [];
    return [
      {
        // The partner portal is rendered by a dynamic Next route, before the API proxy.
        source: '/api/v1/:path((?!partner-shipments/).*)',
        destination: `${apiOrigin}/api/v1/:path*`,
      },
    ];
  },
  async headers() {
    return [
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
      {
        source: '/sw-core.js',
        headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }],
      },
      {
        source: '/manifest.webmanifest',
        headers: [{ key: 'Content-Type', value: 'application/manifest+json' }],
      },
      {
        source: '/simple.webmanifest',
        headers: [{ key: 'Content-Type', value: 'application/manifest+json' }],
      },
    ];
  },
};

export default nextConfig;