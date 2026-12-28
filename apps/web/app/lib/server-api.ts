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
  try {
    // The API checks the hostname, so the address must be the public one even inside the binding.
    const response = await (globalThis.madarApi ?? globalThis).fetch(
      `${process.env.PUBLIC_BASE_URL}/api/v1${path}`,
      { signal: AbortSignal.timeout(5000) },
    );
    if (!response.ok) return null;
    const parsed = success(schema).safeParse(await response.json());
    return parsed.success ? (parsed.data as { data: z.output<T> }).data : null;
  } catch {
    return null;
  }
}
