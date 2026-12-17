import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const config: NextConfig = {
  poweredByHeader: false,
  transpilePackages: ['@kdna/core', '@kdna/db', '@kdna/engines', '@kdna/i18n', '@kdna/payments'],
  serverExternalPackages: ['playwright-core', 'bullmq', 'ioredis', 'pg', 'nodemailer', '@aws-sdk/client-s3', '@node-rs/argon2'],
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=()' },
      ],
    }];
  },
};
export default withNextIntl(config);
