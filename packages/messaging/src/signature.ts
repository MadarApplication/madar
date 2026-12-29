type Bytes = Uint8Array<ArrayBuffer>;
const encoder = new TextEncoder();

/** `verify` of Web Crypto compares in constant time. */
export async function hmacMatches(key: Uint8Array, signature: Uint8Array, signed: Uint8Array) {
  const algorithm = { name: 'HMAC', hash: 'SHA-256' };
  const imported = await crypto.subtle.importKey('raw', key as Bytes, algorithm, false, ['verify']);
  return crypto.subtle.verify('HMAC', imported, signature, signed);
}

export const fromBase64 = (text: string) => {
  try {
    return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
  } catch {
    return new Uint8Array();
  }
};

export const fromHex = (text: string) =>
  /^([0-9a-f]{2})+$/i.test(text)
    ? Uint8Array.from(text.match(/../g)!, (pair) => parseInt(pair, 16))
    : new Uint8Array();

export const utf8 = (text: string) => encoder.encode(text);

export async function fingerprint(body: Uint8Array) {
  const hash = await crypto.subtle.digest('SHA-256', body);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function readJson(body: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(body));
  } catch {
    return null;
  }
}
