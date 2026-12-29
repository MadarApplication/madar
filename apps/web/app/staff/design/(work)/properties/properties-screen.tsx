'use client';
import {
  ActionList,
  ActionRow,
  Checkbox,
  ClearFilters,
  type Column,
  ColumnsMenu,
  DataTable,
  EmptyState,
  EvidenceList,
  EvidenceRing,
  FilterChip,
  KeyValues,
  Ltr,
  Notice,
  PageBody,
  PageHeader,
  Panel,
  SearchField,
  SidePanel,
  SortMenu,
  StatusTag,
  TextAreaField,
  Toolbar,
  TwoPersonGate,
  useLang,
  useToast,
  WithPanel,
} from '@madar/ui';
import { ClipboardCheck, Globe, LockKeyhole, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { readList, sortAndPage, sortParam, useAddress } from '../../../../lib/list-address';
import { DesignFrame } from '../../design-frame';
import { demoMe } from '../../work/cast';
import * as commands from '../../work/commands';
import type { ListingState, Property, PropertyState } from '../../work/model';
import { AREA_KEYS, inboxCount, TYPE_KEYS, useNames } from '../../work/names';
import { usePropertyLinks } from '../../work/proofs';
import { Locked, Price, Section } from '../../work/request-parts';
import { isOpen, provenInProperty, whyNotSecondReview } from '../../work/rules';
import { useWork } from '../../work/store';
import { FormDialog } from '../../work/windows';

const ME = 'noha';
const PAGE_SIZE = 10;
const STATES: PropertyState[] = ['second', 'returned', 'checking', 'draft', 'verified'];
const LISTINGS: ListingState[] = ['none', 'published', 'paused', 'reserved', 'rented', 'sold'];
const BESIDE_RECORD = ['name', 'proofs', 'state', 'price'];
const FILTERS = { type: TYPE_KEYS, area: AREA_KEYS, state: STATES, listing: LISTINGS };

export function PropertiesScreen() {
  const n = useNames();
  const lang = useLang();
  const { work } = useWork();
  const links = usePropertyLinks();
  const [params, change] = useAddress();
  const [hidden, setHidden] = useState<string[]>([]);
  const [asking, setAsking] = useState<'approve' | 'return' | null>(null);

  const list = readList(params, { sorts: ['state', 'name', 'proofs', 'price'], filters: FILTERS });
  const openRef = params.get('property');
  const open = work.properties.find((p) => p.ref === openRef);
  const words = list.search.trim().toLowerCase();
  const matching = work.properties.filter((p) => {
    const has = (name: string, value: string) =>
      !list.filters[name]?.length || list.filters[name].includes(value);
    return (
      has('type', p.type) &&
      has('area', p.area) &&
      has('state', p.state) &&
      has('listing', p.listing) &&
      (!words || [...p.name, p.ref].some((t) => t.toLowerCase().includes(words)))
    );
  });
  const shown = sortAndPage(
    matching,
    list,
    (p, key) => {
      if (key === 'price') return Number(p.price);
      if (key === 'proofs') return provenInProperty(p).length;
      // What waits for someone comes first.
      if (key === 'state') return STATES.indexOf(p.state);
      return n.p(p.name);
    },
    PAGE_SIZE,
    lang,
  );
  const filtered = words !== '' || Object.values(list.filters).some((f) => f.length > 0);
  const clear = () =>
    change({ q: null, ...Object.fromEntries(Object.keys(FILTERS).map((k) => [k, null])) });
  const chip = (name: keyof typeof FILTERS, label: string, options: [string, string][]) => (
    <FilterChip
      label={label}
      options={options.map(([value, text]) => ({ value, label: text }))}
      value={list.filters[name] ?? []}
      onChange={(value) => change({ [name]: value })}
    />
  );

  const columns: Column<Property>[] = [
    {
      key: 'name',
      header: n.say('العقار', 'Property'),
      sortable: true,
      cell: (p) => (
        <>
          <span className="block font-medium">{n.p(p.name)}</span>
          <Ltr className="text-caption whitespace-nowrap text-muted">{p.ref}</Ltr>
        </>
      ),
    },
    {
      key: 'area',
      header: n.say('المنطقة', 'Area'),
      cell: (p) => <span className="whitespace-nowrap">{n.area(p.area)}</span>,
    },
    {
      key: 'size',
      header: n.say('المساحة', 'Size'),
      phone: 'hidden',
      cell: (p) => <span className="tabular whitespace-nowrap">{n.size(p.size)}</span>,
    },
    {
      key: 'proofs',
      header: n.say('الإثباتات', 'Proofs'),
      sortable: true,
      cell: (p) => <EvidenceRing links={links(p)} />,
    },
    {
      key: 'state',
      header: n.say('التوثيق', 'Verification'),
      sortable: true,
      phone: 'side',
      cell: (p) => <StateTag property={p} />,
    },
    {
      key: 'listing',
      header: n.say('العرض', 'Listing'),
      hideOnPhone: (p) => p.listing === 'none',
      cell: (p) => (
        <span className={p.listing === 'none' ? 'whitespace-nowrap text-muted' : ''}>
          {p.listing === 'none' ? '—' : n.listing(p.listing)}
        </span>
      ),
    },
    {
      key: 'price',
      header: n.say('السعر', 'Price'),
      sortable: true,
      numeric: true,
      cell: (p) => (
        <span className="font-medium">
          <Price piastres={p.price} monthly={p.op === 'rent'} />
        </span>
      ),
    },
  ];
  // The open record shows the rest, and the table keeps what is needed to choose the next one.
  const visible = columns.filter(
    (c) => !hidden.includes(c.key) && (!open || BESIDE_RECORD.includes(c.key)),
  );
  const second = work.properties.filter((p) => p.state === 'second').length;

  return (
    <DesignFrame
      title={n.say('العقارات', 'Properties')}
      current="/design/properties"
      me={demoMe(ME, lang === 'en')}
      counts={{ inbox: inboxCount(n, work.requests) }}
    >
      <PageBody wide>
        <PageHeader
          title={n.say('العقارات', 'Properties')}
          description={n.say(
            `${work.properties.length} عقار، منهم ${second} مستنيين مراجعة تانية.`,
            `${work.properties.length} properties, ${second} awaiting a second review.`,
          )}
        />
        <Toolbar
          end={
            <>
              <SortMenu
                columns={visible}
                sort={list.sort}
                onSort={(sort) => change({ sort: sortParam(sort) })}
              />
              <ColumnsMenu columns={columns} hidden={hidden} onChange={setHidden} />
            </>
          }
        >
          <SearchField
            label={n.say('دوّر بالاسم أو الرقم المرجعي', 'Name or reference')}
            value={list.search}
            onChange={(q) => change({ q })}
          />
          {chip(
            'type',
            n.say('النوع', 'Type'),
            TYPE_KEYS.map((t) => [t, n.type(t)]),
          )}
          {chip(
            'area',
            n.say('المنطقة', 'Area'),
            AREA_KEYS.map((a) => [a, n.area(a)]),
          )}
          {chip(
            'state',
            n.say('التوثيق', 'Verification'),
            STATES.map((s) => [s, n.propertyState(s).label]),
          )}
          {chip(
            'listing',
            n.say('العرض', 'Listing'),
            LISTINGS.map((s) => [s, n.listing(s)]),
          )}
          {filtered && <ClearFilters onClear={clear} />}
        </Toolbar>
        <WithPanel
          panel={
            <SidePanel
              open={open !== undefined}
              id={open?.ref ?? ''}
              title={open ? n.p(open.name) : ''}
              subtitle={<Ltr>{open?.ref}</Ltr>}
              onClose={() => change({ property: null })}
            >
              {open && <PropertyRecord property={open} onAsk={setAsking} />}
            </SidePanel>
          }
        >
          <Panel flush>
            <DataTable
              caption={n.say('العقارات', 'Properties')}
              columns={visible}
              rows={shown.rows}
              rowKey={(p) => p.ref}
              sort={list.sort}
              onSort={(sort) => change({ sort: sortParam(sort) })}
              paging={{
                page: shown.page,
                pageSize: PAGE_SIZE,
                total: matching.length,
                onPage: (page) => change({ page: page > 1 ? String(page) : null }),
              }}
              open={{
                verb: n.say('افتح ملف', 'Open the record of'),
                onOpen: (p) => change({ property: p.ref }),
                current: openRef,
              }}
              empty={
                <EmptyState
                  title={n.say('مفيش عقار بالمواصفات دي', 'No property matches')}
                  action={<ClearFilters onClear={clear} />}
                >
                  {n.say('جرّب كلمة أقصر أو شيل فلتر.', 'Try a shorter word or remove a filter.')}
                </EmptyState>
              }
            />
          </Panel>
        </WithPanel>
      </PageBody>
      {open && (
        <>
          <ApproveWindow
            key={`approve-${open.ref}-${asking === 'approve'}`}
            property={open}
            open={asking === 'approve'}
            onClose={() => setAsking(null)}
          />
          <ReturnWindow
            key={`return-${open.ref}-${asking === 'return'}`}
            property={open}
            open={asking === 'return'}
            onClose={() => setAsking(null)}
          />
        </>
      )}
    </DesignFrame>
  );
}

function StateTag({ property }: { property: Property }) {
  const { tone, label } = useNames().propertyState(property.state);
  return <StatusTag tone={tone}>{label}</StatusTag>;
}

function PropertyRecord({
  property: p,
  onAsk,
}: {
  property: Property;
  onAsk: (window: 'approve' | 'return') => void;
}) {
  const n = useNames();
  const { work, run } = useWork();
  const toast = useToast();
  const links = usePropertyLinks()(p);
  const requests = work.requests.filter((r) => r.property === p.ref && isOpen(r));
  const blocked = p.state === 'second' ? whyNotSecondReview(p, ME) : null;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <StateTag property={p} />
        {p.listing !== 'none' && (
          <StatusTag tone={p.listing === 'published' ? 'success' : 'neutral'}>
            {n.listing(p.listing)}
          </StatusTag>
        )}
      </div>

      {p.returned && p.state === 'returned' && (
        <Notice tone="danger" title={n.say('ملاحظات المراجعة', 'What the reviewer wrote')}>
          {n.p(p.returned)}
        </Notice>
      )}
      {p.state === 'draft' && (
        <Locked>
          {n.say(
            `لسه مسودة عند ${n.person(p.added.by)}. المراجعة بتبدأ بعد ما تتبعت.`,
            `Still a draft with ${n.person(p.added.by)}. Reviews start once it is sent.`,
          )}
        </Locked>
      )}
      {p.state === 'checking' && (
        <Locked>
          {n.say(
            `مستني مستند الملكية، وبعده المراجعة الأولى عند ${n.person('dina')}.`,
            `Waiting for the ownership document, then the first review by ${n.person('dina')}.`,
          )}
        </Locked>
      )}
      {p.state === 'second' && (
        <TwoPersonGate
          blockedBecause={
            blocked === 'added'
              ? n.say('إنت اللي ضفت العقار ده.', 'You added this property.')
              : blocked === 'first'
                ? n.say('إنت اللي عملت المراجعة الأولى.', 'You did the first review.')
                : null
          }
          whoCan={n.say(
            'المراجعة التانية لازم من مدير مبيعات تاني.',
            'Another sales manager has to do the second review.',
          )}
        >
          <div className="-mx-4.5 border-y border-line">
            <ActionList>
              <li>
                <ActionRow
                  icon={ClipboardCheck}
                  title={n.say('اعتمد المراجعة التانية', 'Approve the second review')}
                  text={n.say('بعدها العقار يبقى موثق', 'The property is then verified')}
                  onClick={() => onAsk('approve')}
                />
              </li>
              <li>
                <ActionRow
                  icon={Undo2}
                  title={n.say('رجّعه بملاحظات', 'Send it back with notes')}
                  text={n.say(
                    `بيرجع لـ${n.person(p.added.by)}، والمراجعتين بيبدأوا من الأول`,
                    `Back to ${n.person(p.added.by)}, and both reviews start again`,
                  )}
                  onClick={() => onAsk('return')}
                />
              </li>
            </ActionList>
          </div>
        </TwoPersonGate>
      )}
      {p.state === 'verified' && (p.listing === 'none' || p.listing === 'paused') && (
        <div className="-mx-4.5 border-y border-line">
          <ActionList>
            <li>
              <ActionRow
                icon={Globe}
                title={n.say('انشره على الموقع', 'Publish it on the site')}
                text={n.say(
                  'من غير العنوان ولا رقم القطعة ولا المالك',
                  'Without the address, the plot or the owner',
                )}
                onClick={() => {
                  run(commands.publish(p.ref));
                  toast(n.say('العقار اتنشر', 'The property is published'));
                }}
              />
            </li>
          </ActionList>
        </div>
      )}

      <Section title={n.say('الإثباتات', 'Proofs')}>
        <EvidenceList links={links} />
        {(p.consent === 'verbal' || p.consent === 'refused') && (
          <p className="border-t border-line pt-2 text-caption text-muted">
            {n.say(
              `موافقة المالك: ${n.consent(p.consent)}. مش هيبقى له سطر عمولة.`,
              `Owner’s consent: ${n.consent(p.consent)}. There will be no commission line for the owner.`,
            )}
          </p>
        )}
      </Section>
      <Section title={n.say('العقار', 'Property')}>
        <KeyValues
          items={[
            {
              label:
                p.op === 'sale' ? n.say('سعر البيع', 'Asking price') : n.say('الإيجار', 'Rent'),
              value: <Price piastres={p.price} monthly={p.op === 'rent'} />,
            },
            { label: n.say('النوع', 'Type'), value: n.type(p.type) },
            { label: n.say('المساحة', 'Size'), value: n.size(p.size) },
            { label: n.say('المنطقة', 'Area'), value: n.area(p.area) },
            { label: n.say('ضافه', 'Added by'), value: n.person(p.added.by) },
            { label: n.say('المصدر', 'Source'), value: n.p(p.source) },
          ]}
        />
      </Section>
      <Section
        title={n.say('للفريق بس، مش بيظهر على الموقع', 'For the team only, never on the site')}
      >
        <div className="rounded-control bg-sunken px-3.5">
          <KeyValues
            items={[
              { label: n.say('العنوان', 'Address'), value: n.p(p.address) },
              { label: n.say('المالك', 'Owner'), value: n.p(p.owner) },
            ]}
          />
        </div>
        <p className="flex items-center gap-1.5 pt-1.5 text-caption text-muted">
          <LockKeyhole aria-hidden className="size-3.5" />
          {n.say('الموقع بيوقف عند اسم المنطقة.', 'The site stops at the name of the district.')}
        </p>
      </Section>
      {requests.length > 0 && (
        <Section title={n.say('طلبات مفتوحة عليه', 'Open requests on it')}>
          <ul>
            {requests.map((r) => (
              <li
                key={r.ref}
                className="flex items-baseline justify-between gap-3 border-t border-line py-2 first:border-t-0"
              >
                <Link
                  href={`/design/inbox?request=${r.ref}`}
                  className="font-medium text-accent-text hover:underline"
                >
                  {n.p(r.activity)}
                </Link>
                <span className="text-caption text-muted">{n.stage(r.stage)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

function ApproveWindow({
  property: p,
  open,
  onClose,
}: {
  property: Property;
  open: boolean;
  onClose: () => void;
}) {
  const n = useNames();
  const { run } = useWork();
  const toast = useToast();
  const [seen, setSeen] = useState(false);
  const [tried, setTried] = useState(false);
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={n.say('اعتماد المراجعة التانية', 'Approve the second review')}
      description={n.p(p.name)}
      action={n.say('اعتمد', 'Approve')}
      onSubmit={() => {
        setTried(true);
        if (!seen) return;
        run(commands.approveSecond(p.ref, ME));
        onClose();
        toast(n.say('العقار بقى موثق', 'The property is verified'));
      }}
    >
      <KeyValues
        items={[
          { label: n.say('المالك', 'Owner'), value: n.p(p.owner) },
          {
            label: n.say('المراجعة الأولى', 'First review'),
            value: p.first ? n.person(p.first.by) : '—',
          },
        ]}
      />
      <Checkbox
        label={n.say(
          'راجعت مستند الملكية وبيانات المالك بنفسي.',
          'I checked the ownership document and the owner’s details myself.',
        )}
        checked={seen}
        onChange={(e) => setSeen(e.target.checked)}
        error={
          tried && !seen ? n.say('أكّد إنك راجعتهم', 'Confirm that you checked them') : undefined
        }
      />
    </FormDialog>
  );
}

function ReturnWindow({
  property: p,
  open,
  onClose,
}: {
  property: Property;
  open: boolean;
  onClose: () => void;
}) {
  const n = useNames();
  const { run } = useWork();
  const toast = useToast();
  const [notes, setNotes] = useState('');
  const [tried, setTried] = useState(false);
  const empty = notes.trim().length === 0;
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={n.say('رجّع العقار بملاحظات', 'Send the property back')}
      description={n.p(p.name)}
      action={n.say('رجّعه', 'Send it back')}
      onSubmit={() => {
        setTried(true);
        if (empty) return;
        run(commands.sendBack(p.ref, notes.trim()));
        onClose();
        toast(n.say(`رجع لـ${n.person(p.added.by)}`, `Sent back to ${n.person(p.added.by)}`));
      }}
    >
      <TextAreaField
        label={n.say('إيه اللي محتاج يتصلّح؟', 'What needs fixing?')}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        error={tried && empty ? n.say('اكتب الملاحظات الأول', 'Write the notes first') : undefined}
      />
    </FormDialog>
  );
}
