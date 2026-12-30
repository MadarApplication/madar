'use client';
import {
  type Prospect,
  PROSPECT_OUTCOMES,
  type ProspectKind,
  prospectChanged,
  prospectPage,
  PROSPECTS_PAGE_SIZE,
  threadAdded,
  threadRequest,
} from '@madar/contracts';
import {
  Button,
  EmptyState,
  Ltr,
  PageBody,
  Panel,
  Segmented,
  SelectField,
  StatusTag,
  TextAreaField,
  TextField,
  useToast,
} from '@madar/ui';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { useWords } from '../i18n/words';
import { api } from '../lib/api';
import { Failure } from './form-parts';
import { AddProperty } from './property-form';
import { useMe } from './staff-shell';
import { localPhone, useReference } from './staff-view';

/** Referrals in the inbox, and adverts found elsewhere beside the add form (BR-33, BR-75). */
export function ProspectPanel({ kind }: { kind: ProspectKind }) {
  const { prospects: words } = useWords();
  const [state, setState] = useState<'open' | 'closed'>('open');
  const [page, setPage] = useState(1);
  const { data, error } = useQuery({
    queryKey: ['prospects', kind, state, page],
    queryFn: () => api('GET', `/prospects?kind=${kind}&state=${state}&page=${page}`, prospectPage),
    placeholderData: keepPreviousData,
  });
  const title = kind === 'referral' ? words.referrals : words.threads;
  return (
    <Panel title={title}>
      <div className="flex flex-col gap-3">
        <p className="text-caption text-muted">
          {kind === 'referral' ? words.referralsIntro : words.threadsIntro}
        </p>
        <Segmented
          label={words.stateLabel}
          value={state}
          options={[
            { value: 'open', label: words.open },
            { value: 'closed', label: words.closed },
          ]}
          onChange={(next) => {
            setState(next === 'closed' ? 'closed' : 'open');
            setPage(1);
          }}
        />
        {!data ? (
          error && <Failure error={error} />
        ) : data.items.length === 0 ? (
          <EmptyState title={words.none} />
        ) : (
          <ul aria-label={title} className="divide-y divide-line">
            {data.items.map((p) => (
              <Item key={p.id} kind={kind} prospect={p} />
            ))}
          </ul>
        )}
        {data && data.total > PROSPECTS_PAGE_SIZE && (
          <Pages page={page} total={data.total} onPage={setPage} />
        )}
      </div>
    </Panel>
  );
}

function Pages({
  page,
  total,
  onPage,
}: {
  page: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const last = Math.ceil(total / PROSPECTS_PAGE_SIZE);
  return (
    <div className="flex items-center gap-2">
      <Button size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        ‹
      </Button>
      <Ltr>
        {page} / {last}
      </Ltr>
      <Button size="sm" disabled={page >= last} onClick={() => onPage(page + 1)}>
        ›
      </Button>
    </div>
  );
}

function Item({ kind, prospect: p }: { kind: ProspectKind; prospect: Prospect }) {
  const { prospects: words, join } = useWords();
  const client = useQueryClient();
  const toast = useToast();
  const decide = useMutation({
    mutationFn: (outcome: string) =>
      api('POST', `/prospects/${p.id}/outcome`, prospectChanged, { version: p.version, outcome }),
    onSettled: () => client.invalidateQueries({ queryKey: ['prospects'] }),
    onSuccess: () => toast(words.saved),
  });
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const chosen = new FormData(e.currentTarget).get('outcome');
    if (typeof chosen === 'string') decide.mutate(chosen);
  };
  const open = p.state === 'new' || p.state === 'contacted' || p.state === 'agreed';
  const outcomes = PROSPECT_OUTCOMES.filter(
    (o) => o === 'refused' || (o === 'agreed' ? p.state !== 'agreed' : p.state === 'new'),
  );
  return (
    <li aria-label={p.refNo} className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">
          <Ltr>{p.refNo}</Ltr>
          {join}
          {[p.type, p.areaName].join(join)}
        </span>
        <StatusTag tone={p.state === 'agreed' ? 'success' : 'neutral'}>
          {words.states[p.state]}
        </StatusTag>
      </div>
      {(p.ownerName || p.ownerPhone) && (
        <p>
          {words.owner}: {p.ownerName} {p.ownerPhone && <Ltr>{localPhone(p.ownerPhone)}</Ltr>}
        </p>
      )}
      {p.referrer && (
        <p className="text-caption text-muted">
          {words.referrer}: {p.referrer.name}{' '}
          {p.referrer.phone && <Ltr>{localPhone(p.referrer.phone)}</Ltr>}
        </p>
      )}
      {(p.foundWhere || p.notes) && (
        <p className="text-caption text-muted">
          {[p.foundWhere, p.notes].filter(Boolean).join(join)}
        </p>
      )}
      {p.link && (
        <a className="underline" href={p.link} target="_blank" rel="noreferrer noopener">
          <Ltr className="text-caption break-all">{p.link}</Ltr>
        </a>
      )}
      {p.firstRef && <p className="text-caption text-muted">{words.firstFrom(p.firstRef)}</p>}
      {open && p.can.decide && (
        <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
          <SelectField
            // Never preselected: what the owner said is the person's own choice.
            key={p.version}
            label={words.outcome}
            name="outcome"
            required
            defaultValue=""
            options={[
              { value: '', label: words.chooseOutcome },
              ...outcomes.map((value) => ({ value, label: words.outcomes[value] })),
            ]}
          />
          <Button type="submit" size="sm" loading={decide.isPending}>
            {words.record}
          </Button>
        </form>
      )}
      <Failure error={decide.error} />
      {p.can.draft && (
        <Link className="underline" href={`/collect?kind=${kind}&from=${p.id}`}>
          {words.addProperty}
        </Link>
      )}
      {p.propertyId && (
        <Link className="underline" href={`/properties/${p.propertyId}`}>
          {words.openProperty}
        </Link>
      )}
    </li>
  );
}

/** The collector's page: the add form, then the adverts they keep. */
export function CollectScreen({ from, kind }: { from: string | undefined; kind: ProspectKind }) {
  const { permissions } = useMe();
  const { data, error } = useQuery({
    queryKey: ['prospects', kind, from],
    queryFn: () => api('GET', `/prospects?kind=${kind}&id=${from}`, prospectPage),
    enabled: !!from,
  });
  if (from) {
    // The form takes its first values once, so it waits for them.
    if (!data) return error && <Failure error={error} />;
    const record = data.items.find((p) => p.can.draft);
    // Never the ordinary form in its place: that would add a second property, under another source.
    return record ? <AddProperty from={record} /> : <NotDraftable record={data.items[0]} />;
  }
  return (
    <AddProperty
      below={
        'property.create' in permissions && (
          <div className="flex flex-col gap-4">
            <AddThread />
            <ProspectPanel kind="thread" />
          </div>
        )
      }
    />
  );
}

function NotDraftable({ record }: { record: Prospect | undefined }) {
  const { prospects: words } = useWords();
  return (
    <PageBody>
      <Panel>
        <div className="flex flex-col gap-2">
          <p>{words.gone}</p>
          {record?.propertyId && (
            <Link className="underline" href={`/properties/${record.propertyId}`}>
              {words.openProperty}
            </Link>
          )}
          <Link className="underline" href="/inbox">
            {words.back}
          </Link>
        </div>
      </Panel>
    </PageBody>
  );
}

function AddThread() {
  const { prospects: words } = useWords();
  const me = useMe();
  const reference = useReference();
  const client = useQueryClient();
  const toast = useToast();
  // One key for each advert, however often it is sent.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [open, setOpen] = useState(false);
  const [issues, setIssues] = useState<Record<string, string>>({});
  const add = useMutation({
    mutationFn: (body: object) =>
      api('POST', '/threads', threadAdded, body, { 'idempotency-key': key }),
    onSuccess: async ({ firstRef }) => {
      setKey(crypto.randomUUID());
      await client.invalidateQueries({ queryKey: ['prospects'] });
      toast(firstRef ? words.repeated(firstRef) : words.saved);
    },
  });
  if (!reference) return null;
  // Closed until asked for: the page is first for the property in front of the collector.
  if (!open) {
    return (
      <div>
        <Button onClick={() => setOpen(true)}>{words.add}</Button>
      </div>
    );
  }
  const areas =
    me.permissions['property.create'] === 'all'
      ? reference.areas
      : reference.areas.filter((a) => me.areas.includes(a.code));
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const d = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const body = {
      type: d.type,
      areaId: d.areaId,
      foundWhere: d.foundWhere,
      link: d.link?.trim() || null,
      ownerName: d.ownerName?.trim() || null,
      ownerPhone: d.ownerPhone?.trim() || null,
      notes: d.notes?.trim() || null,
    };
    const checked = threadRequest.safeParse(body);
    setIssues(
      Object.fromEntries((checked.error?.issues ?? []).map((i) => [String(i.path[0]), i.message])),
    );
    if (checked.success) add.mutate(body, { onSuccess: () => form.reset() });
  };
  return (
    <Panel title={words.add}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label={words.type}
            name="type"
            error={issues.type}
            options={[
              { value: '', label: words.choose },
              ...reference.propertyTypes.map((t) => ({ value: t.code, label: t.nameAr })),
            ]}
          />
          <SelectField
            label={words.area}
            name="areaId"
            error={issues.areaId}
            options={[
              { value: '', label: words.choose },
              ...areas.map((a) => ({ value: a.id, label: a.nameAr })),
            ]}
          />
        </div>
        <TextField label={words.foundWhere} name="foundWhere" error={issues.foundWhere} />
        <TextField label={words.link} name="link" type="url" dir="ltr" error={issues.link} />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label={words.ownerName} name="ownerName" error={issues.ownerName} />
          <TextField
            label={words.ownerPhone}
            name="ownerPhone"
            inputMode="tel"
            dir="ltr"
            error={issues.ownerPhone}
          />
        </div>
        <TextAreaField label={words.notes} name="notes" error={issues.notes} />
        <div>
          <Button type="submit" size="sm" loading={add.isPending}>
            {words.add}
          </Button>
        </div>
        <Failure error={add.error} />
      </form>
    </Panel>
  );
}
