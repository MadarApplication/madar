import { success } from '@madar/contracts';
import type { z } from 'zod';

/**
 * Reads public data while a page renders on the server, through the service binding, so search
 * engines and slow phones get the content in the first response. Returns null when it is missing
 * or the API is down; the page decides what to show. Never use it for a signed-in person's data.
 */
export async function readPublic<T extends z.ZodType>(
  path: string,
  schema: T,
): Promise<z.output<T> | null> {
  return askPublic(path, schema).catch(() => null);
}

/**
 * The same, where "there is no such thing" and "we could not ask" must not look alike: null is
 * only the first, and an outage is thrown, so that no search engine drops a page because of it.
 */
export async function askPublic<T extends z.ZodType>(
  path: string,
  schema: T,
): Promise<z.output<T> | null> {
  // The API checks the hostname, so the address must be the public one even inside the binding.
  const response = await (globalThis.madarApi ?? globalThis).fetch(
    `${process.env.PUBLIC_BASE_URL}/api/v1${path}`,
    { signal: AbortSignal.timeout(5000) },
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`The API answered ${response.status}`);
  const parsed = success(schema).parse(await response.json());
  return (parsed as { data: z.output<T> }).data;
}
