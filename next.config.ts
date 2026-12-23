import type { NextConfig } from 'next';

const isDev = process.env.NODE_ENV === 'development';

const contentSecurityPolicy = [
  "default-src 'self'",
  // 'unsafe-inline': Next.js puts its data in inline scripts and the theme script runs before paint.
  // A nonce would need its own code on every response, for an app that only its owner can open.
  // 'unsafe-eval': only React's development build uses it.
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  // 'unsafe-inline': the charts and the toasts set styles from JavaScript.
  "style-src 'self' 'unsafe-inline'",
  // Avatars and thumbnails come from the CDNs of the networks, whose hosts change.
  "img-src 'self' data: https:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const nextConfig: NextConfig = {
  // No `cacheComponents`: OpenNext does not support it, and on Workers the pages answer 500.
  // https://github.com/opennextjs/opennextjs-cloudflare/pull/1318
  headers: async () => [
    {
      source: '/:path*',
      headers: [
        { key: 'Content-Security-Policy', value: contentSecurityPolicy },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
      ],
    },
  ],
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default nextConfig;
