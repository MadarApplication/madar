import { isErrorCode } from '@madar/contracts';
import { ApiError } from './api-error';

export type Outcome<T> = ({ ok: true } & T) | { ok: false; code: string };

/** Database commands return refusals instead of raising them, so that the refusal is audited. */
export function expectOk<T>(result: Outcome<T>): { ok: true } & T {
  if (result.ok) return result;
  if (isErrorCode(result.code)) throw new ApiError(result.code);
  throw new Error(`The database returned an unknown refusal: ${result.code}`);
}
