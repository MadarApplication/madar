'use client';
import { Button, Notice } from '@madar/ui';
import type { ReactNode } from 'react';
import type { FieldValues, Path, Resolver } from 'react-hook-form';
import type { z } from 'zod';
import { useFailureText, useWords } from '../i18n/words';
import { ApiFailure } from '../lib/api';

export function Failure({ error }: { error: Error | null }) {
  const failureText = useFailureText();
  return error && <Notice tone="danger" title={failureText(error)} />;
}
const isStale = (error: Error | null) =>
  error instanceof ApiFailure && error.code === 'STALE_VERSION';

/** Someone else saved first: the only way on is to look at what they changed. */
export function SaveButton({
  error,
  pending,
  onStale,
  children,
}: {
  error: Error | null;
  pending: boolean;
  onStale: () => unknown;
  children: ReactNode;
}) {
  const words = useWords().staff;
  return isStale(error) ? (
    <Button onClick={() => onStale()}>{words.reload}</Button>
  ) : (
    <Button type="submit" variant="primary" loading={pending}>
      {children}
    </Button>
  );
}

/**
 * For a form whose fields are texts and whose request holds numbers and nulls. The contract checks
 * the request, and its messages return to the fields. `field` renames a path where the two differ.
 */
export function requestResolver<Draft extends FieldValues, Schema extends z.ZodType>(
  schema: Schema,
  request: (draft: Draft) => unknown,
  field: (path: string, draft: Draft) => string = (path) => path,
): Resolver<Draft, unknown, z.output<Schema>> {
  return (draft) => {
    const result = schema.safeParse(request(draft));
    if (result.success) return { values: result.data, errors: {} };
    const errors: Record<string, unknown> = {};
    for (const issue of result.error.issues) {
      const steps = field(issue.path.join('.'), draft).split('.') as Path<Draft>[];
      let place = errors;
      for (const step of steps.slice(0, -1)) {
        place = (place[step] ??= {}) as Record<string, unknown>;
      }
      place[steps.at(-1)!] ??= { type: 'invalid', message: issue.message };
    }
    return { values: {}, errors: errors as never };
  };
}
