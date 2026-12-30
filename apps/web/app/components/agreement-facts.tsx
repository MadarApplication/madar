'use client';
import { type Agreement, documentView } from '@madar/contracts';
import { DateText, KeyValues, Money } from '@madar/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useWords } from '../i18n/words';
import { api } from '../lib/api';
import { DocumentSlot } from './document-slot';
import { Failure } from './form-parts';

/** What both sides agreed to, and the message or paper that shows it (BR-22). */
export function AgreementFacts({ agreement: a, leadId }: { agreement: Agreement; leadId: string }) {
  const { deals: words } = useWords();
  return (
    <div className="flex flex-col gap-3">
      <KeyValues
        items={[
          { label: words.values[a.months ? 'rent' : 'sale'], value: <Money piastres={a.value} /> },
          ...(a.months ? [{ label: words.months, value: words.length(a.months) }] : []),
          { label: words.clientAgreedOn, value: <DateText value={a.clientAgreedOn} as="date" /> },
          { label: words.ownerAgreedOn, value: <DateText value={a.ownerAgreedOn} as="date" /> },
          { label: words.recordedBy, value: a.recordedBy },
        ]}
      />
      {a.messageText && (
        <figure className="rounded-control bg-sunken p-3 text-caption">
          <figcaption className="text-muted">
            {words.message} · {a.messageChannel && words.channels[a.messageChannel]} ·{' '}
            {a.messageOn && <DateText value={a.messageOn} as="date" />}
          </figcaption>
          <p dir="auto" className="whitespace-pre-line">
            {a.messageText}
          </p>
        </figure>
      )}
      {a.documentId && <Paper id={a.documentId} leadId={leadId} />}
    </div>
  );
}

function Paper({ id, leadId }: { id: string; leadId: string }) {
  const client = useQueryClient();
  const { data, error } = useQuery({
    queryKey: ['document', id],
    queryFn: () => api('GET', `/documents/${id}`, documentView),
  });
  if (!data) return <Failure error={error} />;
  return (
    <DocumentSlot
      recordType="lead"
      recordId={leadId}
      kind="agreement_evidence"
      document={data}
      readOnly
      onChange={(next) => client.setQueryData(['document', id], next)}
    />
  );
}
