'use client';
import type { Property } from '@madar/contracts';
import {
  Button,
  Columns,
  DateText,
  type EvidenceLink,
  EvidenceStrip,
  ErrorState,
  EmptyState,
  KeyValues,
  Loading,
  Ltr,
  Money,
  NextStep,
  Notice,
  PageBody,
  Panel,
  RecordHeader,
  Skeleton,
  StatusTag,
  Timeline,
} from '@madar/ui';
import {
  ClipboardCheck,
  Clock,
  LockKeyhole,
  LockKeyholeOpen,
  PencilLine,
  Plus,
  Send,
  ShieldCheck,
  Undo2,
  UsersRound,
} from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useEffect, useState } from 'react';
import { useFailureText, useWords } from '../i18n/words';
import { ApiFailure } from '../lib/api';
import { DocumentSlot } from './document-slot';
import { ConsentPanel } from './property-consent';
import { ListingsPanel } from './property-listings';
import { Failure } from './form-parts';
import { PropertyWindow, type Task } from './property-windows';
import {
  hasOwnership,
  latestPaper,
  showNumber,
  STATE_TONES,
  useCommand,
  usePartName,
  useProperty,
  usePropertyNames,
  useRefresh,
  useScopeName,
} from './property-view';
import { localPhone } from './staff-view';

export function PropertyRecord({ id }: { id: string }) {
  const { properties: words } = useWords();
  const failureText = useFailureText();
  const { data, error, refetch } = useProperty(id);
  // The page scrolls inside its frame, which stays where the list was.
  useEffect(() => document.getElementById('content')?.scrollTo(0, 0), [id]);
  if (data) return <Record property={data} />;
  if (!(error instanceof ApiFailure)) {
    return (
      <PageBody>
        <Loading className="flex flex-col gap-4">
          <Skeleton className="h-32" />
          <Skeleton className="h-72" />
        </Loading>
      </PageBody>
    );
  }
  // An address that is not even an id is answered the same way as one that is not theirs.
  const unknown = error.code === 'NOT_FOUND' || error.code === 'VALIDATION_FAILED';
  return (
    <PageBody>
      <Panel>
        {unknown ? (
          <EmptyState
            title={words.notFoundTitle}
            action={
              <Button asChild>
                <Link href="/properties">{words.backToList}</Link>
              </Button>
            }
          >
            {words.notFoundText}
          </EmptyState>
        ) : (
          <ErrorState
            message={failureText(error)}
            requestId={error.requestId}
            onRetry={() => void refetch()}
          />
        )}
      </Panel>
    </PageBody>
  );
}

type Go = (task: Task) => void;

function Record({ property: p }: { property: Property }) {
  const { properties: words, join } = useWords();
  const names = usePropertyNames();
  const [task, setTask] = useState<Task | null>(null);
  const returned = p.state === 'returned' && p.reviews.find((r) => r.decision === 'return');
  return (
    <PageBody>
      <div className="flex flex-col gap-4">
        <RecordHeader
          title={p.name}
          subtitle={
            <span>
              <Ltr>{p.refNo}</Ltr>
              {join}
              {names.type(p.type)}
              {join}
              {names.area(p)}
            </span>
          }
          status={
            p.sold ? (
              <StatusTag tone="neutral">{words.sold}</StatusTag>
            ) : (
              <StatusTag tone={STATE_TONES[p.state]}>{words.states[p.state]}</StatusTag>
            )
          }
          {...(!p.sold && { next: <Next property={p} go={setTask} /> })}
        />
        {returned && (
          <Notice tone="danger" title={words.returnedTitle}>
            <span className="whitespace-pre-line">{returned.notes}</span>
          </Notice>
        )}
        {p.lookAlikes.length > 0 && (
          <Notice tone="warning" title={words.lookAlikes}>
            <ul>
              {p.lookAlikes.map((o) => (
                <li key={o.id}>
                  <Link href={`/properties/${o.id}`} className="font-medium underline">
                    {o.name}
                  </Link>{' '}
                  (
                  {[o.samePlot && words.samePlot, o.sameOwner && words.sameOwner]
                    .filter(Boolean)
                    .join(join)}
                  )
                </li>
              ))}
            </ul>
          </Notice>
        )}
        <Panel title={words.steps}>
          <EvidenceStrip links={useSteps(p)} label={words.steps} />
        </Panel>
        <Columns>
          <div className="flex min-w-0 flex-col gap-4">
            <Offers property={p} go={setTask} />
            <ConsentPanel property={p} />
            <ListingsPanel property={p} />
            <Parts property={p} go={setTask} />
            <Papers property={p} />
            <Photos property={p} />
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <Facts property={p} go={setTask} />
            <Private property={p} />
            <Source property={p} go={setTask} />
            <History property={p} />
          </div>
        </Columns>
      </div>
      <PropertyWindow property={p} task={task} onClose={() => setTask(null)} />
    </PageBody>
  );
}

/** From the first details to the second review. Only what is proven is joined by a solid line. */
function useSteps(p: Property): EvidenceLink[] {
  const { properties: words, documents, join } = useWords();
  const done = (step: number) =>
    p.reviews.find((r) => r.round === p.round && r.step === step && r.decision === 'approve');
  const reviewed = (step: number) => {
    const r = done(step);
    return (
      r && (
        <>
          {r.by}
          {join}
          <DateText value={r.at} as="short" />
        </>
      )
    );
  };
  const paper = latestPaper(p, 'ownership');
  const steps = [
    {
      id: 'data',
      label: words.stepData,
      proven: p.missing.length === 0,
      detail: p.missing.map((m) => words.missing[m]).join(join),
    },
    {
      id: 'paper',
      label: words.stepPaper,
      proven: hasOwnership(p),
      detail: paper
        ? documents[paper.state === 'scanning' ? 'waiting' : paper.state]
        : documents.none,
    },
    { id: 'first', label: words.stepFirst, proven: done(1) !== undefined, detail: reviewed(1) },
    { id: 'second', label: words.stepSecond, proven: done(2) !== undefined, detail: reviewed(2) },
  ];
  const next = steps.findIndex((s) => !s.proven);
  return steps.map(({ proven, detail, ...s }, i) => ({
    ...s,
    detail,
    state: proven ? 'proven' : i === next ? 'next' : 'missing',
  }));
}

/** The one thing to do now, or who it waits for. */
function Next({ property: p, go }: { property: Property; go: Go }) {
  const { properties: words, join } = useWords();
  const submit = useCommand(words.submitted);
  const reopen = p.can.reopen && (
    <Button onClick={() => go({ kind: 'reopen' })}>
      <LockKeyholeOpen aria-hidden />
      {words.reopen}
    </Button>
  );
  if (p.can.submit) {
    const ready = p.missing.length === 0;
    return (
      <NextStep
        ready={ready}
        icon={ready ? <Send aria-hidden /> : <PencilLine aria-hidden />}
        action={
          ready ? (
            <Button
              variant="primary"
              loading={submit.isPending}
              onClick={() =>
                submit.mutate({ path: `/properties/${p.id}/submit`, body: { version: p.version } })
              }
            >
              {words.submit}
            </Button>
          ) : (
            <Fill property={p} go={go} />
          )
        }
      >
        {ready ? (
          <>
            <p>{words.readyToSubmit}</p>
            {!hasOwnership(p) && <p className="text-caption text-muted">{words.noOwnershipYet}</p>}
          </>
        ) : (
          <p>
            <b className="font-medium">{words.missingTitle}</b>{' '}
            {p.missing.map((m) => words.missing[m]).join(join)}
          </p>
        )}
        <Failure error={submit.error} />
      </NextStep>
    );
  }
  if (p.can.review && !p.can.reviewBlocked) {
    const ready = hasOwnership(p);
    return (
      <NextStep
        ready={ready}
        icon={<ClipboardCheck aria-hidden />}
        action={
          <>
            {ready && (
              <Button variant="primary" onClick={() => go({ kind: 'approve' })}>
                {words.approve}
              </Button>
            )}
            <Button onClick={() => go({ kind: 'return' })}>
              <Undo2 aria-hidden />
              {words.sendBack}
            </Button>
          </>
        }
      >
        {ready ? words.yourReview : words.noOwnershipYet}
      </NextStep>
    );
  }
  switch (p.state) {
    case 'verified':
      return (
        <NextStep icon={<ShieldCheck aria-hidden />} action={reopen}>
          {words.verifiedText}
        </NextStep>
      );
    case 'draft':
    case 'returned':
      return (
        <NextStep ready={false} icon={<Clock aria-hidden />}>
          {p.addedBy !== null
            ? words.draftWith(p.addedBy)
            : p.source.kind === 'broker'
              ? words.draftFromBroker
              : words.draftFromOwner}
        </NextStep>
      );
    default:
      return (
        <NextStep
          ready={false}
          icon={p.can.reviewBlocked ? <UsersRound aria-hidden /> : <Clock aria-hidden />}
          action={reopen}
        >
          {p.can.reviewBlocked
            ? words.blocked[p.can.reviewBlocked]
            : p.state === 'first_review'
              ? words.waitsFirst
              : words.waitsSecond}
        </NextStep>
      );
  }
}

/** Opens the window that holds what is missing first. The price is not among the details. */
function Fill({ property: p, go }: { property: Property; go: Go }) {
  const { properties: words } = useWords();
  if (p.can.edit && (p.missing.includes('address') || p.missing.includes('owner'))) {
    return (
      <Button onClick={() => go({ kind: 'facts' })}>
        <PencilLine aria-hidden />
        {words.edit}
      </Button>
    );
  }
  if (p.can.offer && p.missing.includes('offer')) {
    return <Button onClick={() => go({ kind: 'offer' })}>{words.addOffer}</Button>;
  }
  const scope = p.scopes.find((s) => s.price === null);
  if (!p.can.price || !scope) return null;
  return <Button onClick={() => go({ kind: 'price', scope })}>{words.setPrice}</Button>;
}

const EditButton = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <Button size="sm" onClick={onClick}>
    <PencilLine aria-hidden />
    {children}
  </Button>
);

function Offers({ property: p, go }: { property: Property; go: Go }) {
  const { properties: words, join } = useWords();
  const scopeName = useScopeName();
  const partName = usePartName();
  return (
    <Panel
      title={words.offersTitle}
      flush
      aside={
        p.can.offer && (
          <Button size="sm" onClick={() => go({ kind: 'offer' })}>
            <Plus aria-hidden />
            {words.addOffer}
          </Button>
        )
      }
    >
      {p.scopes.length === 0 && <p className="px-4.5 pb-4 text-muted">{words.noOffer}</p>}
      <ul>
        {p.scopes.map((s) => (
          <li
            key={s.id}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line px-4.5 py-3"
          >
            <div className="min-w-0">
              <p className="font-medium">{scopeName(s)}</p>
              {!s.whole && (
                <p className="text-caption text-muted">
                  {p.components
                    .filter((c) => s.componentIds.includes(c.id))
                    .map(partName)
                    .join(join)}
                </p>
              )}
              <p>
                {s.price ? (
                  <>
                    <Money piastres={s.price} />{' '}
                    {s.operation === 'rent' && (
                      <span className="text-caption text-muted">{words.monthly}</span>
                    )}
                  </>
                ) : (
                  <span className="text-muted">{words.noPrice}</span>
                )}
              </p>
              {s.priceAt && (
                <p className="text-caption text-muted">
                  {words.askedOn} <DateText value={s.priceAt} />
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {p.can.price && (
                <Button
                  size="sm"
                  aria-label={words.changePriceOf(scopeName(s))}
                  onClick={() => go({ kind: 'price', scope: s })}
                >
                  {words.changePrice}
                </Button>
              )}
              {p.can.offer && (
                <Button
                  size="sm"
                  variant="quiet"
                  aria-label={words.removeOffer(scopeName(s))}
                  onClick={() => go({ kind: 'remove', scope: s })}
                >
                  {words.removeOfferDo}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Parts({ property: p, go }: { property: Property; go: Go }) {
  const { properties: words, join } = useWords();
  const partName = usePartName();
  const measures = (c: Property['components'][number]) =>
    [
      words.metres(showNumber(c.areaM2)),
      ...(
        [
          ['height', c.heightM],
          ['power', c.powerKva],
          ['doors', c.loadingDoors],
          ['frontage', c.frontageM],
        ] as const
      ).flatMap(([m, value]) =>
        value === null ? [] : [`${words.measures[m]}: ${showNumber(value)}`],
      ),
    ].join(join);
  return (
    <Panel
      title={words.partsTitle}
      aside={
        p.can.edit && (
          <EditButton onClick={() => go({ kind: 'parts' })}>{words.editParts}</EditButton>
        )
      }
    >
      <ul className="divide-y divide-line">
        {p.components.map((c) => (
          <li key={c.id} className="py-2.5 first:pt-0">
            <p className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-medium">{partName(c)}</span>
              <span className="text-caption text-muted">
                {c.kind !== 'whole' && words.kinds[c.kind]} <Ltr>{c.refNo}</Ltr>
              </span>
            </p>
            <p className="text-caption text-muted">{measures(c)}</p>
          </li>
        ))}
      </ul>
      {p.facilities.length > 0 && (
        <>
          <h3 className="border-t border-line pt-3 text-caption text-muted">{words.facilities}</h3>
          <ul className="flex flex-col gap-1.5 pt-1.5">
            {p.facilities.map((f, i) => (
              <li key={i}>
                <span className="font-medium">{f.name}</span>{' '}
                <span className="text-caption text-muted">
                  {[f.capacity, f.usageRight].filter(Boolean).join(join)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}

function Papers({ property: p }: { property: Property }) {
  const { properties: words } = useWords();
  const refresh = useRefresh();
  if (p.ownerHidden) return null;
  const kinds = ['ownership', 'licence', 'authority'] as const;
  const shown = kinds.filter((k) => k !== 'authority' || p.represented || latestPaper(p, k));
  return (
    <Panel
      title={words.papers}
      flush
      aside={!p.can.papers && p.state !== 'draft' && words.papersLocked}
    >
      <div className="divide-y divide-line border-t border-line">
        {shown.map((kind) => (
          <DocumentSlot
            key={kind}
            recordType="property"
            recordId={p.id}
            kind={kind}
            document={latestPaper(p, kind)}
            readOnly={!p.can.papers}
            onChange={() => void refresh()}
          />
        ))}
      </div>
    </Panel>
  );
}

function Photos({ property: p }: { property: Property }) {
  const { properties: words, documents } = useWords();
  const refresh = useRefresh();
  const photos = p.documents.filter((d) => d.kind === 'photo');
  return (
    <Panel title={words.photos} flush>
      <p className="px-4.5 pb-3 text-caption text-muted">{words.photosHint}</p>
      <div className="divide-y divide-line border-t border-line">
        {photos.map((photo, i) => (
          <DocumentSlot
            key={photo.id}
            recordType="property"
            recordId={p.id}
            kind="photo"
            title={`${documents.kinds.photo} ${i + 1}`}
            document={photo}
            readOnly={!p.can.offer}
            onChange={() => void refresh()}
          />
        ))}
        {p.can.offer && (
          <DocumentSlot
            recordType="property"
            recordId={p.id}
            kind="photo"
            document={null}
            onChange={() => void refresh()}
          />
        )}
      </div>
    </Panel>
  );
}

function Facts({ property: p, go }: { property: Property; go: Go }) {
  const { properties: words } = useWords();
  const names = usePropertyNames();
  return (
    <Panel
      title={words.facts}
      aside={
        p.can.edit && <EditButton onClick={() => go({ kind: 'facts' })}>{words.edit}</EditButton>
      }
    >
      <KeyValues
        items={[
          { label: words.type, value: names.type(p.type) },
          { label: words.area, value: names.area(p) },
          ...(p.landM2 === null
            ? []
            : [{ label: words.landM2, value: words.metres(showNumber(p.landM2)) }]),
          ...Object.entries(p.specs).map(([key, value]) => ({
            label: words.specs[key as keyof typeof p.specs],
            value: typeof value === 'boolean' ? (value ? words.yes : words.no) : value,
          })),
          {
            label: words.addedBy,
            value: p.addedBy ?? (p.source.kind === 'broker' ? words.theBroker : words.theOwner),
          },
          ...(p.buildings ? [{ label: words.buildings, value: String(p.buildings) }] : []),
          { label: words.addedAt, value: <DateText value={p.addedAt} /> },
        ]}
      />
    </Panel>
  );
}

/** BR-30: address, plot and owner stand apart, under a heading that says who may see them. */
function Private({ property: p }: { property: Property }) {
  const { properties: words } = useWords();
  const empty = <span className="font-normal text-muted">{words.empty}</span>;
  return (
    <Panel title={words.privateTitle}>
      <div className="rounded-control bg-sunken px-3.5">
        <KeyValues
          items={[
            { label: words.address, value: p.address ?? empty },
            { label: words.plot, value: p.plot ?? empty },
            {
              label: words.location,
              value: p.location ? (
                <Ltr>
                  {p.location.lat}, {p.location.lng}
                </Ltr>
              ) : (
                empty
              ),
            },
            ...(p.ownerHidden
              ? []
              : [
                  {
                    label: words.owner,
                    value: p.owner ? (
                      <>
                        <span className="block">{p.owner.name}</span>
                        <Ltr>{localPhone(p.owner.phone)}</Ltr>
                      </>
                    ) : (
                      empty
                    ),
                  },
                ]),
          ]}
        />
      </div>
      {p.represented && <p className="pt-2 text-caption text-muted">{words.represented}</p>}
      <p className="flex items-center gap-1.5 pt-2 text-caption text-muted">
        <LockKeyhole aria-hidden className="size-3.5 shrink-0" />
        {p.ownerHidden ? words.ownerHidden : words.privateHint}
      </p>
    </Panel>
  );
}

function Source({ property: p, go }: { property: Property; go: Go }) {
  const { properties: words, join } = useWords();
  const [answer, setAnswer] = useState<'yes' | 'no'>('yes');
  const decide = useCommand(words.sourceDone[answer]);
  const ask = p.sourceRequest;
  const named = (s: { kind: Property['source']['kind']; staff: string | null }) =>
    [words.sources[s.kind], s.staff].filter(Boolean).join(join);
  const send = (approve: boolean) => {
    setAnswer(approve ? 'yes' : 'no');
    decide.mutate({ path: `/source-changes/${ask!.id}/decide`, body: { approve } });
  };
  return (
    <Panel title={words.sourceTitle}>
      <p className="font-medium">{named(p.source)}</p>
      {ask && (
        <div className="mt-3 flex flex-col gap-2 rounded-control bg-sunken px-3.5 py-3">
          <p>
            {words.sourceWaiting(ask.by)} <b className="font-medium">{named(ask)}</b>
          </p>
          <p className="text-caption text-muted">{ask.reason}</p>
          {p.can.decideSource && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" loading={decide.isPending} onClick={() => send(true)}>
                {words.sourceYes}
              </Button>
              <Button
                size="sm"
                variant="quiet"
                disabled={decide.isPending}
                onClick={() => send(false)}
              >
                {words.sourceNo}
              </Button>
            </div>
          )}
          <Failure error={decide.error} />
        </div>
      )}
      {p.can.askSource && (
        <div className="pt-3">
          <Button size="sm" onClick={() => go({ kind: 'source' })}>
            {words.changeSource}
          </Button>
        </div>
      )}
    </Panel>
  );
}

function History({ property: p }: { property: Property }) {
  const { properties: words } = useWords();
  return (
    <Panel title={words.history}>
      {p.reviews.length === 0 ? (
        <p className="text-muted">{words.historyNone}</p>
      ) : (
        <Timeline
          label={words.history}
          items={p.reviews.map((r) => ({
            id: `${r.round}-${r.step}`,
            title: words.reviewLine(r.step, r.decision === 'approve'),
            detail: (
              <>
                {r.by}
                {r.notes && <p className="whitespace-pre-line">{r.notes}</p>}
              </>
            ),
            when: <DateText value={r.at} as="short" />,
          }))}
        />
      )}
    </Panel>
  );
}
