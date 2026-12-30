'use client';
import {
  assignees,
  CLOSE_REASONS,
  CONTACT_KINDS,
  type Lead,
  lead as leadSchema,
  leadChanged,
  STAFF_ACK_METHODS,
} from '@madar/contracts';
import {
  Button,
  Columns,
  DateText,
  ErrorState,
  KeyValues,
  Loading,
  Ltr,
  Money,
  Notice,
  PageBody,
  Panel,
  RecordHeader,
  SelectField,
  Skeleton,
  StatusTag,
  TextAreaField,
  TextField,
  useToast,
} from '@madar/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, type ReactNode, useState } from 'react';
import { useFailureText, useWords } from '../i18n/words';
import { api, ApiFailure } from '../lib/api';
import { Failure } from './form-parts';
import { LeadDeals } from './lead-deals';
import { LeadViewing } from './lead-viewing';
import { listingTitle } from './public-listing-text';
import { localPhone } from './staff-view';

export function LeadRecord({ id }: { id: string }) {
  const failureText = useFailureText();
  const { data, error, refetch } = useQuery({
    queryKey: ['lead', id],
    queryFn: () => api('GET', `/leads/${id}`, leadSchema),
  });
  if (data) return <Record lead={data} />;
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

/** Sends one command, reloads what is shown, and only then says that it is done. */
function useSend(leadId: string) {
  const client = useQueryClient();
  const toast = useToast();
  const { inbox: words } = useWords();
  return useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown }) =>
      api('POST', `/leads/${leadId}${path}`, leadChanged, body),
    onSettled: () =>
      Promise.all(
        ['lead', 'leads', 'notifications'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      ),
    onSuccess: () => toast(words.saved),
  });
}

/** A short form: what is typed is read when it is sent, and kept if the server refuses it. */
function SmallForm({
  action,
  send,
  body,
  path,
  children,
}: {
  action: string;
  send: ReturnType<typeof useSend>;
  path: string;
  body: (data: Record<string, string>) => unknown;
  children: ReactNode;
}) {
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
    send.mutate({ path, body: body(data) }, { onSuccess: () => form.reset() });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {children}
      <div>
        <Button type="submit" size="sm" loading={send.isPending}>
          {action}
        </Button>
      </div>
      <Failure error={send.error} />
    </form>
  );
}

function Record({ lead: l }: { lead: Lead }) {
  const { inbox: words, join } = useWords();
  return (
    <PageBody>
      <div className="flex flex-col gap-4">
        <RecordHeader
          title={l.name}
          subtitle={
            <span>
              <Ltr>{l.refNo}</Ltr>
              {join}
              {words.kinds[l.kind]}
              {join}
              {words.sources[l.source]}
            </span>
          }
          status={
            <StatusTag tone={l.stage === 'closed' ? 'neutral' : 'success'}>
              {words.stages[l.stage]}
              {l.closeReason && `${join}${words.reasons[l.closeReason]}`}
            </StatusTag>
          }
        />
        <Columns>
          <div className="flex min-w-0 flex-col gap-4">
            {l.listing && <Evidence lead={l} />}
            {l.priorKnowledge && <Claim lead={l} />}
            <LeadViewing lead={l} />
            <LeadDeals leadId={l.id} />
            <History lead={l} />
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <Client lead={l} />
            <Wanted lead={l} />
            <Actions lead={l} />
          </div>
        </Columns>
      </div>
    </PageBody>
  );
}

function Client({ lead: l }: { lead: Lead }) {
  const { inbox: words } = useWords();
  return (
    <Panel title={words.client}>
      <KeyValues
        items={[
          {
            label: words.phone,
            value: l.phone ? <Ltr>{localPhone(l.phone)}</Ltr> : words.nobody,
          },
          { label: words.verified, value: l.verifiedAt ? words.yes : words.no },
          ...(l.knownName && l.knownName !== l.name
            ? [{ label: words.knownName, value: l.knownName }]
            : []),
          { label: words.assignee, value: l.assignee ?? words.nobody },
          {
            label: words.followUp,
            value: l.nextFollowUp ? <DateText value={l.nextFollowUp} /> : words.nothingSet,
          },
        ]}
      />
    </Panel>
  );
}

function Wanted({ lead: l }: { lead: Lead }) {
  const { inbox: words, join } = useWords();
  const r = l.request;
  return (
    <Panel title={words.wanted}>
      {l.listing && (
        <p>
          <a
            className="font-medium text-accent-text underline"
            href={`/listings/${l.listing.slug}`}
            target="_blank"
            rel="noreferrer"
          >
            <bdi dir="rtl">{listingTitle(l.listing)}</bdi>
          </a>
        </p>
      )}
      {r && (
        <KeyValues
          items={[
            { label: words.types, value: r.types.join(join) || words.anyType },
            { label: words.area, value: r.areas.join(join) || words.anyArea },
            {
              label: words.size,
              value: [r.minArea, r.maxArea].some(Boolean)
                ? `${r.minArea ?? '…'} – ${r.maxArea ?? '…'}`
                : words.nothingSet,
            },
            {
              label: words.budget,
              value: r.budget ? <Money piastres={r.budget} /> : words.nothingSet,
            },
            { label: words.activity, value: r.activity ?? words.nothingSet },
            { label: words.start, value: r.start ?? words.nothingSet },
          ]}
        />
      )}
    </Panel>
  );
}

/** The acknowledgment and what it protects (BR-13, BR-48). The text is the one the client saw. */
function Evidence({ lead: l }: { lead: Lead }) {
  const { inbox: words } = useWords();
  const send = useSend(l.id);
  const a = l.acknowledgment;
  const p = l.protection;
  return (
    <Panel title={words.evidence}>
      <div className="flex flex-col gap-3">
        <p className="flex flex-wrap gap-2">
          <StatusTag tone={a?.state === 'completed' ? 'success' : 'warning'}>
            {a ? words.ackStates[a.state] : words.noAck}
          </StatusTag>
          {p && (
            <StatusTag tone={p.state === 'active' ? 'success' : 'warning'}>
              {words.protections[p.state]}
            </StatusTag>
          )}
        </p>
        {p && (p.state === 'active' || p.state === 'provisional') && (
          <p className="text-caption text-muted">
            {p.state === 'active' ? words.until : words.lapsesOn}{' '}
            <DateText value={p.state === 'active' ? p.endsAt : p.provisionalUntil} />
          </p>
        )}
        {a && (
          <>
            <p
              dir="rtl"
              lang="ar"
              className="rounded-control bg-sunken p-3 text-caption whitespace-pre-line"
            >
              {a.body}
            </p>
            {a.state === 'pending' && a.message && (
              <p className="text-caption text-muted">
                {words.message} {words.messageStates[a.message] ?? a.message}
              </p>
            )}
            {a.method && (
              <p className="text-caption text-muted">
                {words.methods[a.method]}
                {a.note && ` — ${a.note}`}
              </p>
            )}
          </>
        )}
        {l.can.sendAck && (
          <div>
            <Button
              size="sm"
              loading={send.isPending}
              onClick={() => send.mutate({ path: '/acknowledgment/send' })}
            >
              {words.sendAgain}
            </Button>
          </div>
        )}
        {l.can.completeAck && (
          <SmallForm
            action={words.complete}
            send={send}
            path="/acknowledgment/complete"
            body={(d) => ({ method: d.method, note: d.note })}
          >
            <SelectField
              label={words.method}
              name="method"
              options={STAFF_ACK_METHODS.map((value) => ({ value, label: words.methods[value] }))}
            />
            <TextField label={words.proof} hint={words.proofHint} name="note" required />
          </SmallForm>
        )}
        {!l.can.completeAck && <Failure error={send.error} />}
      </div>
    </Panel>
  );
}

function Claim({ lead: l }: { lead: Lead }) {
  const { inbox: words } = useWords();
  const send = useSend(l.id);
  const [accept, setAccept] = useState(false);
  const claim = l.priorKnowledge!;
  return (
    <Panel title={words.claim}>
      <div className="flex flex-col gap-3">
        <Notice tone="warning" title={words.claimStates[claim.state]}>
          <p>{claim.statement}</p>
          {claim.reason && <p>{claim.reason}</p>}
        </Notice>
        {claim.state === 'pending' && l.can.decideClaim && (
          <SmallForm
            action={words.decide}
            send={send}
            path="/prior-knowledge"
            body={(d) => ({ accept, reason: d.reason })}
          >
            <SelectField
              label={words.decision}
              value={accept ? '1' : '0'}
              onChange={(e) => setAccept(e.target.value === '1')}
              options={[
                { value: '0', label: words.refuse },
                { value: '1', label: words.accept },
              ]}
            />
            <TextField label={words.reason} name="reason" required />
          </SmallForm>
        )}
      </div>
    </Panel>
  );
}

function Actions({ lead: l }: { lead: Lead }) {
  const { inbox: words } = useWords();
  const qualify = useSend(l.id);
  const assign = useSend(l.id);
  const close = useSend(l.id);
  const people = useQuery({
    queryKey: ['assignees'],
    queryFn: () => api('GET', '/lead-assignees', assignees),
    enabled: l.can.assign,
  });
  if (!l.can.write && !l.can.assign && !l.can.qualify) return null;
  return (
    <Panel title={words.actions}>
      <div className="flex flex-col gap-5">
        {l.can.qualify && (
          <div className="flex flex-col gap-2">
            <Button
              variant="primary"
              loading={qualify.isPending}
              onClick={() =>
                qualify.mutate({ path: '/qualify', body: { version: l.version, note: null } })
              }
            >
              {words.qualify}
            </Button>
            <Failure error={qualify.error} />
          </div>
        )}
        {l.can.assign && people.data && (
          <SmallForm
            action={words.assign}
            send={assign}
            path="/assign"
            body={(d) => ({ staffId: d.staffId })}
          >
            <SelectField
              label={words.assignTo}
              name="staffId"
              defaultValue={l.assigneeId ?? ''}
              required
              options={[
                // Nobody is preselected for a request that no one has yet.
                ...(l.assigneeId ? [] : [{ value: '', label: words.choose }]),
                ...people.data.people.map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
          </SmallForm>
        )}
        {l.can.write && (
          <SmallForm
            action={words.close}
            send={close}
            path="/close"
            body={(d) => ({ version: l.version, reason: d.reason, note: d.note?.trim() || null })}
          >
            <SelectField
              label={words.closeReason}
              name="reason"
              required
              options={[
                { value: '', label: words.chooseReason },
                ...CLOSE_REASONS.map((value) => ({ value, label: words.reasons[value] })),
              ]}
            />
            <TextField label={words.note} name="note" />
          </SmallForm>
        )}
      </div>
    </Panel>
  );
}

function History({ lead: l }: { lead: Lead }) {
  const { inbox: words } = useWords();
  const send = useSend(l.id);
  return (
    <Panel title={words.history}>
      <div className="flex flex-col gap-4">
        {l.can.write && (
          <SmallForm
            action={words.log}
            send={send}
            path="/activities"
            body={(d) => ({
              kind: d.kind,
              body: d.body?.trim() || null,
              followUp: d.followUp || null,
            })}
          >
            <div className="grid gap-3 md:grid-cols-2">
              <SelectField
                label={words.what}
                name="kind"
                options={CONTACT_KINDS.map((value) => ({ value, label: words.activities[value] }))}
              />
              <TextField
                label={words.followUp}
                type="date"
                name="followUp"
                defaultValue={l.nextFollowUp ?? ''}
              />
            </div>
            <TextAreaField label={words.note} name="body" rows={2} />
          </SmallForm>
        )}
        {l.activities.length === 0 && <p className="text-muted">{words.noHistory}</p>}
        <ul className="divide-y divide-line">
          {l.activities.map((x) => (
            <li key={x.id} className="py-2.5">
              <p className="font-medium">{words.activities[x.kind]}</p>
              {x.body && <p>{x.body}</p>}
              <p className="text-caption text-muted">
                {x.by ?? words.fromSite} · <DateText value={x.at} />
              </p>
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}
