const encoder = new TextEncoder();

export async function hmacHex(key: string, message: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(message));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Six random digits with no bias towards low values. */
export function randomCode(): string {
  const limit = Math.floor(2 ** 32 / 1_000_000) * 1_000_000;
  const buffer = new Uint32Array(1);
  do crypto.getRandomValues(buffer);
  while (buffer[0]! >= limit);
  return String(buffer[0]! % 1_000_000).padStart(6, '0');
}

/** Compares two secrets without showing, by the time it takes, where they differ. */
export async function sameText(a: string, b: string): Promise<boolean> {
  const key = crypto.randomUUID();
  const [one, two] = await Promise.all([hmacHex(key, a), hmacHex(key, b)]);
  return one === two;
}
