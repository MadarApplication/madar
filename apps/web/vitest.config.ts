import { defineConfig } from 'vitest/config';

/** Plain functions only. Without this file the tests would load the whole site's build setup. */
export default defineConfig({ test: { dir: 'test' } });
