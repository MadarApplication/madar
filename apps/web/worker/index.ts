import site from 'vinext/server/fetch-handler';

declare global {
  // Read by app/lib/server-api.ts. Pages cannot import the binding directly, because the site must
  // also build with Next.js alone (ADR-002).
  var madarApi: Fetcher | undefined;
}

interface Bindings {
  API: Fetcher;
}

/**
 * `/api` goes straight to the API Worker on the same hostname, so session cookies stay on that
 * hostname (ADR-014). Everything else is a page.
 */
export default {
  fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/')) return env.API.fetch(request);
    globalThis.madarApi = env.API;
    return site.fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Bindings>;
