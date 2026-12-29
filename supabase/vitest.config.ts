import { defineConfig } from 'vitest/config';

// Every file builds a database from all migrations, which takes long on a busy computer.
export default defineConfig({ test: { hookTimeout: 60_000 } });
