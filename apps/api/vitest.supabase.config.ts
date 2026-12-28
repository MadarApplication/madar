import { defineConfig } from 'vitest/config';

/** Needs a running local Supabase: see README. Kept apart from `pnpm test`, which needs nothing. */
export default defineConfig({
  test: { include: ['test-supabase/**/*.test.ts'], testTimeout: 60_000 },
});
