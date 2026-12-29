export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** Null when no complete answer came, for whatever reason. */
export async function post(
  fetcher: Fetch,
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<{ status: number; json: unknown } | null> {
  try {
    const response = await fetcher(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const text = await response.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      // A proxy on the way answered instead of the provider.
    }
    return { status: response.status, json };
  } catch {
    return null;
  }
}
