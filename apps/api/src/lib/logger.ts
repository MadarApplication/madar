const HIDDEN_KEYS = /phone|name|code|token|secret|key|cookie|authorization|password|body/i;
const PHONE = /\+?\d{10,15}/g;

function redact(value: unknown, key = ''): unknown {
  if (value === null || value === undefined) return value;
  // Error codes are safe and useful; login codes are not.
  if (HIDDEN_KEYS.test(key) && key !== 'errorCode') return '[hidden]';
  if (value instanceof Error) return redact(`${value.name}: ${value.message}`);
  if (typeof value === 'string') return value.replace(PHONE, '[number]');
  if (Array.isArray(value)) return value.map((v) => redact(v));
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v, k)]));
  }
  return value;
}

export type Level = 'info' | 'warn' | 'error';
export type Log = (level: Level, event: string, fields?: Record<string, unknown>) => void;

/** One JSON line per event, with personal data and secrets removed (T-22). */
export const createLogger =
  (write: (level: Level, line: string) => void): Log =>
  (level, event, fields = {}) =>
    write(level, JSON.stringify({ level, event, ...(redact(fields) as object) }));
