import { cloudflare } from '@cloudflare/vite-plugin';
import vinext from 'vinext';
import { defineConfig } from 'vite';

export default defineConfig({
  server: { host: '127.0.0.1', strictPort: true, allowedHosts: ['staff.localhost'] },
  plugins: [
    vinext(),
    cloudflare({
      viteEnvironment: { name: 'rsc', childEnvironments: ['ssr'] },
      // Runs the API beside the site, so `/api` works in development without a second terminal.
      auxiliaryWorkers: [{ configPath: '../api/wrangler.jsonc' }],
    }),
  ],
});
