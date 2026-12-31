'use client';
import {
  type Deal,
  dealChanged,
  documentLink,
  type DocumentView,
  readPounds,
} from '@madar/contracts';
import {
  Button,
  Checkbox,
  DateText,
  KeyValues,
  Money,
  Panel,
  TextField,
  TwoPersonGate,
  useToast,
} from '@madar/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useWords } from '../i18n/words';
import { api } from '../lib/api';
import { DocumentSlot } from './document-slot';
import { Failure } from './form-parts';

/** One command on a deal. Refreshes also after a refusal: what is shown may be old. */
function useCommand(id: string) {
  const { deals: words } = useWords();
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ path, body, key }: { path: string; body: unknown; key?: string }) =>
      api(
        'POST',
        `/deals/${id}${path}`,
        dealChanged,
        body,
        key ? { 'idempotency-key': key } : undefined,
      ),
    onSettled: () =>
      Promise.all(
        ['deal', 'deals', 'lead', 'leads', 'property'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      ),
    onSuccess: () => toast(words.saved),
  });
}

/** Opens a paper that is already recorded on the deal. */
export function OpenPaper({ id }: { id: string }) {
  const { documents: words } = useWords();
  const open = useMutation({
    mutationFn: () => api('GET', `/documents/${id}/url`, documentLink),
    // It arrives as a download, so the page stays.
    onSuccess: ({ url }) => window.location.assign(url),
  });
  return (
    <div className="flex flex-col gap-2">
      <div>
        <Button
          size="sm"
          loading={open.isPending}
          onClick={() => open.mutate()}
          title={words.openNote}
        >
          <Download aria-hidden />
          {words.open}
        </Button>
      </div>
      <Failure error={open.error} />
    </div>
  );
}

export function Contracts({ deal: d }: { deal: Deal }) {
  const { deals: words } = useWords();
  if (!d.contracts.length && !d.can.contract) return null;
  return (
    <Panel title={words.contracts}>
      <div className="flex flex-col gap-4">
        {d.contracts.length > 0 && (
          <ul className="divide-y divide-line">
            {d.contracts.map((c, i) => (
              <li key={c.id} className="flex flex-col gap-1 py-2.5">
                <p className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{words.contractNo(c.no)}</span>
                  <span>
                    <Money piastres={c.value} />
                    {d.operation === 'rent' && ` ${words.perMonth}`}
                  </span>
                </p>
                <p className="text-caption text-muted">
                  {i === 0 ? words.valueChecked : words.replacedBy(d.contracts[0]!.no)} ·{' '}
                  {c.reviewedBy} · <DateText value={c.at} as="time" />
                </p>
                {c.endsOn && (
                  <p className="text-caption">
                    {words.endsOn}: <DateText value={c.endsOn} as="date" />
                  </p>
                )}
                {c.sessionNote && (
                  <p className="text-caption" dir="auto">
                    {words.session}: {c.sessionNote}
                  </p>
                )}
                <OpenPaper id={c.documentId} />
              </li>
            ))}
          </ul>
        )}
        {/* A new form for each version, so that nothing is carried over unseen. */}
        {d.can.contract && <AddContract key={d.contracts.length} deal={d} />}
      </div>
    </Panel>
  );
}

function AddContract({ deal: d }: { deal: Deal }) {
  const { deals: words } = useWords();
  const [open, setOpen] = useState(d.contracts.length === 0);
  const [paper, setPaper] = useState<DocumentView | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const send = useCommand(d.id);
  if (!open) {
    return (
      <div>
        <Button size="sm" onClick={() => setOpen(true)}>
          {words.newVersion}
        </Button>
      </div>
    );
  }
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const note = (form.get('note') as string).trim();
    send.mutate({
      path: '/contract-versions',
      body: {
        version: d.version,
        documentId: paper?.id,
        value: readPounds(form.get('pounds') as string) ?? '',
        valueReviewed: reviewed,
        endsOn: d.operation === 'rent' ? form.get('endsOn') : null,
        sessionNote: note || null,
      },
    });
  };
  return (
    <form onSubmit={save} className="flex flex-col gap-3">
      <DocumentSlot
        recordType="deal"
        recordId={d.id}
        kind="contract"
        document={paper}
        onChange={setPaper}
      />
      <TextField
        label={words.contractValue[d.operation]}
        name="pounds"
        inputMode="decimal"
        required
      />
      {d.operation === 'rent' && (
        <TextField label={words.endsOn} name="endsOn" type="date" required />
      )}
      <TextField label={words.sessionNote} name="note" minLength={3} maxLength={500} />
      <Checkbox
        label={words.reviewed}
        checked={reviewed}
        onChange={(e) => setReviewed(e.target.checked)}
      />
      <div>
        <Button
          type="submit"
          variant="primary"
          size="sm"
          loading={send.isPending}
          disabled={paper?.state !== 'available' || !reviewed}
        >
          {words.saveContract}
        </Button>
      </div>
      <Failure error={send.error} />
    </form>
  );
}

export function FirstPayment({ deal: d }: { deal: Deal }) {
  const { deals: words } = useWords();
  if (!d.payment && !d.can.payment) return null;
  return (
    <Panel title={words.firstPayment}>
      <div className="flex flex-col gap-3">
        {d.payment ? (
          <>
            <p>
              <Money piastres={d.payment.amount} /> ·{' '}
              <DateText value={d.payment.paidOn} as="date" />
            </p>
            <p className="text-caption text-muted">
              {d.payment.by} · <DateText value={d.payment.at} as="time" />
            </p>
            <OpenPaper id={d.payment.documentId} />
          </>
        ) : (
          <p className="text-caption text-muted">{words.paymentAbout}</p>
        )}
        {d.can.payment && <AddPayment key={d.payment?.documentId ?? 'first'} deal={d} />}
      </div>
    </Panel>
  );
}

function AddPayment({ deal: d }: { deal: Deal }) {
  const { deals: words } = useWords();
  const [paper, setPaper] = useState<DocumentView | null>(null);
  const [open, setOpen] = useState(!d.payment);
  const send = useCommand(d.id);
  if (!open) {
    return (
      <div>
        <Button size="sm" onClick={() => setOpen(true)}>
          {words.replacePayment}
        </Button>
      </div>
    );
  }
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    send.mutate({
      path: '/payment-proof',
      body: {
        version: d.version,
        documentId: paper?.id,
        amount: readPounds(form.get('amount') as string) ?? '',
        paidOn: form.get('paidOn'),
      },
    });
  };
  return (
    <form onSubmit={save} className="flex flex-col gap-3">
      <DocumentSlot
        recordType="deal"
        recordId={d.id}
        kind="payment_proof"
        document={paper}
        onChange={setPaper}
      />
      <TextField label={words.paymentAmount} name="amount" inputMode="decimal" required />
      <TextField label={words.paidOn} name="paidOn" type="date" required />
      <div>
        <Button
          type="submit"
          variant="primary"
          size="sm"
          loading={send.isPending}
          disabled={paper?.state !== 'available'}
        >
          {words.savePayment}
        </Button>
      </div>
      <Failure error={send.error} />
    </form>
  );
}

export function Completion({ deal: d }: { deal: Deal }) {
  if (d.stage === 'completed') return <Completed deal={d} />;
  if (d.stage === 'documentation') return <Confirm deal={d} />;
  return null;
}

function Confirm({ deal: d }: { deal: Deal }) {
  const { deals: words } = useWords();
  const send = useCommand(d.id);
  const last = d.contracts[0];
  // One key for this button: a retry on a bad line is the same confirmation.
  const [key] = useState(() => crypto.randomUUID());
  return (
    <Panel title={words.completion}>
      <div className="flex flex-col gap-3">
        <TwoPersonGate
          blockedBecause={
            d.can.confirm
              ? null
              : d.can.confirmBlock
                ? words.confirmBlocks[d.can.confirmBlock]
                : words.confirmByAnother
          }
          whoCan={words.whoConfirms}
        >
          <p className="text-caption text-muted">{words.confirmAbout}</p>
          <div>
            <Button
              variant="primary"
              loading={send.isPending}
              onClick={() =>
                send.mutate({
                  path: '/confirm-completion',
                  body: { version: d.version, contractVersionId: last?.id },
                  key,
                })
              }
            >
              {words.confirmCompletion}
            </Button>
          </div>
        </TwoPersonGate>
        <Failure error={send.error} />
      </div>
    </Panel>
  );
}

function Completed({ deal: d }: { deal: Deal }) {
  const { deals: words } = useWords();
  const [ending, setEnding] = useState(false);
  const send = useCommand(d.id);
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    send.mutate({
      path: '/early-termination',
      body: { version: d.version, on: form.get('on'), reason: form.get('reason') },
    });
  };
  return (
    <Panel title={words.completion}>
      <div className="flex flex-col gap-3">
        <KeyValues
          items={[
            { label: words.confirmedBy, value: d.confirmedBy },
            ...(d.leaseUntil
              ? [{ label: words.leaseUntil, value: <DateText value={d.leaseUntil} as="date" /> }]
              : []),
            ...(d.terminatedOn
              ? [
                  { label: words.endedOn, value: <DateText value={d.terminatedOn} as="date" /> },
                  { label: words.reason, value: d.terminationReason },
                ]
              : []),
          ]}
        />
        {d.operation === 'sale' && <p className="text-caption text-muted">{words.soldNote}</p>}
        {d.can.terminate &&
          (ending ? (
            <form onSubmit={save} className="flex flex-col gap-3">
              <TextField label={words.endedOn} name="on" type="date" required />
              <TextField label={words.reason} name="reason" required minLength={3} />
              <div className="flex gap-2">
                <Button type="submit" variant="primary" size="sm" loading={send.isPending}>
                  {words.saveEarlyEnd}
                </Button>
                <Button size="sm" onClick={() => setEnding(false)}>
                  {words.close}
                </Button>
              </div>
            </form>
          ) : (
            <div>
              <Button size="sm" onClick={() => setEnding(true)}>
                {words.earlyEnd}
              </Button>
            </div>
          ))}
        <Failure error={send.error} />
      </div>
    </Panel>
  );
}
