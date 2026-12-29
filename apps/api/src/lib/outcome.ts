import { isErrorCode } from '@madar/contracts';
import type { Context } from 'hono';
import type { AppContext } from '../context';
import { ApiError } from './api-error';
import { requireSession } from './session-cookies';

export type Outcome<T> = ({ ok: true } & T) | { ok: false; code: string };

/** Database commands return refusals instead of raising them, so that the refusal is audited. */
export function expectOk<T>(result: Outcome<T>): { ok: true } & T {
  if (result.ok) return result;
  if (isErrorCode(result.code)) throw new ApiError(result.code);
  throw new Error(`The database returned an unknown refusal: ${result.code}`);
}

/** Runs a command as the signed-in person. The database checks permission and the second factor. */
export async function runAsUser<T>(
  c: Context<AppContext>,
  fn: string,
  args?: Record<string, unknown>,
) {
  const { accessToken } = requireSession(c);
  return expectOk(await c.var.db.asUser<Outcome<T>>(accessToken, fn, args));
}
