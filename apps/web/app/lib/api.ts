import { type ErrorCode, errorBody, isErrorCode, success } from '@madar/contracts';
import type { z } from 'zod';

type FailureCode = ErrorCode | 'OFFLINE';

export class ApiFailure extends Error {
  override readonly name = 'ApiFailure';
  constructor(
    readonly code: FailureCode,
    message: string,
    readonly fields: Record<string, string> = {},
    readonly requestId?: string,
  ) {
    super(message);
  }
  get isTemporary() {
    return ['OFFLINE', 'UNAVAILABLE', 'INTERNAL'].includes(this.code);
  }
}

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  try {
    return await fetch(`/api/v1${path}`, {
      method,
      headers: {
        'x-madar-client': 'web',
        ...(body !== undefined && { 'content-type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiFailure('OFFLINE', 'مفيش اتصال بالإنترنت. راجع الشبكة وجرّب تاني');
  }
}

let refreshing: Promise<boolean> | undefined;
/** One renewal at a time. Each refresh token works once, so parallel renewals would log out. */
function refreshSession(): Promise<boolean> {
  refreshing ??= send('POST', '/session/refresh')
    .then((r) => r.ok)
    .finally(() => (refreshing = undefined));
  return refreshing;
}

async function toFailure(response: Response): Promise<ApiFailure> {
  const parsed = errorBody.safeParse(await response.json().catch(() => null));
  if (!parsed.success) return new ApiFailure('INTERNAL', 'حصلت مشكلة عندنا، جرّب تاني');
  const { code, message, fields, requestId } = parsed.data.error;
  return new ApiFailure(isErrorCode(code) ? code : 'INTERNAL', message, fields, requestId);
}

/** Calls the API and checks the answer against its contract. Throws only `ApiFailure`. */
export async function api<T extends z.ZodType>(
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  schema: T,
  body?: unknown,
): Promise<z.output<T>> {
  let response = await send(method, path, body);
  if (response.status === 401) {
    const failure = await toFailure(response);
    if (failure.code !== 'SESSION_EXPIRED' || !(await refreshSession())) throw failure;
    response = await send(method, path, body);
  }
  if (!response.ok) throw await toFailure(response);
  const parsed = success(schema).safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new ApiFailure('INTERNAL', 'حصلت مشكلة عندنا، جرّب تاني');
  return (parsed.data as { data: z.output<T> }).data;
}
