'use client';
import { type Content, content } from '@madar/contracts';
import { DateText, EmptyState, ErrorState, Skeleton } from '@madar/ui';
import { useQuery } from '@tanstack/react-query';
import { useFailureText } from '../i18n/words';
import { api, type ApiFailure } from '../lib/api';

export function LegalBody({ text }: { text: Content }) {
  return (
    <>
      <p className="pb-4 text-caption text-muted">
        نسخة <span className="tabular">{text.versionNo}</span>، اتنشرت{' '}
        <DateText value={text.publishedAt} />
      </p>
      <div className="max-w-prose whitespace-pre-line">{text.body}</div>
    </>
  );
}

/** Loads the text in the browser. Used only when the server could not, so the visitor can retry. */
export function LegalText({ kind }: { kind: 'privacy' | 'terms' }) {
  const failureText = useFailureText();
  const text = useQuery({
    queryKey: ['content', kind],
    queryFn: () => api('GET', `/content/${kind}/current`, content),
  });
  if (text.isPending) {
    return (
      <div className="flex flex-col gap-3">
        {[1, 2, 3, 4].map((n) => (
          <Skeleton key={n} className="h-5" />
        ))}
      </div>
    );
  }
  if (text.error) {
    const failure = text.error as ApiFailure;
    if (failure.code === 'NOT_FOUND') {
      return <EmptyState title="النص لسه مااتنشرش">هيظهر هنا بعد مراجعة المحامي.</EmptyState>;
    }
    return (
      <ErrorState
        message={failureText(failure)}
        requestId={failure.requestId}
        onRetry={() => void text.refetch()}
      />
    );
  }
  return <LegalBody text={text.data} />;
}
