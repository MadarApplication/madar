'use client';
import { disputeChanged, disputes, type Disputes } from '@madar/contracts';
import {
  Button,
  DateText,
  EmptyState,
  ErrorState,
  Loading,
  Ltr,
  Notice,
  PageBody,
  PageHeader,
  Panel,
  PermissionState,
  SelectField,
  Skeleton,
  StatusTag,
  TextAreaField,
  TextField,
} from '@madar/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useFailureText, useWords } from '../i18n/words';
import { api, ApiFailure } from '../lib/api';
import { Failure } from './form-parts';
import { useMe } from './staff-shell';

/** Objections, outside completion reports and claims (BR-19, BR-63). */
export function ClaimList() {
  const { claimsPage: words, roles } = useWords();
  const failureText = useFailureText();
  const { permissions } = useMe();
  const allowed = ['protection.decide', 'claim.open', 'claim.decide'].some((p) => p in permissions);
  const { data, error, refetch } = useQuery({
    queryKey: ['disputes'],
    queryFn: () => api('GET', '/disputes', disputes),
    enabled: allowed,
  });
  if (!allowed) {
    return (
      <PageBody>
        <Panel>
          <PermissionState who={roles.executive} />
        </Panel>
      </PageBody>
    );
  }
  if (!data) {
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
            <Skeleton className="h-60" />
          </Loading>
        )}
      </PageBody>
    );
  }
  return (
    <PageBody>
      <PageHeader title={words.title} description={words.intro} />
      <div className="flex flex-col gap-4">
        <Panel title={words.objections}>
          {data.objections.length === 0 && <EmptyState title={words.noObjections} />}
          <ul className="divide-y divide-line">
            {data.objections.map((o) => (
              <Objection key={o.id} objection={o} decides={data.can.decide} />
            ))}
          </ul>
        </Panel>
        <Panel title={words.reports}>
          {data.reports.length === 0 && <EmptyState title={words.noReports} />}
          <ul className="divide-y divide-line">
            {data.reports.map((r) => (
              <Report key={r.id} report={r} opens={data.can.open} />
            ))}
          </ul>
        </Panel>
        <Panel title={words.claims}>
          {data.claims.length === 0 && <EmptyState title={words.noClaims} />}
          <ul className="divide-y divide-line">
            {data.claims.map((c) => (
              <Claim key={c.id} claim={c} />
            ))}
          </ul>
        </Panel>
        {data.can.open && <ByHand />}
      </div>
    </PageBody>
  );
}

function useCommand(done?: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown }) =>
      api('POST', path, disputeChanged, body),
    onSuccess: () => done?.(),
    onSettled: () => client.invalidateQueries({ queryKey: ['disputes'] }),
  });
}

/** Who and what, in one line, with the way to the request. */
function About({
  refNo,
  client,
  requestNo,
  leadId,
  propertyRef,
}: {
  refNo: string;
  client: string;
  requestNo: string;
  leadId: string;
  propertyRef: string;
}) {
  return (
    <p className="min-w-0">
      <span className="font-semibold">{client}</span> ·{' '}
      <Link className="text-accent-text hover:underline" href={`/inbox/${leadId}`}>
        <Ltr>{requestNo}</Ltr>
      </Link>{' '}
      · <Ltr>{propertyRef}</Ltr>
      <span className="block text-caption text-muted">
        <Ltr>{refNo}</Ltr>
      </span>
    </p>
  );
}

/** A reason is written before anything is decided. */
function useReason() {
  const { claimsPage: words } = useWords();
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  return {
    field: (label: string, hint?: string) => (
      <TextAreaField
        label={label}
        hint={hint}
        value={reason}
        maxLength={500}
        onChange={(e) => setReason(e.target.value)}
        error={missing ? words.needReason : undefined}
      />
    ),
    then: (go: (reason: string) => void) => () => {
      const lacking = reason.trim().length < 3;
      setMissing(lacking);
      if (!lacking) go(reason);
    },
  };
}

function Objection({
  objection: o,
  decides,
}: {
  objection: Disputes['objections'][number];
  decides: boolean;
}) {
  const { claimsPage: words } = useWords();
  const command = useCommand();
  const reason = useReason();
  const decide = (remove: boolean) =>
    reason.then((text) =>
      command.mutate({ path: `/objections/${o.id}/decide`, body: { remove, reason: text } }),
    );
  return (
    <li className="flex flex-col gap-3 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <About {...o} />
        <StatusTag tone={o.state === 'open' ? 'warning' : 'neutral'}>
          {words.objectionStates[o.state]}
        </StatusTag>
      </div>
      <p dir="auto">{o.reason}</p>
      {o.decisionReason && (
        <p className="text-caption text-muted" dir="auto">
          {words.decidedBy(o.decidedBy ?? '')}: {o.decisionReason}
        </p>
      )}
      {o.state === 'open' && decides && (
        <>
          {reason.field(words.reason, words.objectionHint)}
          <Failure error={command.error} />
          <div className="flex flex-wrap gap-2">
            <Button disabled={command.isPending} onClick={decide(false)}>
              {words.keep}
            </Button>
            <Button disabled={command.isPending} onClick={decide(true)}>
              {words.remove}
            </Button>
          </div>
        </>
      )}
    </li>
  );
}

function Report({ report: r, opens }: { report: Disputes['reports'][number]; opens: boolean }) {
  const { claimsPage: words } = useWords();
  const command = useCommand();
  const reason = useReason();
  const [requestNo, setRequestNo] = useState('');
  const [unchosen, setUnchosen] = useState(false);
  return (
    <li className="flex flex-col gap-3 py-4">
      <p>
        <span className="font-semibold">{r.property}</span> · <Ltr>{r.propertyRef}</Ltr>
        <span className="block text-caption text-muted">
          <DateText value={r.at} as="date" />
        </span>
      </p>
      <p dir="auto">{r.details}</p>
      <p className="text-caption text-muted">{words.pauseHint}</p>
      {opens && (
        <>
          {r.requests.length > 0 ? (
            <SelectField
              label={words.protectedRequest}
              options={[
                { value: '', label: words.choose },
                ...r.requests.map((q) => ({
                  value: q.requestNo,
                  label: `${q.client} · ${q.requestNo}`,
                })),
              ]}
              value={requestNo}
              onChange={(e) => setRequestNo(e.target.value)}
              error={unchosen ? words.needRequest : undefined}
            />
          ) : (
            <p className="text-caption text-muted">{words.noProtected}</p>
          )}
          {reason.field(words.reason)}
          <Failure error={command.error} />
          <div className="flex flex-wrap gap-2">
            {r.requests.length > 0 && (
              <Button
                variant="primary"
                disabled={command.isPending}
                onClick={reason.then((text) => {
                  setUnchosen(!requestNo);
                  if (requestNo) {
                    command.mutate({
                      path: '/claims',
                      body: { requestNo, reportId: r.id, reason: text },
                    });
                  }
                })}
              >
                {words.openClaim}
              </Button>
            )}
            <Button
              disabled={command.isPending}
              onClick={reason.then((text) =>
                command.mutate({
                  path: `/completion-reports/${r.id}/close`,
                  body: { reason: text },
                }),
              )}
            >
              {words.noClaim}
            </Button>
          </div>
        </>
      )}
    </li>
  );
}

function Claim({ claim: c }: { claim: Disputes['claims'][number] }) {
  const { claimsPage: words } = useWords();
  const [step, setStep] = useState<'reveal' | 'withdraw' | null>(null);
  const command = useCommand(() => setStep(null));
  const reason = useReason();
  return (
    <li className="flex flex-col gap-3 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <About {...c} />
        <StatusTag tone={c.state === 'open' ? 'warning' : 'neutral'}>
          {words.claimStates[c.state]}
        </StatusTag>
      </div>
      <p dir="auto">{c.reason}</p>
      <p className="text-caption text-muted">
        {words.openedBy(c.openedBy ?? '')} · <DateText value={c.openedAt} as="date" />
        {c.fromReport && ` · ${words.fromReport}`}
      </p>
      <div className="text-caption">
        <p className="font-semibold">{words.evidence}</p>
        {c.evidence.length === 0 ? (
          <p className="text-muted">{words.noEvidence}</p>
        ) : (
          <ul>
            {c.evidence.map((e, i) => (
              <li key={i}>
                {words.evidenceKinds[e.kind]} · <DateText value={e.at} as="date" />
              </li>
            ))}
          </ul>
        )}
      </div>
      {c.withdrawReason && (
        <p className="text-caption text-muted" dir="auto">
          {words.withdrawnBy(c.withdrawnBy ?? '')}: {c.withdrawReason}
        </p>
      )}
      {c.revealedAt && (
        <Notice tone="info" title={words.revealed}>
          <DateText value={c.revealedAt} as="date" />
        </Notice>
      )}
      {c.canReveal && !c.clause && !c.revealedAt && (
        <p className="text-caption text-muted">{words.noClause}</p>
      )}
      <Failure error={command.error} />
      {step === 'reveal' && (
        <Notice tone="warning" title={words.revealWarning}>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="primary"
              loading={command.isPending}
              onClick={() => {
                command.mutate({ path: `/claims/${c.id}/reveal-identity` });
                setStep(null);
              }}
            >
              {words.confirmReveal}
            </Button>
            <Button size="sm" onClick={() => setStep(null)}>
              {words.cancel}
            </Button>
          </div>
        </Notice>
      )}
      {step === 'withdraw' && c.canWithdraw && (
        <>
          {reason.field(words.withdrawReason, words.withdrawHint)}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={command.isPending}
              onClick={reason.then((text) =>
                command.mutate({ path: `/claims/${c.id}/withdraw`, body: { reason: text } }),
              )}
            >
              {words.withdraw}
            </Button>
            <Button onClick={() => setStep(null)}>{words.cancel}</Button>
          </div>
        </>
      )}
      {step === null && (
        <div className="flex flex-wrap gap-2">
          {c.canReveal && c.clause && !c.revealedAt && (
            <Button size="sm" onClick={() => setStep('reveal')}>
              {words.reveal}
            </Button>
          )}
          {c.canWithdraw && (
            <Button size="sm" onClick={() => setStep('withdraw')}>
              {words.withdraw}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

/** A claim that no report led to (spec 2.4). */
function ByHand() {
  const { claimsPage: words } = useWords();
  const [requestNo, setRequestNo] = useState('');
  const [round, setRound] = useState(0);
  return (
    <Panel title={words.byHand}>
      <div className="flex flex-col gap-3 pb-3">
        <TextField
          label={words.requestNo}
          dir="ltr"
          value={requestNo}
          onChange={(e) => setRequestNo(e.target.value)}
        />
        <ByHandReason
          key={round}
          requestNo={requestNo}
          done={() => {
            setRequestNo('');
            setRound(round + 1);
          }}
        />
      </div>
    </Panel>
  );
}

function ByHandReason({ requestNo, done }: { requestNo: string; done: () => void }) {
  const { claimsPage: words } = useWords();
  const command = useCommand(done);
  const reason = useReason();
  return (
    <>
      {reason.field(words.reason)}
      <Failure error={command.error} />
      <div>
        <Button
          loading={command.isPending}
          onClick={reason.then((text) =>
            command.mutate({ path: '/claims', body: { requestNo, reportId: null, reason: text } }),
          )}
        >
          {words.openClaim}
        </Button>
      </div>
    </>
  );
}
