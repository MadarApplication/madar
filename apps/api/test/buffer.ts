/** The types of Cloudflare Workers turn Node's `Buffer` into `any`. This gives its real type back. */
export const { Buffer } = globalThis as unknown as { Buffer: BufferConstructor };
