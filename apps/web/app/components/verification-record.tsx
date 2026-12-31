'use client';
import {
  type verificationDecision,
  verificationView,
  type VerificationView,
} from '@madar/contracts';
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
  PageHeader,
  Panel,
  Skeleton,
  StatusTag,
  TextAreaField,
  TextField,
} from '@madar/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { useFailureText, useWords } from '../i18n/words';
import { api, ApiFailure } from '../lib/api';
import { DocumentSlot } from './document-slot';
import { Failure } from './form-parts';
import { VERIFICATION_TONES } from './verification-list';

const done = z.object({ done: z.literal(true) });

export function VerificationRecord({ id }: { id: string }) {
  const failureText = useFailureText();
  const { data, error, refetch } = useQuery({
    queryKey: ['verification', id],
    queryFn: () => api('GET', `/role-verifications/${id}`, verificationView),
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

function Record({ record: r }: { record: VerificationView }) {
  const { verifications: words, documents } = useWords();
  const client = useQueryClient();
  const reload = () => client.invalidateQueries({ queryKey: ['verification', r.id] });
  const open = r.decision === null;
  const company = r.company;
  return (
    <PageBody>
      <PageHeader
        title={r.name}
        description={`${words.subjects[r.subject]} · ${r.refNo}`}
        actions={<StatusTag tone={VERIFICATION_TONES[r.state]}>{words.states[r.state]}</StatusTag>}
      />
      <Columns>
        <div className="flex min-w-0 flex-col gap-4">
          <Panel title={words.papers}>
            <p className="pb-3 text-caption text-muted">{words.compare}</p>
            <div className="flex flex-col gap-3 pb-3">
              {r.required.map((kind) => (
                <DocumentSlot
                  key={kind}
                  recordType="verification"
                  recordId={r.id}
                  kind={kind}
                  document={r.documents.find((d) => d.kind === kind) ?? null}
                  title={documents.kinds[kind]}
                  readOnly={!open}
                  onChange={() => void reload()}
                />
              ))}
            </div>
          </Panel>
          {open ? <Decide record={r} onDone={reload} /> : <Decided record={r} />}
        </div>
        <Panel title={words.claimed}>
          <div className="pb-2">
            <KeyValues
              items={[
                ...(r.phone
                  ? [{ label: words.phone, value: <Ltr>{r.phone.replace('+20', '0')}</Ltr> }]
                  : []),
                { label: words.requestedAt, value: <DateText value={r.requestedAt} as="date" /> },
                ...(r.registrationNo
                  ? [{ label: words.registrationNo, value: <Ltr>{r.registrationNo}</Ltr> }]
                  : []),
                ...(company
                  ? [
                      { label: words.companyRef, value: <Ltr>{company.refNo}</Ltr> },
                      { label: words.registerNo, value: <Ltr>{company.registerNo}</Ltr> },
                      { label: words.taxCardNo, value: <Ltr>{company.taxCardNo}</Ltr> },
                      { label: words.capacity, value: words.capacities[company.capacity] },
                    ]
                  : []),
              ]}
            />
          </div>
          {company?.confirmed &&
            (company.recordName !== r.name || company.recordTaxCardNo !== company.taxCardNo) && (
              <Notice tone="warning" title={words.differs}>
                <p>
                  {company.recordName} · <Ltr>{company.recordTaxCardNo}</Ltr>
                </p>
              </Notice>
            )}
          {company && company.otherPeople > 0 && (
            <Notice tone="info" title={words.others(company.otherPeople)} />
          )}
        </Panel>
      </Columns>
    </PageBody>
  );
}

function Decide({ record: r, onDone }: { record: VerificationView; onDone: () => unknown }) {
  const { verifications: words } = useWords();
  const client = useQueryClient();
  const [reason, setReason] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const [missing, setMissing] = useState<'reason' | 'expiresOn' | null>(null);
  const decide = useMutation({
    mutationFn: (body: z.input<typeof verificationDecision>) =>
      api('POST', `/role-verifications/${r.id}/decide`, done, body),
    onSuccess: () => client.invalidateQueries({ queryKey: ['verifications'] }),
    onSettled: () => onDone(),
  });
  // A refusal about the papers is over once the papers change. What was typed stays.
  const papers = r.documents.map((d) => `${d.id}:${d.state}`).join();
  const { reset } = decide;
  useEffect(() => reset(), [papers, reset]);
  function send(verdict: 'approved' | 'rejected') {
    const lacking =
      verdict === 'rejected' && reason.trim().length < 3
        ? 'reason'
        : verdict === 'approved' && r.subject === 'broker' && !expiresOn
          ? 'expiresOn'
          : null;
    setMissing(lacking);
    if (lacking) return;
    decide.mutate(
      verdict === 'rejected'
        ? { verdict, reason }
        : {
            verdict,
            documentIds: r.documents.map((d) => d.id),
            ...(r.subject === 'broker' && { expiresOn }),
          },
    );
  }
  return (
    <Panel title={words.decision}>
      <div className="flex flex-col gap-4 pb-3">
        {r.subject === 'broker' && (
          <TextField
            label={words.expiresOn}
            type="date"
            value={expiresOn}
            onChange={(event) => setExpiresOn(event.target.value)}
            error={missing === 'expiresOn' ? words.needExpiry : undefined}
          />
        )}
        <TextAreaField
          label={words.reason}
          hint={words.reasonHint}
          value={reason}
          maxLength={300}
          onChange={(event) => setReason(event.target.value)}
          error={missing === 'reason' ? words.needReason : undefined}
        />
        <Failure error={decide.error} />
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" loading={decide.isPending} onClick={() => send('approved')}>
            {words.approve}
          </Button>
          <Button disabled={decide.isPending} onClick={() => send('rejected')}>
            {words.reject}
          </Button>
        </div>
      </div>
    </Panel>
  );
}

function Decided({ record: r }: { record: VerificationView }) {
  const { verifications: words } = useWords();
  const d = r.decision!;
  return (
    <Panel title={words.decision}>
      <div className="pb-2">
        <KeyValues
          items={[
            { label: words.verdict, value: words.verdicts[d.verdict] },
            { label: words.by, value: d.by },
            { label: words.at, value: <DateText value={d.at} as="time" /> },
            ...(d.expiresOn
              ? [{ label: words.expiresOn, value: <DateText value={d.expiresOn} as="date" /> }]
              : []),
            ...(d.reason ? [{ label: words.reason, value: d.reason }] : []),
          ]}
        />
      </div>
    </Panel>
  );
}
