'use client';
import {
  brokerTermsRequest,
  consentChanged,
  type ConsentState,
  endAgreementRequest,
  ownerCheckRequest,
  paperAgreementRequest,
  type Property,
  propertyConsent,
  type PropertyConsent,
  recordAnswerRequest,
  representationRequest,
} from '@madar/contracts';
import {
  Button,
  Checkbox,
  DateText,
  Dialog,
  Ltr,
  Notice,
  Panel,
  SelectField,
  StatusTag,
  TextAreaField,
  TextField,
  type Tone,
  useToast,
} from '@madar/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useId, useState } from 'react';
import { type FieldValues, type Resolver, useForm, type UseFormReturn } from 'react-hook-form';
import { useFieldText, useWords } from '../i18n/words';
import { api } from '../lib/api';
import { DocumentSlot } from './document-slot';
import { useMe } from './staff-shell';
import { Failure, requestResolver } from './form-parts';
import { latestPaper } from './property-view';

const TONES: Record<ConsentState, Tone> = {
  not_requested: 'neutral',
  agreed: 'success',
  verbal: 'warning',
  refused: 'danger',
};
type Operation = PropertyConsent['operations'][number];

/** The version is in the key, so that a change of the owner or an offer is followed here too. */
export const useConsent = (p: Pick<Property, 'id' | 'version' | 'state'>) =>
  useQuery({
    queryKey: ['consent', p.id, p.version, p.state],
    queryFn: () => api('GET', `/properties/${p.id}/consent`, propertyConsent),
    retry: false,
  });

function useConsentCommand(message: string, onDone?: () => void) {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown }) =>
      api('POST', path, consentChanged, body),
    // Also after a refusal: it may be refused because what is shown is old.
    onSettled: () =>
      Promise.all(
        ['consent', 'listings', 'notifications'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      ),
    onSuccess: () => {
      onDone?.();
      toast(message);
    },
  });
}

/** One window with a small form. The contract checks it before anything is sent. */
function Ask<Draft extends FieldValues>({
  title,
  about,
  action,
  done,
  path,
  resolver,
  defaults,
  fields,
  onClose,
}: {
  title: string;
  about?: string;
  action: string;
  done: string;
  path: string;
  resolver: Resolver<Draft, unknown, unknown>;
  defaults: Draft;
  fields: (form: UseFormReturn<Draft, unknown, unknown>) => ReactNode;
  onClose: () => void;
}) {
  const words = useWords().consent;
  const run = useConsentCommand(done, onClose);
  const form = useForm<Draft, unknown, unknown>({
    resolver,
    defaultValues: defaults as never,
  });
  const id = useId();
  return (
    <Dialog
      open
      onOpenChange={(next) => !next && onClose()}
      title={title}
      description={about}
      footer={
        <>
          <Button type="submit" form={id} variant="primary" loading={run.isPending}>
            {action}
          </Button>
          <Button onClick={onClose}>{words.close}</Button>
        </>
      }
    >
      <form
        id={id}
        noValidate
        className="flex flex-col gap-3"
        onSubmit={(e) => void form.handleSubmit((body) => run.mutate({ path, body }))(e)}
      >
        {fields(form)}
        <Failure error={run.error} />
      </form>
    </Dialog>
  );
}

type Task =
  | { kind: 'record' | 'paper'; operation: Operation }
  | { kind: 'end'; id: string }
  | { kind: 'broker' | 'terms' | 'check' };

export function ConsentPanel({ property: p }: { property: Property }) {
  const { consent: words, properties } = useWords();
  const { data } = useConsent(p);
  const { permissions } = useMe();
  const [task, setTask] = useState<Task | null>(null);
  const send = useConsentCommand(words.sent);
  const withdraw = useConsentCommand(words.termsWithdrawn);
  const client = useQueryClient();
  if (!data || data.operations.length === 0) return null;
  const can = p.sold ? { request: false, manage: false, check: false } : data.can;
  // D-01: only top management says that a consent was never valid, and can after a sale.
  const mayVoid = 'agreement.void' in permissions;
  const rep = data.representation;
  const base = `/properties/${p.id}`;
  return (
    <Panel title={words.title} flush>
      <div className="flex flex-col gap-2 px-4.5 pb-3">
        <p className="text-caption text-muted">{words.about}</p>
        {data.ownerProblem && <Notice tone="warning" title={words.problems[data.ownerProblem]} />}
        {data.stopped && <Notice tone="warning" title={words.stopped} />}
        {data.sameNumber > 0 && <Notice tone="warning" title={words.sameNumber(data.sameNumber)} />}
      </div>
      <ul className="divide-y divide-line border-t border-line">
        {data.operations.map((o) => (
          <li key={o.operation} className="flex flex-col gap-2 px-4.5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">{properties.operations[o.operation]}</p>
              <StatusTag tone={TONES[o.state]}>{words.states[o.state]}</StatusTag>
            </div>
            {o.agreement && (
              <p className="text-caption">
                <Ltr>{o.agreement.refNo}</Ltr> {words.until}{' '}
                <DateText value={o.agreement.endsAt} as="date" /> ·{' '}
                {words.channels[o.agreement.channel]}
              </p>
            )}
            {o.agreement?.rateChanged && <Notice tone="warning" title={words.rateChanged} />}
            {o.last && !o.agreement && (
              <p className="text-caption text-muted">
                {o.last.by} · <DateText value={o.last.at} as="time" />
                {o.last.note ? ` · ${o.last.note}` : ''}
              </p>
            )}
            {o.waiting && (
              <p className="text-caption">
                {words.waiting} <DateText value={o.waiting.at} as="time" />
                {['failed', 'skipped', 'expired'].includes(o.waiting.delivery)
                  ? ` · ${words.notDelivered}`
                  : ''}
              </p>
            )}
            {can.request && !o.terms && <p className="text-caption text-muted">{words.notReady}</p>}
            {o.terms && can.request && !o.agreement && (
              <details>
                <summary className="cursor-pointer text-caption">{words.seeTerms}</summary>
                <p dir="rtl" lang="ar" className="text-caption whitespace-pre-line">
                  {o.terms}
                </p>
              </details>
            )}
            <div className="flex flex-wrap gap-2">
              {can.request && !data.ownerProblem && (
                <>
                  {o.terms && !data.stopped && (!o.agreement || o.agreement.rateChanged) && (
                    <Button
                      size="sm"
                      loading={send.isPending && send.variables?.path.endsWith('send')}
                      onClick={() =>
                        send.mutate({
                          path: `${base}/owner-consent/send`,
                          body: { operation: o.operation },
                        })
                      }
                    >
                      {words.send}
                    </Button>
                  )}
                  {!o.agreement && (
                    <Button
                      size="sm"
                      variant="quiet"
                      onClick={() => setTask({ kind: 'record', operation: o })}
                    >
                      {words.record}
                    </Button>
                  )}
                </>
              )}
              {can.manage && !data.ownerProblem && !o.agreement && data.papers.length > 0 && (
                <Button
                  size="sm"
                  variant="quiet"
                  onClick={() => setTask({ kind: 'paper', operation: o })}
                >
                  {words.paper}
                </Button>
              )}
              {(can.manage || mayVoid) && o.agreement && (
                <Button
                  size="sm"
                  variant="quiet"
                  onClick={() => setTask({ kind: 'end', id: o.agreement!.id })}
                >
                  {words.end}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {can.manage && (
        <div className="border-t border-line">
          <DocumentSlot
            recordType="property"
            recordId={p.id}
            kind="owner_agreement"
            document={latestPaper(p, 'owner_agreement')}
            onChange={() =>
              void Promise.all(
                ['property', 'consent'].map((key) => client.invalidateQueries({ queryKey: [key] })),
              )
            }
          />
        </div>
      )}
      {data.source === 'broker' && (
        <div className="flex flex-col gap-2 border-t border-line px-4.5 py-4">
          <p className="font-medium">{words.broker}</p>
          {rep ? (
            <p className="text-caption">
              <Ltr>{rep.refNo}</Ltr> {rep.brokerName} · {rep.registrationNo} ·{' '}
              {rep.brokerPhone && (
                <>
                  <Ltr>{rep.brokerPhone}</Ltr> ·{' '}
                </>
              )}
              {words.representations[rep.state]}
            </p>
          ) : (
            <p className="text-caption text-muted">{words.noBroker}</p>
          )}
          {rep?.terms && (
            <p className="text-caption">
              <Ltr>{rep.terms.refNo}</Ltr> {words.acceptedBy} {rep.terms.acceptedBy} ·{' '}
              <DateText value={rep.terms.acceptedAt} as="date" />
            </p>
          )}
          {can.manage && (
            <div className="flex flex-wrap gap-2">
              {rep?.state !== 'confirmed' && !data.ownerProblem && (
                <Button size="sm" onClick={() => setTask({ kind: 'broker' })}>
                  {words.askOwner}
                </Button>
              )}
              {rep?.state === 'confirmed' && !rep.terms && (
                <Button size="sm" onClick={() => setTask({ kind: 'terms' })}>
                  {words.addTerms}
                </Button>
              )}
              {rep?.terms && (
                <Button
                  size="sm"
                  variant="quiet"
                  loading={withdraw.isPending}
                  onClick={() =>
                    withdraw.mutate({ path: `${base}/broker-terms/${rep.terms!.id}/withdraw` })
                  }
                >
                  {words.withdrawTerms}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      {(data.checks.length > 0 || (can.check && !data.ownerProblem)) && (
        <div className="flex flex-col gap-2 border-t border-line px-4.5 py-4">
          <p className="font-medium">{words.checks}</p>
          {data.checks.map((c) => (
            <p key={c.at} className="text-caption">
              {c.confirmed ? words.confirmed : words.notConfirmed} · {c.by} ·{' '}
              <DateText value={c.at} as="time" />
              {c.note ? ` · ${c.note}` : ''}
            </p>
          ))}
          {can.check && !data.ownerProblem && (
            <Button
              size="sm"
              variant="quiet"
              className="self-start"
              onClick={() => setTask({ kind: 'check' })}
            >
              {words.addCheck}
            </Button>
          )}
        </div>
      )}
      <div className="px-4.5 pb-3 empty:hidden">
        <Failure error={send.error ?? withdraw.error} />
      </div>
      {task && (
        <Window
          property={p}
          data={data}
          task={task}
          canRevoke={can.manage}
          canVoid={mayVoid}
          onClose={() => setTask(null)}
        />
      )}
    </Panel>
  );
}

function Window({
  property: p,
  data,
  task,
  canRevoke,
  canVoid,
  onClose,
}: {
  canRevoke: boolean;
  canVoid: boolean;
  property: Property;
  data: PropertyConsent;
  task: Task;
  onClose: () => void;
}) {
  const { consent: words, properties } = useWords();
  const text = useFieldText();
  const base = `/properties/${p.id}`;
  if (task.kind === 'record') {
    const { operation } = task.operation;
    return (
      <Ask<{ answer: string; note: string }>
        title={`${words.record}: ${properties.operations[operation]}`}
        about={words.recordAbout}
        action={words.save}
        done={words.recorded}
        path={`${base}/owner-consent/record`}
        resolver={requestResolver<{ answer: string; note: string }, typeof recordAnswerRequest>(
          recordAnswerRequest,
          (d) => ({ operation, ...d }),
        )}
        defaults={{ answer: '', note: '' }}
        onClose={onClose}
        fields={({ register, formState: { errors } }) => (
          <>
            <SelectField
              label={words.answer}
              options={[
                { value: '', label: properties.choose },
                { value: 'verbal', label: words.states.verbal },
                { value: 'refused', label: words.states.refused },
              ]}
              error={text(errors.answer?.message)}
              {...register('answer')}
            />
            <TextAreaField
              label={words.note}
              error={text(errors.note?.message)}
              {...register('note')}
            />
          </>
        )}
      />
    );
  }
  if (task.kind === 'paper') {
    const { operation } = task.operation;
    type Draft = { documentId: string; rate: string; endsOn: string; allProperties: boolean };
    return (
      <Ask<Draft>
        title={`${words.paper}: ${properties.operations[operation]}`}
        action={words.save}
        done={words.recorded}
        path={`${base}/agreements`}
        resolver={requestResolver<Draft, typeof paperAgreementRequest>(
          paperAgreementRequest,
          (d) => ({
            operation,
            ...d,
          }),
        )}
        defaults={{ documentId: '', rate: '', endsOn: '', allProperties: false }}
        onClose={onClose}
        fields={({ register, formState: { errors } }) => (
          <>
            <SelectField
              label={words.document}
              options={[
                { value: '', label: properties.choose },
                ...data.papers.map((d) => ({ value: d.id, label: d.refNo })),
              ]}
              error={text(errors.documentId?.message)}
              {...register('documentId')}
            />
            <TextField
              label={operation === 'sale' ? words.saleRate : words.rentMonths}
              inputMode="decimal"
              error={text(errors.rate?.message)}
              {...register('rate')}
            />
            <TextField
              type="date"
              label={words.endsOn}
              error={text(errors.endsOn?.message)}
              {...register('endsOn')}
            />
            <Checkbox label={words.allProperties} {...register('allProperties')} />
          </>
        )}
      />
    );
  }
  if (task.kind === 'end') {
    return (
      <Ask<{ kind: string; reason: string }>
        title={words.end}
        about={words.endAbout}
        action={words.end}
        done={words.ended}
        path={`${base}/agreements/${task.id}/end`}
        resolver={requestResolver<{ kind: string; reason: string }, typeof endAgreementRequest>(
          endAgreementRequest,
          (d) => d,
        )}
        defaults={{ kind: '', reason: '' }}
        onClose={onClose}
        fields={({ register, formState: { errors } }) => (
          <>
            <SelectField
              label={words.endKind}
              options={[
                { value: '', label: properties.choose },
                ...(canRevoke ? [{ value: 'revoked', label: words.ends.revoked }] : []),
                ...(canVoid ? [{ value: 'voided', label: words.ends.voided }] : []),
              ]}
              error={text(errors.kind?.message)}
              {...register('kind')}
            />
            <TextAreaField
              label={words.note}
              error={text(errors.reason?.message)}
              {...register('reason')}
            />
          </>
        )}
      />
    );
  }
  if (task.kind === 'broker') {
    type Draft = { name: string; phone: string; registrationNo: string };
    return (
      <Ask<Draft>
        title={words.askOwner}
        about={words.askOwnerAbout}
        action={words.send}
        done={words.sent}
        path={`${base}/representations`}
        resolver={requestResolver<Draft, typeof representationRequest>(
          representationRequest,
          (d) => d,
        )}
        defaults={{ name: '', phone: '', registrationNo: '' }}
        onClose={onClose}
        fields={({ register, formState: { errors } }) => (
          <>
            <TextField
              label={words.brokerName}
              error={text(errors.name?.message)}
              {...register('name')}
            />
            <TextField
              label={words.brokerPhone}
              inputMode="tel"
              dir="ltr"
              error={text(errors.phone?.message)}
              {...register('phone')}
            />
            <TextField
              label={words.registration}
              error={text(errors.registrationNo?.message)}
              {...register('registrationNo')}
            />
          </>
        )}
      />
    );
  }
  if (task.kind === 'terms') {
    type Draft = { acceptedBy: string; evidence: string };
    const representationId = data.representation!.id;
    return (
      <Ask<Draft>
        title={words.addTerms}
        about={words.termsAbout}
        action={words.save}
        done={words.recorded}
        path={`${base}/broker-terms`}
        resolver={requestResolver<Draft, typeof brokerTermsRequest>(brokerTermsRequest, (d) => ({
          representationId,
          ...d,
        }))}
        defaults={{ acceptedBy: '', evidence: '' }}
        onClose={onClose}
        fields={({ register, formState: { errors } }) => (
          <>
            <TextField
              label={words.acceptedByName}
              error={text(errors.acceptedBy?.message)}
              {...register('acceptedBy')}
            />
            <TextAreaField
              label={words.evidence}
              error={text(errors.evidence?.message)}
              {...register('evidence')}
            />
          </>
        )}
      />
    );
  }
  type Draft = { confirmed: string; note: string };
  return (
    <Ask<Draft>
      title={words.addCheck}
      about={words.checkAbout}
      action={words.save}
      done={words.recorded}
      path={`${base}/owner-checks`}
      resolver={requestResolver<Draft, typeof ownerCheckRequest>(ownerCheckRequest, (d) => ({
        confirmed: d.confirmed === '' ? undefined : d.confirmed === 'yes',
        note: d.note.trim() || null,
      }))}
      defaults={{ confirmed: '', note: '' }}
      onClose={onClose}
      fields={({ register, formState: { errors } }) => (
        <>
          <SelectField
            label={words.checkResult}
            options={[
              { value: '', label: properties.choose },
              { value: 'yes', label: words.confirmed },
              { value: 'no', label: words.notConfirmed },
            ]}
            error={errors.confirmed && words.chooseResult}
            {...register('confirmed')}
          />
          <TextAreaField
            label={words.note}
            error={text(errors.note?.message)}
            {...register('note')}
          />
        </>
      )}
    />
  );
}
