'use client';
import { type Deal, dealChanged, type DocumentView, readPounds } from '@madar/contracts';
import { Button, Checkbox, DateText, Ltr, Money, TextField, useToast } from '@madar/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useWords } from '../i18n/words';
import { api } from '../lib/api';
import { OpenPaper } from './deal-completion';
import { DocumentSlot } from './document-slot';
import { Failure } from './form-parts';

type Line = NonNullable<Deal['commission'][number]['line']>;

/** One command on money. Refreshes also after a refusal: what is shown may be old. */
function useMoney() {
  const { commission: words } = useWords();
  const client = useQueryClient();
  const toast = useToast();
  // The same key until it succeeds: sent again over a bad line, it is the same command.
  const [key, setKey] = useState(() => crypto.randomUUID());
  return useMutation({
    mutationFn: ({ path, body }: { path: string; body: unknown }) =>
      api('POST', path, dealChanged, body, { 'idempotency-key': key }),
    onSettled: () =>
      Promise.all(
        ['deal', 'deals', 'commissions'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      ),
    onSuccess: () => {
      setKey(crypto.randomUUID());
      toast(words.saved);
    },
  });
}

/** What was received and what waits, and what this person may do about it now. */
export function LineMoney({ deal: d, line: l }: { deal: Deal; line: Line }) {
  const { commission: words, join } = useWords();
  const paid = l.collected !== '0';
  return (
    <div className="flex flex-col gap-3">
      {l.approvedBy && <p className="text-caption text-muted">{words.approvedBy(l.approvedBy)}</p>}
      {paid && (
        <p>
          {words.collected}: <Money piastres={l.collected} />
        </p>
      )}
      {l.needsSettlement && (
        <p className="text-caption" role="status">
          {words.needsSettlement}
          {join}
          {l.proposed?.gross ? (
            <>
              {words.nowOwed}: <Money piastres={l.proposed.gross} />
            </>
          ) : (
            words.nothingOwed
          )}
        </p>
      )}
      {l.receipts.length > 0 && <Receipts line={l} />}
      {l.requests.map((r) => (
        <Request key={r.id} request={r} />
      ))}
      {l.can.approveBlock && <p className="text-caption">{words.blocks[l.can.approveBlock]}</p>}
      {l.can.approve && <Approve deal={d} line={l} />}
      {l.can.receiptBlock && <p className="text-caption">{words.blocks[l.can.receiptBlock]}</p>}
      {l.can.receipt && <Record key={l.receipts.length} deal={d} line={l} />}
      {l.can.settle.length > 0 && <Settle line={l} />}
    </div>
  );
}

/** BR-40: with the contract in view, the approver says that both things are true. */
function Approve({ deal: d, line: l }: { deal: Deal; line: Line }) {
  const { commission: words } = useWords();
  const [session, setSession] = useState(false);
  const [clause, setClause] = useState(false);
  const send = useMoney();
  const contract = d.contracts.find((c) => c.id === l.contractVersionId);
  return (
    <div className="flex flex-col gap-2">
      {contract && <OpenPaper id={contract.documentId} />}
      <Checkbox
        label={words.sessionConfirmed}
        checked={session}
        onChange={(e) => setSession(e.target.checked)}
      />
      <Checkbox
        label={words.clauseConfirmed}
        checked={clause}
        onChange={(e) => setClause(e.target.checked)}
      />
      <div>
        <Button
          variant="primary"
          size="sm"
          disabled={!session || !clause}
          loading={send.isPending}
          onClick={() =>
            send.mutate({
              path: `/commission-lines/${l.id}/approve`,
              body: {
                version: l.version,
                contractVersionId: l.contractVersionId,
                sessionConfirmed: session,
                clauseConfirmed: clause,
              },
            })
          }
        >
          {words.approve}
        </Button>
      </div>
      <Failure error={send.error} />
    </div>
  );
}

function Record({ deal: d, line: l }: { deal: Deal; line: Line }) {
  const { commission: words } = useWords();
  const [open, setOpen] = useState(false);
  const [paper, setPaper] = useState<DocumentView | null>(null);
  const send = useMoney();
  if (!open) {
    return (
      <div>
        <Button size="sm" onClick={() => setOpen(true)}>
          {words.record}
        </Button>
      </div>
    );
  }
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    send.mutate({
      path: `/commission-lines/${l.id}/receipts`,
      body: {
        contractVersionId: l.contractVersionId,
        amount: readPounds(form.get('amount') as string) ?? '',
        paidOn: form.get('paidOn'),
        method: form.get('method'),
        invoiceNo: form.get('invoiceNo'),
        documentId: paper?.id,
      },
    });
  };
  return (
    <form onSubmit={save} className="flex flex-col gap-3">
      <DocumentSlot
        recordType="deal"
        recordId={d.id}
        kind="receipt_proof"
        document={paper}
        onChange={setPaper}
      />
      <TextField label={words.amount} name="amount" inputMode="decimal" required />
      <TextField label={words.paidOn} name="paidOn" type="date" required />
      <TextField label={words.method} name="method" required minLength={2} maxLength={60} />
      <TextField label={words.invoiceNo} name="invoiceNo" required maxLength={60} />
      <div className="flex gap-2">
        <Button
          type="submit"
          variant="primary"
          size="sm"
          loading={send.isPending}
          disabled={paper?.state !== 'available'}
        >
          {words.saveReceipt}
        </Button>
        <Button size="sm" onClick={() => setOpen(false)}>
          {words.close}
        </Button>
      </div>
      <Failure error={send.error} />
    </form>
  );
}

/** A reason and one button: used to ask for a reversal. */
function Reverse({ receiptId }: { receiptId: string }) {
  const { commission: words } = useWords();
  const [open, setOpen] = useState(false);
  const send = useMoney();
  if (!open) {
    return (
      <div>
        <Button size="sm" onClick={() => setOpen(true)}>
          {words.reverse}
        </Button>
      </div>
    );
  }
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const reason = new FormData(e.currentTarget).get('reason');
    send.mutate({ path: `/receipts/${receiptId}/reversals`, body: { reason } });
  };
  return (
    <form onSubmit={save} className="flex flex-col gap-2">
      <TextField label={words.reason} name="reason" required minLength={3} maxLength={500} />
      <p className="text-caption text-muted">{words.reverseNote}</p>
      <div>
        <Button type="submit" size="sm" loading={send.isPending}>
          {words.askReversal}
        </Button>
      </div>
      <Failure error={send.error} />
    </form>
  );
}

function Receipts({ line: l }: { line: Line }) {
  const { commission: words, join } = useWords();
  return (
    <ul className="divide-y divide-line">
      {l.receipts.map((r) => (
        <li key={r.id} className="flex flex-col gap-1 py-2">
          <p className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {words.receiptKinds[r.kind]}
              {join}
              <Ltr>{r.refNo}</Ltr>
            </span>
            <span className="font-medium">
              <Money piastres={r.amount} />
            </span>
          </p>
          <p className="text-caption text-muted">
            <DateText value={r.paidOn} as="date" />
            {join}
            {r.by}
            {r.invoiceNo && (
              <>
                {join}
                {words.invoiceNo}: <Ltr>{r.invoiceNo}</Ltr>
                {join}
                <span dir="auto">{r.method}</span>
              </>
            )}
          </p>
          {r.documentId && <OpenPaper id={r.documentId} />}
          {r.canReverse && <Reverse receiptId={r.id} />}
        </li>
      ))}
    </ul>
  );
}

function Request({ request: r }: { request: Line['requests'][number] }) {
  const { commission: words, join } = useWords();
  const send = useMoney();
  const decide = (approve: boolean) =>
    send.mutate({ path: `/money-back-requests/${r.id}/decision`, body: { approve } });
  return (
    <div className="flex flex-col gap-2">
      <p>
        {words.waitingKinds[r.kind]}: <Money piastres={r.amount} />
      </p>
      <p className="text-caption text-muted">
        {r.by}
        {join}
        <span dir="auto">{r.reason}</span>
      </p>
      {r.canDecide ? (
        <div className="flex gap-2">
          <Button variant="primary" size="sm" loading={send.isPending} onClick={() => decide(true)}>
            {words.agree}
          </Button>
          {r.kind === 'reversal' && (
            <Button size="sm" disabled={send.isPending} onClick={() => decide(false)}>
              {words.refuse}
            </Button>
          )}
        </div>
      ) : (
        <p className="text-caption">{words.secondPerson}</p>
      )}
      <Failure error={send.error} />
    </div>
  );
}

/** D-03. */
function Settle({ line: l }: { line: Line }) {
  const { commission: words } = useWords();
  const send = useMoney();
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement;
    send.mutate({
      path: `/commission-lines/${l.id}/settlement`,
      body: {
        version: l.version,
        decision: submitter.value,
        reason: new FormData(e.currentTarget).get('reason'),
      },
    });
  };
  return (
    <form onSubmit={save} className="flex flex-col gap-2">
      <TextField label={words.reason} name="reason" required minLength={3} maxLength={500} />
      <ul className="text-caption text-muted">
        {l.can.settle.map((option) => (
          <li key={option}>{words.decisionAbout[option]}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        {l.can.settle.map((option) => (
          <Button key={option} type="submit" value={option} size="sm" loading={send.isPending}>
            {words.decisions[option]}
          </Button>
        ))}
      </div>
      <Failure error={send.error} />
    </form>
  );
}
