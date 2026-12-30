const path = require('path');

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Keep the secure session cookie on the UI origin, including on mobile.
  experimental: { proxyClientMaxBodySize: '22mb' },
  async rewrites() {
    const target = process.env.API_PROXY_TARGET;
    if (!target) return [];
    return [
      { source: '/api/v1/:path*', destination: target + '/api/v1/:path*' },
      { source: '/health', destination: target + '/health' },
    ];
  },
  turbopack: {
    root: path.join(__dirname, '../..'),
  },
};

module.exports = nextConfig;
