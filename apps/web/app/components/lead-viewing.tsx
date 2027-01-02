'use client';
import {
  type Lead,
  leadViewings,
  type LeadViewings,
  referenceResponse,
  VIEWING_CANCEL_REASONS,
  type Viewing,
  viewingChanged,
} from '@madar/contracts';
import {
  Button,
  Ltr,
  Notice,
  Panel,
  SelectField,
  StatusTag,
  TextField,
  formatDate,
  useLang,
  useToast,
} from '@madar/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, type ReactNode, useState } from 'react';
import { useWords } from '../i18n/words';
import { api } from '../lib/api';
import { Failure } from './form-parts';
import { cairoDayOf, cairoTimeOf } from './viewing-text';

/** The viewings of one request: the next one, what to do about it, and the ones before. */
export function LeadViewing({ lead: l }: { lead: Lead }) {
  const { viewings: words } = useWords();
  const lang = useLang();
  const { data, error } = useQuery({
    queryKey: ['lead', l.id, 'viewings'],
    queryFn: () => api('GET', `/leads/${l.id}/viewings`, leadViewings),
  });
  if (!data) return error && <Failure error={error} />;
  const open = data.viewings.find((v) => v.state === 'scheduled');
  const past = data.viewings.filter((v) => v.state !== 'scheduled');
  if (!open && past.length === 0 && !data.can.schedule && !data.can.release) return null;
  return (
    <Panel title={words.viewing}>
      <div className="flex flex-col gap-4">
        {data.siteAccess && <Access access={data.siteAccess} />}
        {open && (
          <Open viewing={open} lead={l} can={data.can} problem={data.siteAccess?.problem ?? null} />
        )}
        {!open && data.can.schedule && <Schedule lead={l} needsListing={data.can.needsListing} />}
        {!open && data.can.propose && (
          // Read again when the owner sends times, so that the form starts from them.
          <Propose
            key={data.ownerTimes?.join() ?? ''}
            lead={l}
            proposal={data.proposal}
            ownerTimes={data.ownerTimes}
          />
        )}
        {data.can.release && <Release lead={l} release={data.release} />}
        {past.length > 0 && (
          <ul className="divide-y divide-line">
            {past.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                {v.exceptionNote && (
                  <p className="order-last basis-full text-caption text-muted" dir="auto">
                    {words.exception}: {v.exceptionNote}
                  </p>
                )}
                <span>{formatDate(v.startsAt, lang, 'time')}</span>
                <StatusTag tone={v.state === 'attended' ? 'success' : 'neutral'}>
                  {words.states[v.state]}
                  {v.cancelReason && ` — ${words.reasons[v.cancelReason]}`}
                </StatusTag>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

function useCommand(leadId: string) {
  const client = useQueryClient();
  const toast = useToast();
  const { viewings: words } = useWords();
  return useMutation({
    mutationFn: ({ path, body }: { path: string; body: unknown }) =>
      api('POST', path, viewingChanged, body),
    // A wrong code changes what is shown too: one try fewer.
    onSettled: () =>
      Promise.all(
        [['lead', leadId], ['leads'], ['viewings']].map((queryKey) =>
          client.invalidateQueries({ queryKey }),
        ),
      ),
    onSuccess: () => toast(words.saved),
  });
}

function CommandForm({
  action,
  command,
  path,
  body,
  primary,
  children,
}: {
  action: string;
  command: ReturnType<typeof useCommand>;
  path: string;
  body: (data: Record<string, string>) => unknown;
  primary?: boolean;
  children: ReactNode;
}) {
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
    command.mutate({ path, body: body(data) }, { onSuccess: () => form.reset() });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {children}
      <div>
        <Button
          type="submit"
          size="sm"
          loading={command.isPending}
          {...(primary && { variant: 'primary' as const })}
        >
          {action}
        </Button>
      </div>
      <Failure error={command.error} />
    </form>
  );
}

/** What the owner allows (BR-31), before a time is set or somebody is let in. */
function Access({ access: a }: { access: NonNullable<LeadViewings['siteAccess']> }) {
  const { viewings: words, join } = useWords();
  const lang = useLang();
  return (
    <Notice
      tone={a.stopped || a.expired ? 'warning' : 'info'}
      title={a.stopped ? words.accessStopped : a.expired ? words.accessExpired : words.access}
    >
      <p>
        {a.personName ?? words.accessErased}
        {a.personPhone && (
          <>
            {join}
            <Ltr>{a.personPhone.replace('+20', '0')}</Ltr>
          </>
        )}
      </p>
      <p>
        {a.days.map((d) => words.weekdays[d]).join(join)}
        {join}
        <Ltr>
          {a.from}–{a.to}
        </Ltr>
        {join}
        {words.accessUntil(formatDate(a.expiresOn, lang))}
      </p>
    </Notice>
  );
}

/** The time is what a clock in Cairo shows. */
function When({ viewing }: { viewing?: Viewing }) {
  const { viewings: words } = useWords();
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label={words.date}
          type="date"
          name="date"
          min={cairoDayOf(new Date())}
          defaultValue={viewing ? cairoDayOf(viewing.startsAt) : ''}
          required
        />
        <TextField
          label={words.time}
          type="time"
          name="time"
          defaultValue={viewing ? cairoTimeOf(viewing.startsAt) : ''}
          required
        />
      </div>
      <TextField
        label={words.meetingPoint}
        hint={words.meetingPointHint}
        name="meetingPoint"
        defaultValue={viewing?.meetingPoint ?? ''}
        minLength={3}
        required
      />
    </>
  );
}

function Schedule({ lead: l, needsListing }: { lead: Lead; needsListing: boolean }) {
  const { viewings: words } = useWords();
  const command = useCommand(l.id);
  return (
    <CommandForm
      action={words.schedule}
      command={command}
      primary
      path={`/leads/${l.id}/viewings`}
      body={(d) => ({
        date: d.date,
        time: d.time,
        meetingPoint: d.meetingPoint,
        listingRef: d.listingRef?.trim() || null,
      })}
    >
      {needsListing && (
        <TextField
          label={words.listingRef}
          hint={words.listingRefHint}
          name="listingRef"
          dir="ltr"
          required
        />
      )}
      <When />
    </CommandForm>
  );
}

/** Times for the client to choose from in the portal, where the portals are switched on. */
function Propose({
  lead: l,
  proposal,
  ownerTimes,
}: {
  lead: Lead;
  proposal: { times: string[]; meetingPoint: string } | null;
  ownerTimes: string[] | null;
}) {
  const { viewings: words, join } = useWords();
  const lang = useLang();
  const command = useCommand(l.id);
  const [open, setOpen] = useState(ownerTimes !== null);
  const { data } = useQuery({
    queryKey: ['reference'],
    queryFn: () => api('GET', '/reference', referenceResponse),
  });
  if (!data?.portals) return null;
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-4">
      {proposal && (
        <Notice tone="info" title={words.proposed}>
          <p>{proposal.times.map((t) => formatDate(t, lang, 'time')).join(join)}</p>
          <p>{proposal.meetingPoint}</p>
          <p>{words.proposedHint}</p>
        </Notice>
      )}
      {ownerTimes && (
        <Notice tone="info" title={words.ownerTimes}>
          <p>{ownerTimes.map((t) => formatDate(t, lang, 'time')).join(join)}</p>
        </Notice>
      )}
      {!open ? (
        <div>
          <Button size="sm" onClick={() => setOpen(true)}>
            {words.proposeOpen}
          </Button>
        </div>
      ) : (
        <>
          <p className="font-medium">{words.proposeTitle}</p>
          <CommandForm
            action={words.propose}
            command={command}
            path={`/leads/${l.id}/viewing-times`}
            body={(d) => ({
              times: [1, 2, 3]
                .map((n) => ({ date: d[`date${n}`], time: d[`time${n}`] }))
                // A half-filled row is sent as it is, and refused, rather than silently dropped.
                .filter((t) => t.date || t.time),
              meetingPoint: d.meetingPoint,
            })}
          >
            {[1, 2, 3].map((n) => (
              <div key={n} className="grid gap-3 sm:grid-cols-2">
                <TextField
                  label={n === 1 ? words.date : words.otherTime}
                  type="date"
                  name={`date${n}`}
                  min={cairoDayOf(new Date())}
                  defaultValue={ownerTimes?.[n - 1] ? cairoDayOf(ownerTimes[n - 1]!) : ''}
                  required={n === 1}
                />
                <TextField
                  label={words.time}
                  type="time"
                  name={`time${n}`}
                  defaultValue={ownerTimes?.[n - 1] ? cairoTimeOf(ownerTimes[n - 1]!) : ''}
                  required={n === 1}
                />
              </div>
            ))}
            <TextField
              label={words.meetingPoint}
              hint={words.meetingPointHint}
              name="meetingPoint"
              defaultValue={proposal?.meetingPoint ?? ''}
              minLength={3}
              required
            />
          </CommandForm>
        </>
      )}
    </div>
  );
}

/** What the owner is told (D-127). Until this is saved, the owner sees no such request. */
function Release({
  lead: l,
  release,
}: {
  lead: Lead;
  release: { clientType: 'company' | 'individual'; activity: string } | null;
}) {
  const { viewings: words, join } = useWords();
  const command = useCommand(l.id);
  const [open, setOpen] = useState(false);
  const { data } = useQuery({
    queryKey: ['reference'],
    queryFn: () => api('GET', '/reference', referenceResponse),
  });
  if (!data?.portals) return null;
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-4">
      <p className="font-medium">{words.releaseTitle}</p>
      {release && <p>{[words[release.clientType], release.activity].join(join)}</p>}
      {!open ? (
        <div>
          <Button size="sm" onClick={() => setOpen(true)}>
            {words.releaseOpen}
          </Button>
        </div>
      ) : (
        <CommandForm
          action={words.releaseSave}
          command={command}
          path={`/leads/${l.id}/owner-release`}
          body={(d) => ({ clientType: d.clientType, activity: d.activity })}
        >
          <SelectField
            label={words.clientType}
            name="clientType"
            required
            defaultValue={release?.clientType ?? ''}
            options={[
              { value: '', label: words.chooseType },
              { value: 'company', label: words.company },
              { value: 'individual', label: words.individual },
            ]}
          />
          <TextField
            label={words.activity}
            hint={words.releaseHint}
            name="activity"
            defaultValue={release?.activity ?? ''}
            minLength={2}
            maxLength={200}
            required
          />
        </CommandForm>
      )}
    </div>
  );
}

function Open({
  viewing: v,
  lead: l,
  can,
  problem,
}: {
  viewing: Viewing;
  lead: Lead;
  can: { change: boolean; attend: boolean };
  /** Why the owner's permission does not cover this viewing. */
  problem: 'SITE_ACCESS_STOPPED' | 'SITE_ACCESS_OUTSIDE' | null;
}) {
  const { viewings: words, join } = useWords();
  const lang = useLang();
  const attend = useCommand(l.id);
  const change = useCommand(l.id);
  const cancel = useCommand(l.id);
  // Holds the version being edited, so that saving closes the form.
  const [editing, setEditing] = useState(0);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="font-semibold">{formatDate(v.startsAt, lang, 'time')}</p>
        <p className="text-caption text-muted">{[v.property, v.meetingPoint].join(join)}</p>
      </div>
      {!v.listed && <Notice tone="warning" title={words.unlisted} />}
      {can.attend &&
        (v.ack !== 'completed' ? (
          // BR-17: says why it is locked, and who can unlock it.
          <Notice tone="warning" title={words.locked}>
            <p>{words.lockedHint}</p>
          </Notice>
        ) : !v.due ? (
          <p className="text-caption text-muted">{words.opensOnDay}</p>
        ) : v.triesLeft === 0 ? (
          <Notice tone="danger" title={words.codeLocked} />
        ) : (
          <CommandForm
            action={words.attend}
            command={attend}
            primary
            path={`/viewings/${v.id}/attendance`}
            body={(d) => ({ code: d.code, ...(d.exception && { exception: d.exception }) })}
          >
            {problem && (
              <>
                <Notice tone="warning" title={words.accessProblem[problem]}>
                  <p>{words.exceptionWhy}</p>
                </Notice>
                <TextField
                  label={words.exception}
                  name="exception"
                  minLength={3}
                  maxLength={500}
                  required
                />
              </>
            )}
            <TextField
              label={words.code}
              hint={words.tries(v.triesLeft)}
              name="code"
              inputMode="numeric"
              autoComplete="off"
              dir="ltr"
              required
            />
          </CommandForm>
        ))}
      {can.change &&
        (editing === v.version ? (
          <CommandForm
            action={words.saveChange}
            command={change}
            path={`/viewings/${v.id}/change`}
            body={(d) => ({
              version: v.version,
              date: d.date,
              time: d.time,
              meetingPoint: d.meetingPoint,
            })}
          >
            <When viewing={v} />
          </CommandForm>
        ) : (
          <div>
            <Button size="sm" onClick={() => setEditing(v.version)}>
              {words.change}
            </Button>
          </div>
        ))}
      {can.change && (
        <CommandForm
          action={words.cancel}
          command={cancel}
          path={`/viewings/${v.id}/cancel`}
          body={(d) => ({ version: v.version, reason: d.reason, note: d.note?.trim() || null })}
        >
          <SelectField
            label={words.cancelReason}
            name="reason"
            // Never preselected: the reason has to be the person's own choice (D-40).
            required
            options={[
              { value: '', label: words.chooseReason },
              ...VIEWING_CANCEL_REASONS.map((value) => ({ value, label: words.reasons[value] })),
            ]}
          />
          <TextField label={words.note} name="note" />
        </CommandForm>
      )}
    </div>
  );
}
