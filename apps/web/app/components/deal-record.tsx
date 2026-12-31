'use client';
import { type Deal, deal as dealSchema, dealChanged } from '@madar/contracts';
import {
  Button,
  Columns,
  DateText,
  ErrorState,
  KeyValues,
  Loading,
  Ltr,
  Notice,
  PageBody,
  Panel,
  RecordHeader,
  Skeleton,
  StatusTag,
  TextField,
  useToast,
} from '@madar/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { useFailureText, useWords } from '../i18n/words';
import { api, ApiFailure } from '../lib/api';
import { AgreementFacts } from './agreement-facts';
import { Commission } from './deal-commission';
import { Completion, Contracts, FirstPayment } from './deal-completion';
import { DealStageTag } from './deal-stage';
import { Failure } from './form-parts';
import { DealEconomicsPanel } from './deal-economics';
import { useMe } from './staff-shell';

export function DealRecord({ id }: { id: string }) {
  const failureText = useFailureText();
  const { data, error, refetch } = useQuery({
    queryKey: ['deal', id],
    queryFn: () => api('GET', `/deals/${id}`, dealSchema),
  });
  if (data) return <Record deal={data} />;
  return (
    <PageBody>
      {error instanceof ApiFailure ? (
        <Panel>
          <ErrorState
            message={failureText(error)}
            requestId={error.requestId}
            onRetry={() => void refetch()}
          />
        </Panel>
      ) : (
        <Loading>
          <Skeleton className="h-72" />
        </Loading>
      )}
    </PageBody>
  );
}

function Record({ deal: d }: { deal: Deal }) {
  const { deals: words, properties, join } = useWords();
  const { permissions } = useMe();
  return (
    <PageBody>
      <div className="flex flex-col gap-4">
        <RecordHeader
          title={d.client}
          subtitle={
            <span>
              <Ltr>{d.refNo}</Ltr>
              {join}
              {properties.operations[d.operation]}
              {join}
              {d.areaName}
            </span>
          }
          status={<DealStageTag stage={d.stage} />}
        />
        {(d.stage === 'cancelled' || d.stage === 'not_completed') && (
          <Notice tone="warning" title={words.noEntitlement}>
            {d.endReason}
          </Notice>
        )}
        <Columns>
          <div className="flex min-w-0 flex-col gap-4">
            {d.agreement && (
              <Panel title={words.agreement}>
                <AgreementFacts agreement={d.agreement} leadId={d.leadId} />
              </Panel>
            )}
            <Contracts deal={d} />
            <FirstPayment deal={d} />
            <Commission deal={d} />
            {'commission.read' in permissions && <DealEconomicsPanel dealId={d.id} />}
            <Parties deal={d} />
            <History deal={d} />
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <Completion deal={d} />
            <Panel title={words.property}>
              <KeyValues
                items={[
                  {
                    label: words.property,
                    value:
                      'property.update' in permissions ? (
                        <Link
                          className="font-medium text-accent-text underline"
                          href={`/properties/${d.propertyId}`}
                        >
                          <Ltr>{d.propertyRef}</Ltr>
                        </Link>
                      ) : (
                        <Ltr>{d.propertyRef}</Ltr>
                      ),
                  },
                  { label: words.owner, value: d.owner },
                ]}
              />
              <p className="mt-3 text-caption text-muted">{words.parts}</p>
              <ul className="divide-y divide-line">
                {d.parts.map((part) => (
                  <li key={part.name} className="flex items-center justify-between gap-2 py-2">
                    <span dir="auto">{part.name}</span>
                    <StatusTag tone={part.locked ? 'warning' : 'neutral'}>
                      {!part.locked
                        ? words.released
                        : d.stage === 'completed'
                          ? words.taken[d.operation]
                          : words.locked}
                    </StatusTag>
                  </li>
                ))}
              </ul>
            </Panel>
            {(d.can.document || d.can.end) && <Actions deal={d} />}
          </div>
        </Columns>
      </div>
    </PageBody>
  );
}

function Parties({ deal: d }: { deal: Deal }) {
  const { deals: words, join } = useWords();
  return (
    <Panel title={words.parties} flush>
      <ul className="divide-y divide-line">
        {d.parties.map((p) => {
          const held = Object.keys(p.evidence) as (keyof typeof p.evidence)[];
          return (
            <li key={p.capacity} className="flex flex-col gap-1 px-4.5 py-3">
              <p className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium" dir="auto">
                  {p.name}
                </span>
                <StatusTag tone="neutral">{words.capacities[p.capacity]}</StatusTag>
              </p>
              <p className="text-caption text-muted">
                {held.length
                  ? `${words.held}: ${held.map((k) => words.evidence[k]).join(join)}`
                  : words.nothingHeld}
              </p>
              {p.since.acknowledgment && <p className="text-caption">{words.acknowledgedSince}</p>}
              {p.since.priorKnowledge && (
                <p className="text-caption">{words.claims[p.since.priorKnowledge]}</p>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function History({ deal: d }: { deal: Deal }) {
  const { deals: words } = useWords();
  return (
    <Panel title={words.history}>
      <ul className="divide-y divide-line">
        {d.history.map((h) => (
          <li key={h.at} className="py-2.5">
            <p className="font-medium">
              {h.reason === 'hand_over'
                ? `${words.handedOver}: ${h.owner}`
                : h.from === 'completed' && h.to === 'completed'
                  ? words.earlyEnd
                  : words.stages[h.to]}
            </p>
            {h.reason && h.reason !== 'hand_over' && <p dir="auto">{h.reason}</p>}
            <p className="text-caption text-muted">
              {h.by} · <DateText value={h.at} as="time" />
            </p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Actions({ deal: d }: { deal: Deal }) {
  const { deals: words } = useWords();
  const client = useQueryClient();
  const toast = useToast();
  const [ending, setEnding] = useState<'cancel' | 'not-completed' | null>(null);
  const send = useMutation({
    mutationFn: ({ path, body }: { path: string; body: unknown }) =>
      api('POST', `/deals/${d.id}${path}`, dealChanged, body),
    // Also after a refusal: it may be refused because what is shown is old.
    onSettled: () =>
      Promise.all(
        ['deal', 'deals', 'lead', 'leads'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      ),
    onSuccess: () => {
      setEnding(null);
      toast(words.saved);
    },
  });
  const end = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const reason = new FormData(e.currentTarget).get('reason') as string;
    send.mutate({ path: `/${ending}`, body: { version: d.version, reason } });
  };
  return (
    <Panel title={words.actions}>
      <div className="flex flex-col gap-3">
        {d.can.document && (
          <Button
            variant="primary"
            loading={send.isPending}
            onClick={() =>
              send.mutate({ path: '/move-to-documentation', body: { version: d.version } })
            }
          >
            {words.toDocumentation}
          </Button>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setEnding('not-completed')}>
            {words.notCompleted}
          </Button>
          <Button size="sm" onClick={() => setEnding('cancel')}>
            {words.cancel}
          </Button>
        </div>
        {ending && (
          <form onSubmit={end} className="flex flex-col gap-3">
            <TextField label={words.reason} name="reason" required minLength={3} />
            <div className="flex gap-2">
              <Button type="submit" variant="primary" size="sm" loading={send.isPending}>
                {ending === 'cancel' ? words.cancel : words.notCompleted}
              </Button>
              <Button size="sm" onClick={() => setEnding(null)}>
                {words.close}
              </Button>
            </div>
          </form>
        )}
        <Failure error={send.error} />
      </div>
    </Panel>
  );
}
