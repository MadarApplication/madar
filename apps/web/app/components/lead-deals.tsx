'use client';
import {
  AGREEMENT_CHANNELS,
  agreementRequest,
  dealChanged,
  type DocumentView,
  type LeadDeals as Data,
  leadDeals,
  readNumber,
  readPounds,
} from '@madar/contracts';
import {
  Button,
  Dialog,
  Ltr,
  Money,
  Panel,
  SelectField,
  TextAreaField,
  TextField,
  useToast,
} from '@madar/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useFieldText, useWords } from '../i18n/words';
import { api } from '../lib/api';
import { AgreementFacts } from './agreement-facts';
import { DealStageTag } from './deal-stage';
import { DocumentSlot } from './document-slot';
import { Failure, requestResolver } from './form-parts';
import { useMe } from './staff-shell';

/** The agreements of one request, and the deals made from them. */
export function LeadDeals({ leadId }: { leadId: string }) {
  const { permissions } = useMe();
  const words = useWords().deals;
  const [recording, setRecording] = useState(false);
  const allowed = 'deal.read' in permissions;
  const { data, error } = useQuery({
    queryKey: ['lead', leadId, 'deals'],
    queryFn: () => api('GET', `/leads/${leadId}/deals`, leadDeals),
    enabled: allowed,
  });
  if (!allowed) return null;
  if (!data) return error && <Failure error={error} />;
  if (!data.canRecord && data.agreements.length === 0 && data.deals.length === 0) return null;
  return (
    <Panel title={words.agreements}>
      <div className="flex flex-col gap-4">
        {data.deals.length > 0 && (
          <ul className="divide-y divide-line">
            {data.deals.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Link className="font-medium text-accent-text underline" href={`/deals/${d.id}`}>
                  <Ltr>{d.refNo}</Ltr>
                </Link>
                {d.value && (
                  <span>
                    <Money piastres={d.value} />
                    {d.operation === 'rent' && ` ${words.perMonth}`}
                  </span>
                )}
                <DealStageTag stage={d.stage} />
              </li>
            ))}
          </ul>
        )}
        {data.agreements.map((a) => (
          <div key={a.id} className="flex flex-col gap-3">
            <AgreementFacts agreement={a} leadId={leadId} />
            {a.canOpenDeal && <OpenDeal agreementId={a.id} leadId={leadId} />}
          </div>
        ))}
        {data.canRecord && (
          <div>
            <Button size="sm" onClick={() => setRecording(true)}>
              {words.record}
            </Button>
          </div>
        )}
        {recording && data.operation && (
          <Record leadId={leadId} operation={data.operation} onClose={() => setRecording(false)} />
        )}
      </div>
    </Panel>
  );
}

function useRefresh() {
  const client = useQueryClient();
  return () =>
    Promise.all(
      ['lead', 'leads', 'deals'].map((key) => client.invalidateQueries({ queryKey: [key] })),
    );
}

function OpenDeal({ agreementId, leadId }: { agreementId: string; leadId: string }) {
  const words = useWords().deals;
  const toast = useToast();
  const refresh = useRefresh();
  // One key for this button: a second click, or a retry on a bad line, is the same deal.
  const [key] = useState(() => crypto.randomUUID());
  const open = useMutation({
    mutationKey: ['lead', leadId, 'open-deal'],
    mutationFn: () =>
      api('POST', '/deals', dealChanged, { agreementId }, { 'idempotency-key': key }),
    onSettled: refresh,
    onSuccess: () => toast(words.saved),
  });
  return (
    <div className="flex flex-col gap-2">
      <p className="text-caption text-muted">{words.openDealAbout}</p>
      <div>
        <Button variant="primary" size="sm" loading={open.isPending} onClick={() => open.mutate()}>
          {words.openDeal}
        </Button>
      </div>
      <Failure error={open.error} />
    </div>
  );
}

interface Draft {
  pounds: string;
  months: string;
  clientAgreedOn: string;
  ownerAgreedOn: string;
  by: 'message' | 'document';
  messageChannel: (typeof AGREEMENT_CHANNELS)[number];
  messageOn: string;
  messageText: string;
}

function Record({
  leadId,
  operation,
  onClose,
}: {
  leadId: string;
  operation: NonNullable<Data['operation']>;
  onClose: () => void;
}) {
  const words = useWords().deals;
  const fieldText = useFieldText();
  const toast = useToast();
  const refresh = useRefresh();
  const id = useId();
  const [paper, setPaper] = useState<DocumentView | null>(null);
  const save = useMutation({
    mutationFn: (body: unknown) =>
      api('POST', `/leads/${leadId}/documented-agreements`, dealChanged, body),
    onSettled: refresh,
    onSuccess: () => {
      onClose();
      toast(words.saved);
    },
  });
  const form = useForm<Draft, unknown, unknown>({
    defaultValues: {
      pounds: '',
      months: '',
      clientAgreedOn: '',
      ownerAgreedOn: '',
      by: 'message',
      messageChannel: 'whatsapp',
      messageOn: '',
      messageText: '',
    },
    resolver: requestResolver(
      agreementRequest,
      (d) => {
        const byMessage = d.by === 'message';
        return {
          value: readPounds(d.pounds) ?? '',
          months: operation === 'sale' ? null : readNumber(d.months),
          clientAgreedOn: d.clientAgreedOn,
          ownerAgreedOn: d.ownerAgreedOn,
          documentId: byMessage ? null : (paper?.id ?? null),
          messageChannel: byMessage ? d.messageChannel : null,
          messageOn: byMessage ? d.messageOn : null,
          messageText: byMessage ? d.messageText : null,
        };
      },
      (path) => (path === 'value' ? 'pounds' : path === 'documentId' ? 'messageText' : path),
    ),
  });
  const by = useWatch({ control: form.control, name: 'by' });
  const errors = form.formState.errors;
  const problem = (name: keyof Draft) => {
    const text = fieldText(errors[name]?.message);
    return text ? { error: text } : {};
  };
  return (
    <Dialog
      open
      onOpenChange={(next) => !next && onClose()}
      title={words.record}
      description={words.recordAbout}
      footer={
        <>
          <Button type="submit" form={id} variant="primary" loading={save.isPending}>
            {words.save}
          </Button>
          <Button onClick={onClose}>{words.close}</Button>
        </>
      }
    >
      <form
        id={id}
        noValidate
        className="flex flex-col gap-3"
        onSubmit={(e) => void form.handleSubmit((body) => save.mutate(body))(e)}
      >
        <TextField
          label={words.pounds[operation]}
          inputMode="decimal"
          {...form.register('pounds')}
          {...problem('pounds')}
        />
        {operation === 'rent' && (
          <TextField
            label={words.months}
            inputMode="numeric"
            {...form.register('months')}
            {...problem('months')}
          />
        )}
        <div className="grid gap-3 md:grid-cols-2">
          <TextField
            label={words.clientAgreedOn}
            type="date"
            {...form.register('clientAgreedOn')}
            {...problem('clientAgreedOn')}
          />
          <TextField
            label={words.ownerAgreedOn}
            type="date"
            {...form.register('ownerAgreedOn')}
            {...problem('ownerAgreedOn')}
          />
        </div>
        <SelectField
          label={words.evidenceKind}
          {...form.register('by')}
          options={[
            { value: 'message', label: words.byMessage },
            { value: 'document', label: words.byDocument },
          ]}
        />
        {by === 'message' ? (
          <>
            <div className="grid gap-3 md:grid-cols-2">
              <SelectField
                label={words.channel}
                {...form.register('messageChannel')}
                options={AGREEMENT_CHANNELS.map((value) => ({
                  value,
                  label: words.channels[value],
                }))}
              />
              <TextField
                label={words.messageOn}
                type="date"
                {...form.register('messageOn')}
                {...problem('messageOn')}
              />
            </div>
            <TextAreaField
              label={words.messageText}
              rows={4}
              {...form.register('messageText')}
              {...problem('messageText')}
            />
          </>
        ) : (
          <>
            <DocumentSlot
              recordType="lead"
              recordId={leadId}
              kind="agreement_evidence"
              document={paper}
              onChange={setPaper}
            />
            {errors.messageText && (
              <p role="alert" className="text-caption text-danger-text">
                {fieldText(errors.messageText.message)}
              </p>
            )}
          </>
        )}
        <Failure error={save.error} />
      </form>
    </Dialog>
  );
}
