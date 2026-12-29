import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      // Every file builds a database from all migrations, which takes long on a busy computer.
      {
        test: {
          name: 'node',
          include: ['test/**/*.test.ts'],
          hookTimeout: 60_000,
          testTimeout: 30_000,
        },
      },
      {
        plugins: [
          cloudflareTest({
            wrangler: { configPath: './wrangler.worker.jsonc' },
            miniflare: { bindings: { SUPABASE_SECRET_KEY: 'test' } },
          }),
        ],
        test: { name: 'worker', include: ['test-worker/**/*.test.ts'] },
      },
      {
        plugins: [
          cloudflareTest({
            wrangler: { configPath: './wrangler.jsonc' },
            miniflare: {
              bindings: {
                SUPABASE_PUBLISHABLE_KEY: 'test',
                SUPABASE_SECRET_KEY: 'test',
                OTP_HMAC_KEY: 'test-key-that-is-long-enough-to-pass-validation',
              },
            },
          }),
        ],
        test: { name: 'workerd', include: ['test-workerd/**/*.test.ts'] },
      },
    ],
  },
});
