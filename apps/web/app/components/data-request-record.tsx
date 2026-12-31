'use client';
import {
  ERASED_COUNTS,
  KEPT_COUNTS,
  type privacyDecision,
  privacyView,
  type PrivacyView,
} from '@madar/contracts';
import {
  Button,
  DateText,
  Dialog,
  ErrorState,
  KeyValues,
  Loading,
  Ltr,
  Notice,
  PageBody,
  PageHeader,
  Panel,
  Skeleton,
  StatusTag,
  TextAreaField,
} from '@madar/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { z } from 'zod';
import { useFailureText, useWords } from '../i18n/words';
import { api, ApiFailure } from '../lib/api';
import { PRIVACY_TONES } from './data-request-list';
import { Failure } from './form-parts';

const done = z.object({ done: z.literal(true) });

export function DataRequestRecord({ id }: { id: string }) {
  const failureText = useFailureText();
  const { data, error, refetch } = useQuery({
    queryKey: ['data-request', id],
    queryFn: () => api('GET', `/privacy-requests/${id}`, privacyView),
  });
  if (error instanceof ApiFailure && !data) {
    return (
      <PageBody>
        <Panel>
          <ErrorState
            message={failureText(error)}
            requestId={error.requestId}
            onRetry={() => void refetch()}
          />
        </Panel>
      </PageBody>
    );
  }
  if (!data) {
    return (
      <PageBody>
        <Loading>
          <Skeleton className="h-60" />
        </Loading>
      </PageBody>
    );
  }
  return <Record record={data} />;
}

function Record({ record: r }: { record: PrivacyView }) {
  const { dataRequests: words } = useWords();
  const preview = r.preview;
  return (
    <PageBody>
      <PageHeader
        title={r.name ?? (r.state === 'erased' ? words.noName : words.unnamed)}
        description={r.refNo}
        actions={<StatusTag tone={PRIVACY_TONES[r.state]}>{words.states[r.state]}</StatusTag>}
      />
      <div className="flex min-w-0 flex-col gap-4">
        <Panel>
          <div className="py-2">
            <KeyValues
              items={[
                ...(r.phone
                  ? [{ label: words.phone, value: <Ltr>{r.phone.replace('+20', '0')}</Ltr> }]
                  : []),
                { label: words.requestedAt, value: <DateText value={r.requestedAt} as="date" /> },
                ...(r.decision
                  ? [
                      { label: words.by, value: r.decision.by },
                      { label: words.at, value: <DateText value={r.decision.at} as="time" /> },
                      ...(r.decision.reason
                        ? [{ label: words.reason, value: r.decision.reason }]
                        : []),
                    ]
                  : []),
              ]}
            />
          </div>
        </Panel>
        {r.blockers.length > 0 && (
          <Notice tone="warning" title={words.blocked}>
            <ul className="list-disc ps-5">
              {r.blockers.map((code) => (
                <li key={code}>{words.blockers[code]}</li>
              ))}
            </ul>
          </Notice>
        )}
        {preview && (
          <>
            <Panel title={words.erased}>
              <p className="pb-2 text-caption text-muted">{words.erasedText}</p>
              <div className="pb-2">
                <KeyValues
                  items={ERASED_COUNTS.map((k) => ({
                    label: words.counts[k],
                    value: <Ltr>{preview.erased[k]}</Ltr>,
                  }))}
                />
              </div>
            </Panel>
            <Panel title={words.kept}>
              <p className="pb-2 text-caption text-muted">{words.keptText}</p>
              <div className="pb-2">
                <KeyValues
                  items={KEPT_COUNTS.map((k) => ({
                    label: words.counts[k],
                    value: <Ltr>{preview.kept[k]}</Ltr>,
                  }))}
                />
              </div>
            </Panel>
          </>
        )}
        {r.state === 'pending' && <Decide record={r} />}
      </div>
    </PageBody>
  );
}

function Decide({ record: r }: { record: PrivacyView }) {
  const { dataRequests: words } = useWords();
  const client = useQueryClient();
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const decide = useMutation({
    mutationFn: (body: z.input<typeof privacyDecision>) =>
      api('POST', `/privacy-requests/${r.id}/decide`, done, body),
    onSuccess: () => {
      setConfirming(false);
      return client.invalidateQueries({ queryKey: ['data-requests'] });
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['data-request', r.id] }),
  });
  function refuse() {
    const lacking = reason.trim().length < 3;
    setMissing(lacking);
    if (!lacking) decide.mutate({ verdict: 'refused', reason });
  }
  return (
    <Panel title={words.decision}>
      <div className="flex flex-col gap-4 pb-3">
        <TextAreaField
          label={words.reason}
          hint={words.reasonHint}
          value={reason}
          maxLength={300}
          onChange={(event) => setReason(event.target.value)}
          error={missing ? words.needReason : undefined}
        />
        <Failure error={decide.error} />
        <div className="flex flex-wrap gap-2">
          {r.blockers.length === 0 && (
            <Dialog
              open={confirming}
              onOpenChange={setConfirming}
              trigger={<Button variant="primary">{words.erase}</Button>}
              title={words.confirmTitle(r.name ?? r.refNo)}
              description={words.confirmText}
              footer={
                <>
                  <Button
                    variant="primary"
                    loading={decide.isPending}
                    onClick={() => decide.mutate({ verdict: 'erased' })}
                  >
                    {words.confirm}
                  </Button>
                  <Button onClick={() => setConfirming(false)}>{words.back}</Button>
                </>
              }
            >
              <Failure error={decide.error} />
            </Dialog>
          )}
          <Button disabled={decide.isPending} onClick={refuse}>
            {words.refuse}
          </Button>
        </div>
      </div>
    </Panel>
  );
}
