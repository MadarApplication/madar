'use client';
import {
  COST_KINDS,
  dealChanged,
  dealEconomics,
  type DealEconomics,
  readPounds,
} from '@madar/contracts';
import { Button, KeyValues, Money, Panel, SelectField, TextField, useToast } from '@madar/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useWords } from '../i18n/words';
import { api } from '../lib/api';
import { Failure } from './form-parts';

/** Specification 1.3: what one deal brings and what it cost. */
export function DealEconomicsPanel({ dealId }: { dealId: string }) {
  const { sales: words } = useWords();
  const { data, error } = useQuery({
    queryKey: ['deal', dealId, 'economics'],
    queryFn: () => api('GET', `/deals/${dealId}/economics`, dealEconomics),
  });
  if (error) return <Failure error={error} />;
  if (!data) return null;
  const figure = (value: string | null) => (value === null ? '—' : <Money piastres={value} />);
  return (
    <Panel title={words.economics}>
      <KeyValues
        items={[
          { label: words.revenue, value: figure(data.revenue) },
          { label: words.cost, value: figure(data.costTotal) },
          { label: words.contribution, value: figure(data.contribution) },
          { label: words.received, value: figure(data.collected) },
        ]}
      />
      {data.unpriced > 0 && <p className="text-caption">{words.unpriced(data.unpriced)}</p>}
      <Costs dealId={dealId} costs={data.costs} />
      {data.canWrite && <AddCost dealId={dealId} />}
    </Panel>
  );
}

/** One command on costs, with the same key until it succeeds. */
function useCost(dealId: string, done?: () => void) {
  const { sales: words } = useWords();
  const client = useQueryClient();
  const toast = useToast();
  const [key, setKey] = useState(() => crypto.randomUUID());
  return useMutation({
    mutationFn: ({ path, body }: { path: string; body: unknown }) =>
      api('POST', path, dealChanged, body, { 'idempotency-key': key }),
    onSettled: () => client.invalidateQueries({ queryKey: ['deal', dealId, 'economics'] }),
    onSuccess: () => {
      setKey(crypto.randomUUID());
      toast(words.saved);
      done?.();
    },
  });
}

function Costs({ dealId, costs }: { dealId: string; costs: DealEconomics['costs'] }) {
  const { sales: words, join } = useWords();
  if (costs.length === 0) return null;
  return (
    <ul className="mt-3 divide-y divide-line">
      {costs.map((c) => (
        <li key={c.id} className="flex flex-col gap-1 py-2">
          <p className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {words.costKinds[c.kind]}
              {c.reversal && `${join}${words.reversed}`}
            </span>
            <span className="font-medium">
              <Money piastres={c.reversal ? `-${c.amount}` : c.amount} />
            </span>
          </p>
          <p className="text-caption text-muted">
            {c.by}
            {c.note && (
              <>
                {join}
                <span dir="auto">{c.note}</span>
              </>
            )}
          </p>
          {c.canReverse && <Reverse dealId={dealId} costId={c.id} />}
        </li>
      ))}
    </ul>
  );
}

function Reverse({ dealId, costId }: { dealId: string; costId: string }) {
  const { sales: words } = useWords();
  const [open, setOpen] = useState(false);
  const send = useCost(dealId);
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
    send.mutate({ path: `/deal-costs/${costId}/reversals`, body: { reason } });
  };
  return (
    <form onSubmit={save} className="flex flex-col gap-2">
      <TextField label={words.reason} name="reason" required minLength={3} maxLength={300} />
      <div>
        <Button type="submit" size="sm" loading={send.isPending}>
          {words.reverse}
        </Button>
      </div>
      <Failure error={send.error} />
    </form>
  );
}

function AddCost({ dealId }: { dealId: string }) {
  const { sales: words } = useWords();
  const [round, setRound] = useState(0);
  const send = useCost(dealId, () => setRound((n) => n + 1));
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    send.mutate({
      path: `/deals/${dealId}/costs`,
      body: {
        kind: form.get('kind'),
        amount: readPounds(form.get('amount') as string) ?? '',
        note: (form.get('note') as string).trim() || null,
      },
    });
  };
  return (
    <form key={round} onSubmit={save} className="mt-3 flex flex-col gap-3">
      <SelectField
        label={words.costKind}
        name="kind"
        options={COST_KINDS.map((value) => ({ value, label: words.costKinds[value] }))}
      />
      <TextField label={words.costAmount} name="amount" inputMode="decimal" required />
      <TextField label={words.note} name="note" maxLength={300} />
      <div>
        <Button type="submit" size="sm" loading={send.isPending}>
          {words.addCost}
        </Button>
      </div>
      <Failure error={send.error} />
    </form>
  );
}
