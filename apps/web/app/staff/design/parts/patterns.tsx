'use client';
import {
  ActivityList,
  Button,
  ClearFilters,
  type Column,
  Columns,
  ColumnsMenu,
  DataTable,
  DateText,
  EmptyState,
  EvidenceList,
  EvidenceRing,
  Figures,
  FilterChip,
  KeyValues,
  Ltr,
  Money,
  NextStep,
  Panel,
  RecordHeader,
  SearchField,
  SidePanel,
  type Sort,
  SortMenu,
  StatusTag,
  Timeline,
  Toolbar,
  useLang,
  useToast,
  WithPanel,
} from '@madar/ui';
import { CircleAlert } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useWords } from '../../../i18n/words';
import { sortAndPage } from '../../../lib/list-address';
import { DEMO_PROPERTIES, type DemoProperty, useDealProofs, usePropertyProofs } from '../demo-work';
import { useSay } from '../design-frame';

const Pattern = ({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: ReactNode;
}) => (
  <section>
    <h2 className="text-lead font-semibold">{title}</h2>
    <p className="max-w-prose pb-3 text-caption text-muted">{text}</p>
    {children}
  </section>
);

export function Patterns() {
  const say = useSay();
  return (
    <div className="flex flex-col gap-9">
      <Pattern
        title={say('قايمة وملف جنبها', 'A list with the record beside it')}
        text={say(
          'ترتيب وفلتر وبحث وصفحات واختيار أعمدة. اضغط على أي صف. على الموبايل كل صف بيبقى بلوك، والملف بيطلع من تحت.',
          'Sorting, a filter, search, pages and a choice of columns. Press any row. On a phone each row is a block and the record rises from the bottom.',
        )}
      >
        <PropertyList />
      </Pattern>
      <Pattern
        title={say('صفحة سجل', 'A record’s own page')}
        text={say(
          'الأول هو إيه وواقف فين، وبعدها خطوة واحدة جاية. اللي مايقدرش ياخدها بيشوف السبب ومين يقدر.',
          'First what it is and where it stands, then one next step. Whoever may not take it sees the reason and who can.',
        )}
      >
        <RecordPage />
      </Pattern>
      <Pattern
        title={say('لوحة أرقام', 'A dashboard')}
        text={say(
          'أرقام قليلة في سطر واحد، وكل رقم متقارن بحاجة. الشغل المستني قبل الرسوم.',
          'A few figures in one row, each compared with something. Waiting work comes before charts.',
        )}
      >
        <Dashboard />
      </Pattern>
    </div>
  );
}

const PAGE_SIZE = 5;

function PropertyList() {
  const say = useSay();
  const lang = useLang();
  const words = useWords();
  const toast = useToast();
  const proofs = usePropertyProofs();
  const [search, setSearch] = useState('');
  const [types, setTypes] = useState<string[]>([]);
  const [sort, setSort] = useState<Sort>({ key: 'price', descending: true });
  const [page, setPage] = useState(1);
  const [hidden, setHidden] = useState<string[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);

  const typeNames = {
    factory: say('مصنع', 'Factory'),
    warehouse: say('مخزن', 'Warehouse'),
    shop: say('محل', 'Shop'),
    showroom: say('معرض', 'Showroom'),
  };
  const nameOf = (p: DemoProperty) => `${typeNames[p.type]}${words.join}${say(...p.area)}`;
  const matching = DEMO_PROPERTIES.filter(
    (p) =>
      (types.length === 0 || types.includes(p.type)) &&
      (!search.trim() ||
        `${nameOf(p)} ${p.refNo}`.toLowerCase().includes(search.trim().toLowerCase())),
  );
  const shown = sortAndPage(
    matching,
    { sort, page },
    (p, key) => (key === 'price' ? Number(p.price) : key === 'proofs' ? p.proven : nameOf(p)),
    PAGE_SIZE,
    lang,
  );
  const clear = () => {
    setSearch('');
    setTypes([]);
    setPage(1);
  };
  const status = (p: DemoProperty) =>
    p.proven >= 4 ? (
      <StatusTag tone="success">{say('موثق', 'Verified')}</StatusTag>
    ) : p.proven === 0 ? (
      <StatusTag tone="neutral">{say('مسودة', 'Draft')}</StatusTag>
    ) : (
      <StatusTag tone="info">{say('قيد التوثيق', 'Being verified')}</StatusTag>
    );
  const columns: Column<DemoProperty>[] = [
    {
      key: 'name',
      header: say('العقار', 'Property'),
      sortable: true,
      cell: (p) => (
        <>
          <span className="block font-medium">{nameOf(p)}</span>
          <Ltr className="text-caption text-muted">{p.refNo}</Ltr>
        </>
      ),
    },
    {
      key: 'size',
      header: say('المساحة', 'Size'),
      cell: (p) => (
        <span className="tabular">
          {p.size} {say('م²', 'm²')}
        </span>
      ),
    },
    {
      key: 'proofs',
      header: say('الإثباتات', 'Proofs'),
      sortable: true,
      cell: (p) => <EvidenceRing links={proofs(p.proven)} />,
    },
    { key: 'status', header: say('الحالة', 'Status'), phone: 'side', cell: status },
    {
      key: 'price',
      header: say('السعر', 'Price'),
      sortable: true,
      numeric: true,
      cell: (p) => <Money piastres={p.price} className="font-medium" />,
    },
  ];
  const visible = columns.filter((c) => !hidden.includes(c.key));
  const open = DEMO_PROPERTIES.find((p) => p.refNo === openId);
  const filtered = search.trim() !== '' || types.length > 0;
  return (
    <>
      <Toolbar
        end={
          <>
            <SortMenu columns={visible} sort={sort} onSort={setSort} />
            <ColumnsMenu columns={columns} hidden={hidden} onChange={setHidden} />
          </>
        }
      >
        <SearchField
          label={say('دوّر بالاسم أو الرقم المرجعي', 'Search by name or reference')}
          value={search}
          onChange={(next) => {
            setSearch(next);
            setPage(1);
          }}
        />
        <FilterChip
          label={say('النوع', 'Type')}
          options={Object.entries(typeNames).map(([value, label]) => ({ value, label }))}
          value={types}
          onChange={(next) => {
            setTypes(next);
            setPage(1);
          }}
        />
        {filtered && <ClearFilters onClear={clear} />}
      </Toolbar>
      <WithPanel
        panel={
          <SidePanel
            open={open !== undefined}
            id={open?.refNo ?? ''}
            title={open ? nameOf(open) : ''}
            subtitle={<Ltr>{open?.refNo}</Ltr>}
            onClose={() => setOpenId(null)}
          >
            {open && (
              <>
                <KeyValues
                  items={[
                    { label: say('السعر', 'Price'), value: <Money piastres={open.price} /> },
                    { label: say('الحالة', 'Status'), value: status(open) },
                  ]}
                />
                <h3 className="border-t border-line pt-3 text-caption text-muted">
                  {say('الإثباتات', 'Proofs')}
                </h3>
                <EvidenceList links={proofs(open.proven)} />
              </>
            )}
          </SidePanel>
        }
      >
        <Panel flush>
          <DataTable
            caption={say('عقارات تجريبية', 'Demo properties')}
            columns={visible}
            rows={shown.rows}
            rowKey={(p) => p.refNo}
            sort={sort}
            onSort={(next) => {
              setSort(next);
              setPage(1);
            }}
            paging={{
              page: shown.page,
              pageSize: PAGE_SIZE,
              total: matching.length,
              onPage: setPage,
            }}
            open={{
              verb: say('افتح ملف', 'Open the record of'),
              onOpen: (p) => setOpenId(p.refNo),
              current: openId,
            }}
            selection={{
              ids: chosen,
              onChange: setChosen,
              name: nameOf,
              actions: (
                <Button
                  size="sm"
                  onClick={() =>
                    toast(say('تجربة بس، مفيش حاجة اتنقلت', 'A demo: nothing was moved'))
                  }
                >
                  {say('انقل لموظف تاني', 'Hand to someone else')}
                </Button>
              ),
            }}
            empty={
              <EmptyState
                title={say('مفيش عقار بالمواصفات دي', 'No property matches')}
                action={<ClearFilters onClear={clear} />}
              >
                {say('جرّب نوع تاني أو كلمة أقصر.', 'Try another type or a shorter word.')}
              </EmptyState>
            }
          />
        </Panel>
      </WithPanel>
    </>
  );
}

function RecordPage() {
  const say = useSay();
  const proofs = useDealProofs()(4);
  return (
    <div className="flex flex-col gap-4">
      <RecordHeader
        mark={<EvidenceRing links={proofs} size="large" />}
        // The page's own title is above, so this specimen is a level lower.
        titleAs="h3"
        title={say('بيع مصنع 2,000 م²', 'Sale of a 2,000 m² factory')}
        subtitle={<Ltr>DEMO-DEAL-2026-000014</Ltr>}
        status={<StatusTag tone="info">{say('قيد التوثيق', 'Being documented')}</StatusTag>}
        figure={{
          label: say('قيمة العقد', 'Contract value'),
          value: <Money piastres="5000000000" />,
          note: say('النسخة 2', 'Version 2'),
        }}
        next={
          <NextStep
            ready={false}
            icon={<CircleAlert aria-hidden />}
            action={<Button disabled>{say('اطلب الاعتماد', 'Ask for approval')}</Button>}
          >
            <b className="font-medium">
              {say('ناقص إثبات أول دفعة.', 'Proof of the first payment is missing.')}
            </b>{' '}
            {say('المبيعات هي اللي بترفعه.', 'Sales uploads it.')}
          </NextStep>
        }
      />
      <Columns>
        <Panel title={say('اللي حصل', 'What happened')}>
          <Timeline
            label={say('اللي حصل في الصفقة', 'What happened in the deal')}
            items={[
              {
                id: 'pay',
                title: say('أول دفعة', 'First payment'),
                detail: say('مستنيين إثبات الدفع', 'Waiting for proof of payment'),
                done: false,
              },
              {
                id: 'contract',
                title: say('اترفعت نسخة العقد 2', 'Contract version 2 uploaded'),
                detail: say('منى تجربة، والقيمة متراجعة', 'Mona Demo. The value was checked'),
                when: <DateText value="2026-11-20T11:00:00Z" as="short" />,
              },
              {
                id: 'visit',
                title: say('معاينة تمت', 'Viewing done'),
                detail: say('طارق تجربة، بإقرار موقّع', 'Tarek Demo, with a signed acknowledgment'),
                when: <DateText value="2026-11-09T11:00:00Z" as="short" />,
              },
            ]}
          />
        </Panel>
        <Panel title={say('البيانات', 'Details')}>
          <KeyValues
            items={[
              { label: say('المسؤول', 'In charge'), value: say('منى تجربة', 'Mona Demo') },
              { label: say('المنطقة', 'Area'), value: say('العاشر من رمضان', '10th of Ramadan') },
              {
                label: say('الحماية لحد', 'Protected until'),
                value: <DateText value="2027-11-03T10:00:00Z" />,
              },
            ]}
          />
        </Panel>
      </Columns>
    </div>
  );
}

function Dashboard() {
  const say = useSay();
  return (
    <div className="flex flex-col gap-4">
      <Figures
        label={say('أرقام الشهر، متألفة', 'This month, invented')}
        items={[
          {
            label: say('طلبات مفتوحة', 'Open requests'),
            value: '23',
            note: say('الشهر اللي فات 19', '19 last month'),
          },
          {
            label: say('متابعات متأخرة', 'Late follow-ups'),
            value: '4',
            note: say('أقدمها من يومين', 'The oldest is two days late'),
          },
          {
            label: say('صفقات مستنية اعتماد', 'Deals to approve'),
            value: '2',
            note: say('عند المالية', 'With finance'),
          },
          {
            label: say('عمولات محصلة', 'Commission collected'),
            value: <Money piastres="71250000" />,
            note: (
              <>
                {say('من', 'of')} <Money piastres="133750000" />
              </>
            ),
          },
        ]}
      />
      <Panel title={say('آخر اللي حصل', 'Latest activity')}>
        <ActivityList
          label={say('آخر اللي حصل', 'Latest activity')}
          items={[
            {
              id: '1',
              person: say('منى تجربة', 'Mona Demo'),
              text: say('رفعت نسخة العقد 2 لصفقة مصنع العاشر', 'uploaded version 2 of a contract'),
              when: say('من 12 دقيقة', '12 minutes ago'),
            },
            {
              id: '2',
              person: say('طارق تجربة', 'Tarek Demo'),
              text: say(
                'راجع ملكية محل مدينة نصر',
                'reviewed the ownership of a shop in Nasr City',
              ),
              when: say('من ساعة', 'an hour ago'),
            },
            {
              id: '3',
              person: say('هدى تجربة', 'Hoda Demo'),
              text: say('حددت معاينة بكرة 11 الصبح', 'booked a viewing for tomorrow at 11'),
              when: say('من 3 ساعات', '3 hours ago'),
            },
          ]}
        />
      </Panel>
    </div>
  );
}
