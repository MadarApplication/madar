import { OpenAPIHono } from '@hono/zod-openapi';
import { errorBody, success } from '@madar/contracts';
import type { Context } from 'hono';
import type { z } from 'zod';
import type { AppContext } from '../context';
import { ApiError } from './api-error';

export const createRouter = () =>
  new OpenAPIHono<AppContext>({
    defaultHook: (result) => {
      if (result.success) return;
      const fields: Record<string, string> = {};
      for (const issue of result.error.issues) {
        fields[issue.path.join('.') || 'body'] ??= issue.message;
      }
      throw new ApiError('VALIDATION_FAILED', fields);
    },
  });

export const jsonBody = <T extends z.ZodType>(schema: T) => ({
  body: { required: true, content: { 'application/json': { schema } } },
});

export const responses = <T extends z.ZodType>(schema: T, description: string) => ({
  200: { description, content: { 'application/json': { schema: success(schema) } } },
  default: { description: 'Error', content: { 'application/json': { schema: errorBody } } },
});

/**
 * Sends only what the response schema lists. A new database column therefore stays private until
 * someone adds it to the contract on purpose.
 */
export function reply<T extends z.ZodType>(c: Context<AppContext>, schema: T, data: z.input<T>) {
  return c.json({ data: schema.parse(data), meta: { requestId: c.var.requestId } }, 200);
}
