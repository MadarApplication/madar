import { type ErrorCode, errorBody, isErrorCode, success } from '@madar/contracts';
import type { z } from 'zod';

export type FailureCode = ErrorCode | 'OFFLINE';

export class ApiFailure extends Error {
  override readonly name = 'ApiFailure';
  constructor(
    /** Screens choose their words by it, in the language of the page. */
    readonly code: FailureCode,
    readonly fields: Record<string, string> = {},
    readonly requestId?: string,
  ) {
    super(code);
  }
  get isTemporary() {
    return ['OFFLINE', 'UNAVAILABLE', 'INTERNAL'].includes(this.code);
  }
}

async function send(
  method: string,
  path: string,
  body?: unknown,
  headers?: Record<string, string>,
): Promise<Response> {
  try {
    return await fetch(`/api/v1${path}`, {
      method,
      headers: {
        'x-madar-client': 'web',
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...headers,
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiFailure('OFFLINE');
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
  if (!parsed.success) return new ApiFailure('INTERNAL');
  const { code, fields, requestId } = parsed.data.error;
  return new ApiFailure(isErrorCode(code) ? code : 'INTERNAL', fields, requestId);
}

/** Calls the API and checks the answer against its contract. Throws only `ApiFailure`. */
export async function api<T extends z.ZodType>(
  method: 'GET' | 'POST' | 'PATCH' | 'PUT',
  path: string,
  schema: T,
  body?: unknown,
  headers?: Record<string, string>,
): Promise<z.output<T>> {
  let response = await send(method, path, body, headers);
  if (await renewSession(response)) response = await send(method, path, body, headers);
  return readAnswer(response, schema);
}

/** True when the session had only run out and works again, so that the same call can be repeated. */
export async function renewSession(response: Response): Promise<boolean> {
  if (response.status !== 401) return false;
  const failure = await toFailure(response);
  if (failure.code !== 'SESSION_EXPIRED' || !(await refreshSession())) throw failure;
  return true;
}

export async function readAnswer<T extends z.ZodType>(
  response: Response,
  schema: T,
): Promise<z.output<T>> {
  if (!response.ok) throw await toFailure(response);
  const parsed = success(schema).safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new ApiFailure('INTERNAL');
  return (parsed.data as { data: z.output<T> }).data;
}
