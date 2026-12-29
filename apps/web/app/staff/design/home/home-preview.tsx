'use client';
import {
  Button,
  cn,
  Dialog,
  type DrawnProperty,
  EmptyState,
  Money,
  PropertyCard,
  PropertyDrawing,
  SelectField,
  StatusTag,
  StreetDrawing,
} from '@madar/ui';
import { Check, Search } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { PublicFrame } from '../../../components/public-frame';

type Sector = 'industrial' | 'commercial';

interface Listing {
  sector: Sector;
  type: string;
  title: string;
  area: string;
  operation: 'sale' | 'rent';
  price: string;
  refNo: string;
  size: number;
  /** Metres. Asked for only behind the commercial door. */
  front?: number;
  more?: { label: string; value: string };
  drawing: DrawnProperty;
}
const LISTINGS: Listing[] = [
  {
    sector: 'industrial',
    type: 'مصنع',
    title: 'مصنع بارتفاع 9 متر وكهرباء 500 ك.ف.أ',
    area: 'العاشر من رمضان',
    operation: 'sale',
    price: '5000000000',
    refNo: 'DEMO-L-2026-000021',
    size: 2000,
    more: { label: 'البوابات', value: '2' },
    drawing: { kind: 'factory', heightM: 9, gates: 2 },
  },
  {
    sector: 'industrial',
    type: 'مخزن',
    title: 'مخزن بأربع بوابات تحميل',
    area: 'العاشر من رمضان',
    operation: 'rent',
    price: '9000000',
    refNo: 'DEMO-L-2026-000023',
    size: 1200,
    more: { label: 'البوابات', value: '4' },
    drawing: { kind: 'warehouse', heightM: 7, gates: 4 },
  },
  {
    sector: 'industrial',
    type: 'أرض صناعية',
    title: 'أرض صناعية بواجهة 30 متر',
    area: 'العاشر من رمضان',
    operation: 'sale',
    price: '1800000000',
    refNo: 'DEMO-L-2026-000025',
    size: 1500,
    drawing: { kind: 'land', frontageM: 30 },
  },
  {
    sector: 'commercial',
    type: 'محل',
    title: 'محل ناصية قريب من المترو',
    area: 'مدينة نصر',
    operation: 'rent',
    price: '4000000',
    refNo: 'DEMO-L-2026-000022',
    size: 85,
    front: 6,
    drawing: { kind: 'shop', frontageM: 6 },
  },
  {
    sector: 'commercial',
    type: 'معرض',
    title: 'معرض على شارعين',
    area: 'التجمع الخامس',
    operation: 'rent',
    price: '16000000',
    refNo: 'DEMO-L-2026-000024',
    size: 260,
    front: 14,
    drawing: { kind: 'shop', frontageM: 14 },
  },
  {
    sector: 'commercial',
    type: 'وحدة في مول',
    title: 'وحدة دور أرضي جنب المدخل',
    area: 'التجمع الخامس',
    operation: 'rent',
    price: '7600000',
    refNo: 'DEMO-L-2026-000026',
    size: 110,
    front: 8,
    drawing: { kind: 'shop', frontageM: 8 },
  },
];

/** Each door changes the types, the areas and the last question (specification §1.1). */
const DOORS: Record<
  Sector,
  { name: string; text: string; types: string[]; areas: string[]; special: string; from: number[] }
> = {
  industrial: {
    name: 'صناعي ولوجستي',
    text: 'مصانع، مخازن، أراضي صناعية',
    types: ['مصنع', 'مخزن', 'أرض صناعية'],
    areas: ['العاشر من رمضان'],
    special: 'المساحة',
    from: [1000, 2000, 5000],
  },
  commercial: {
    name: 'تجاري',
    text: 'محلات، معارض، وحدات في مول',
    types: ['محل', 'معرض', 'وحدة في مول'],
    areas: ['مدينة نصر', 'التجمع الخامس'],
    special: 'عرض الواجهة',
    from: [6, 10],
  },
};
const SECTORS = ['industrial', 'commercial'] as const;

const number = new Intl.NumberFormat('en-US');
const options = (first: string, rest: string[]) => [
  { value: '', label: first },
  ...rest.map((label) => ({ value: label, label })),
];

interface Wanted {
  operation: string;
  type: string;
  area: string;
  from: string;
}
const ANYTHING: Wanted = { operation: '', type: '', area: '', from: '' };

export function HomePreview() {
  const [sector, setSector] = useState<Sector>('industrial');
  const [wanted, setWanted] = useState(ANYTHING);
  const [searched, setSearched] = useState<Wanted | null>(null);
  const results = useRef<HTMLHeadingElement>(null);
  return (
    <PublicFrame
      links={[
        { href: '#listings', label: 'العقارات' },
        { href: '#how', label: 'إزاي بنشتغل' },
        { href: '#cost', label: 'هتدفع إيه' },
        { href: '#request', label: 'سيب طلبك' },
      ]}
    >
      <Hero sector={sector}>
        <Finder
          sector={sector}
          onSector={(next) => {
            setSector(next);
            setWanted({ ...ANYTHING, operation: wanted.operation });
            setSearched(null);
          }}
          wanted={wanted}
          onWanted={setWanted}
          onSearch={() => {
            setSearched(wanted);
            results.current?.focus();
          }}
        />
      </Hero>
      <Listings
        sector={sector}
        searched={searched}
        heading={results}
        onClear={() => {
          setWanted(ANYTHING);
          setSearched(null);
        }}
      />
      <HowWeWork />
      <Reviewed />
      <Cost />
      <Branches />
      <Forms />
    </PublicFrame>
  );
}

/** The slogan, the title and "nothing residential" are the words of the specification (§1.1). */
function Hero({ sector, children }: { sector: Sector; children: ReactNode }) {
  return (
    <section>
      <div className="mx-auto max-w-6xl px-5 pt-8 md:pt-9">
        <div className="flex flex-wrap items-center gap-3 pb-3">
          <p className="text-lead font-semibold text-accent-text">من المصنع للمحل</p>
          <StatusTag tone="warning">بيانات تجريبية</StatusTag>
        </div>
        <h1 className="text-hero font-semibold">
          <span className="block">عقارات الشغل الموثقة:</span>{' '}
          <span className="block">مصانع، مخازن، محلات</span>
        </h1>
        <p className="max-w-xl pt-3 text-lead text-muted">
          مفيش سكني. كل عقار متراجع قبل ما تشوفه، والبحث والمعاينة ببلاش.
        </p>
      </div>
      <StreetDrawing
        about={sector === 'industrial' ? 'factory' : 'shop'}
        className="mt-2 h-48 w-full md:h-72"
      />
      <div className="on-frame bg-frame text-on-frame">
        <div className="mx-auto max-w-6xl px-5 pb-7">{children}</div>
      </div>
    </section>
  );
}

/** Two doors in the ground of the street, each under its own building, and the search inside. */
function Finder({
  sector,
  onSector,
  wanted,
  onWanted,
  onSearch,
}: {
  sector: Sector;
  onSector: (sector: Sector) => void;
  wanted: Wanted;
  onWanted: (wanted: Wanted) => void;
  onSearch: () => void;
}) {
  const door = DOORS[sector];
  const field = (name: keyof Wanted) => ({
    value: wanted[name],
    onChange: (e: { target: { value: string } }) => onWanted({ ...wanted, [name]: e.target.value }),
  });
  const unit = sector === 'industrial' ? 'م²' : 'م';
  return (
    <form
      aria-label="بحث عن عقار"
      onSubmit={(e) => {
        e.preventDefault();
        onSearch();
      }}
    >
      <fieldset className="grid min-w-0 grid-cols-2">
        <legend className="sr-only">بتدور على إيه؟</legend>
        {SECTORS.map((value, i) => (
          <label
            key={value}
            className={cn(
              'relative cursor-pointer border-t-3 border-transparent py-4 text-on-frame-muted transition-colors hover:text-on-frame has-checked:border-frame-accent has-checked:text-on-frame has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-frame-accent',
              i === 0 ? 'pe-4' : 'ps-4',
            )}
          >
            <input
              type="radio"
              name="sector"
              value={value}
              checked={sector === value}
              onChange={() => onSector(value)}
              className="sr-only"
            />
            <span className="block text-lead font-semibold md:text-title">{DOORS[value].name}</span>
            <span className="block text-caption text-on-frame-muted md:text-body">
              {DOORS[value].text}
            </span>
          </label>
        ))}
      </fieldset>
      <div className="grid grid-cols-2 items-end gap-x-4 gap-y-3 border-t border-frame-line pt-4 md:grid-cols-[1fr_1fr_1fr_1fr_auto] [&_select]:border-transparent">
        <SelectField
          label="بيع ولا إيجار"
          options={options('الاتنين', ['بيع', 'إيجار'])}
          {...field('operation')}
        />
        <SelectField label="النوع" options={options('كل الأنواع', door.types)} {...field('type')} />
        <SelectField
          label="المنطقة"
          options={options('كل المناطق', door.areas)}
          {...field('area')}
        />
        <SelectField
          label={door.special}
          options={[
            { value: '', label: 'مش فارقة' },
            ...door.from.map((n) => ({
              value: String(n),
              label: `${number.format(n)} ${unit} فأكتر`,
            })),
          ]}
          {...field('from')}
        />
        <Button
          type="submit"
          variant="primary"
          className="min-h-11 px-8 max-md:col-span-2 md:min-h-11"
        >
          <Search aria-hidden />
          دوّر
        </Button>
      </div>
    </form>
  );
}

const matches = (l: Listing, w: Wanted) =>
  (!w.operation || w.operation === (l.operation === 'sale' ? 'بيع' : 'إيجار')) &&
  (!w.type || w.type === l.type) &&
  (!w.area || w.area === l.area) &&
  (!w.from || (l.sector === 'industrial' ? l.size : (l.front ?? 0)) >= Number(w.from));

function Listings({
  sector,
  searched,
  heading,
  onClear,
}: {
  sector: Sector;
  searched: Wanted | null;
  heading: React.Ref<HTMLHeadingElement>;
  onClear: () => void;
}) {
  const found = LISTINGS.filter((l) => l.sector === sector && matches(l, searched ?? ANYTHING));
  return (
    <section
      id="listings"
      aria-labelledby="listings-title"
      className="mx-auto max-w-6xl px-5 pt-12 pb-16"
    >
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <h2
          id="listings-title"
          ref={heading}
          tabIndex={-1}
          className="scroll-mt-6 text-title font-semibold outline-none"
        >
          {searched ? `نتايج البحث: ${found.length}` : 'عقارات مختارة'}
        </h2>
        {searched && (
          <Button variant="quiet" onClick={onClear}>
            امسح البحث
          </Button>
        )}
      </div>
      {found.length === 0 ? (
        <div className="mt-5 rounded-panel border border-line bg-surface">
          <EmptyState
            title="مفيش عقار بالمواصفات دي دلوقتي"
            action={
              <Button variant="primary" asChild>
                <a href="#request">سيب طلبك</a>
              </Button>
            }
          >
            اكتب اللي محتاجه، وفريق مدار يدوّرلك.
          </EmptyState>
        </div>
      ) : (
        <div className="grid gap-5 pt-5 sm:grid-cols-2 lg:grid-cols-3">
          {found.map((l) => (
            <PropertyCard
              key={l.refNo}
              href="#listings"
              title={l.title}
              area={l.area}
              operation={l.operation}
              pricePiastres={l.price}
              refNo={l.refNo}
              specs={[
                { label: 'المساحة', value: `${number.format(l.size)} م²` },
                ...(l.front ? [{ label: 'الواجهة', value: `${l.front} م` }] : []),
                ...(l.more ? [l.more] : []),
              ]}
              image={<PropertyDrawing property={l.drawing} />}
            />
          ))}
        </div>
      )}
      <p className="pt-5 text-caption text-muted">
        العنوان ورقم القطعة وبيانات المالك مش بيتنشروا. الرسومات توضيحية لحد ما صور العقار تتراجع.
      </p>
    </section>
  );
}

/** A real order: the client goes through these four in turn. The deal is agreed offline (§1). */
function HowWeWork() {
  return (
    <section id="how" aria-labelledby="how-title" className="border-t border-line bg-sunken">
      <div className="mx-auto max-w-6xl px-5 py-16">
        <h2 id="how-title" className="text-display font-semibold">
          إزاي بنشتغل
        </h2>
        <ol className="grid gap-y-7 pt-8 md:grid-cols-4">
          {[
            ['دوّر أو سيب طلبك', 'بالنوع والمنطقة والمساحة والميزانية ونشاطك.'],
            ['اطلب معاينة', 'برقم موبايلك. بتقرا الإقرار ونسبة العمولة، وتأكّد بكود.'],
            ['عاين مع فريق مدار', 'حد من الفريق بيحضر معاك المعاينة.'],
            ['اتفق ووقّع', 'مدار بتدير التفاوض، والعقد بينك وبين المالك.'],
          ].map(([title, text], i) => (
            <li
              key={title}
              className="relative max-md:ps-13 md:pe-7 md:pt-13 max-md:not-last:before:absolute max-md:not-last:before:start-4.5 max-md:not-last:before:top-10 max-md:not-last:before:-bottom-6 max-md:not-last:before:border-s max-md:not-last:before:border-line-strong md:not-last:before:absolute md:not-last:before:start-12 md:not-last:before:end-3 md:not-last:before:top-4.5 md:not-last:before:border-t md:not-last:before:border-line-strong"
            >
              <span
                aria-hidden
                className="tabular absolute start-0 top-0 grid size-9 place-items-center rounded-full bg-frame font-semibold text-on-frame"
              >
                {i + 1}
              </span>
              <h3 className="text-lead font-semibold">{title}</h3>
              <p className="text-muted">{text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** BR-29 and BR-30, in the visitor's words. */
function Reviewed() {
  return (
    <section aria-labelledby="reviewed-title" className="border-y border-line bg-surface">
      <div className="mx-auto grid max-w-6xl gap-x-16 gap-y-8 px-5 py-16 md:grid-cols-[2fr_3fr]">
        <div>
          <h2 id="reviewed-title" className="text-display font-semibold text-balance">
            مفيش عقار بينزل بموافقة شخص واحد
          </h2>
          <p className="max-w-md pt-3 text-muted">
            كل عقار بيعدّي على اتنين مختلفين من فريق مدار. اللي بيراجع الملكية مش هو اللي بيراجع صفة
            صاحب العرض.
          </p>
        </div>
        <ul className="divide-y divide-line border-y border-line">
          {[
            ['مستندات الملكية', 'مين المالك، والعقار فعلًا باسمه.'],
            ['صفة اللي بيعرض', 'مالك، أو معاه توكيل أو تفويض يسمح له يعرض.'],
            [
              'خصوصية المكان',
              'العنوان ورقم القطعة وبيانات المالك مش بتتنشر، ولا بتبان في الصور والفيديو.',
            ],
          ].map(([title, text]) => (
            <li key={title} className="flex gap-4 py-5">
              <span
                aria-hidden
                className="grid size-7 shrink-0 place-items-center rounded-full border-2 border-accent text-accent-text"
              >
                <Check className="size-4" strokeWidth={3} />
              </span>
              <div>
                <h3 className="text-lead font-semibold">{title}</h3>
                <p className="text-muted">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** BR-08, BR-09 and the disclosure in BR-47. The tax line stays open until the accountant decides. */
function Cost() {
  return (
    <section id="cost" aria-labelledby="cost-title" className="mx-auto max-w-6xl px-5 py-16">
      <h2 id="cost-title" className="text-display font-semibold">
        هتدفع إيه، ومتى
      </h2>
      <dl className="mt-6 border-t border-line-strong">
        {[
          {
            what: 'البحث والمعاينة',
            figure: 'ببلاش',
            when: 'المعاينة بتبدأ بإقرار بكود على موبايلك، وفيه نسبة العمولة لو الصفقة تمت.',
          },
          {
            what: 'لو اشتريت',
            figure: '1.25%',
            when: (
              <>
                من قيمة العقد النهائية. عقد بـ <Money piastres="5000000000" /> عمولتك فيه{' '}
                <Money piastres="62500000" className="font-semibold text-ink" />.
              </>
            ),
          },
          {
            what: 'لو استأجرت',
            figure: 'ربع شهر',
            when: (
              <>
                من الإيجار الشهري، مرة واحدة. إيجار <Money piastres="4000000" /> عمولتك فيه{' '}
                <Money piastres="1000000" className="font-semibold text-ink" />.
              </>
            ),
          },
        ].map((row) => (
          <div
            key={row.what}
            className="grid items-baseline gap-x-8 border-b border-line py-5 md:grid-cols-[1fr_1fr_2fr]"
          >
            <dt className="text-lead font-medium">{row.what}</dt>
            <dd className="text-display font-semibold">{row.figure}</dd>
            <dd className="text-muted">{row.when}</dd>
          </div>
        ))}
      </dl>
      <p className="pt-4 text-caption text-muted">
        العمولة بتتدفع بعد توقيع العقد وأول دفعة، ولو الصفقة ماتمتش مفيش عمولة. [الضريبة: النص مستني
        قرار D-04]
      </p>
    </section>
  );
}

/** For chains and franchises: one request for more than one place. */
function Branches() {
  return (
    <section aria-labelledby="branches-title" className="on-frame bg-frame text-on-frame">
      <div className="mx-auto grid max-w-6xl items-center gap-x-12 gap-y-6 px-5 py-12 md:grid-cols-[3fr_2fr]">
        <div>
          <h2 id="branches-title" className="text-display font-semibold">
            بتفتح فروع؟
          </h2>
          <p className="max-w-xl pt-2 text-on-frame-muted">
            لسلاسل المحلات والفرانشايز والمصانع اللي عايزة منفذ بيع: سيب مواصفات الفرع مرة واحدة،
            وفريق مدار يجمعلك أكتر من موقع مناسب ويرتب المعاينات.
          </p>
          <div className="pt-5">
            <FormWindow button="سيب طلب فرع" form="سيب طلبك" asks={REQUEST_FIELDS} />
          </div>
        </div>
        <ShopRow />
      </div>
    </section>
  );
}

/** The same shop three times, as one brand on three streets. */
const ShopRow = () => (
  <svg viewBox="0 0 360 120" aria-hidden fill="none" className="w-full max-md:hidden">
    <path d="M0 116h360" className="stroke-frame-line" strokeWidth="2" />
    {[0, 1, 2].map((i) => {
      const x = 14 + i * 118;
      return (
        <g key={i}>
          <path d={`M${x} 116V${34 - i * 8}h96V116`} className="fill-frame-active" />
          <path d={`M${x - 4} 62h104v14h-104z`} className="fill-frame-accent" />
          <path
            d={`M${x + 10} 116V84h76v32M${x + 36} 84v32M${x + 60} 84v32`}
            className="stroke-on-frame-muted"
            strokeWidth="1.5"
          />
        </g>
      );
    })}
  </svg>
);

const REQUEST_FIELDS =
  'العملية، النوع، المناطق، المساحة، الميزانية، النشاط، موعد البدء، والاسم والموبايل.';

function Forms() {
  return (
    <section
      id="request"
      aria-label="سيب طلبك أو رشّح عقار"
      className="mx-auto max-w-6xl px-5 py-16"
    >
      <div className="grid gap-5 md:grid-cols-2">
        {[
          {
            title: 'مش لاقي اللي محتاجه؟',
            text: 'اكتب نشاطك والمساحة والميزانية، وفريق مدار يدوّرلك.',
            action: <FormWindow primary button="سيب طلبك" form="سيب طلبك" asks={REQUEST_FIELDS} />,
          },
          {
            title: 'تعرف مصنع أو محل فاضي؟',
            text: 'رشّحه لمدار برقم المالك، بشرط إن المالك يكون عارف.',
            action: (
              <FormWindow
                button="رشّح عقار"
                form="رشّح عقار"
                asks="النوع، المنطقة، المساحة التقريبية، العملية، اسم المالك وموبايله، وتأكيد إن المالك يعلم."
              />
            ),
          },
        ].map(({ title, text, action }) => (
          <div key={title} className="rounded-panel border border-line bg-surface p-6 md:p-7">
            <h2 className="text-title font-semibold">{title}</h2>
            <p className="pt-1 pb-5 text-muted">{text}</p>
            {action}
          </div>
        ))}
      </div>
    </section>
  );
}

/** The forms belong to later modules. Until then the button says so instead of doing nothing. */
function FormWindow({
  button,
  form,
  asks,
  primary = false,
}: {
  button: string;
  form: string;
  asks: string;
  primary?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      trigger={<Button variant={primary ? 'primary' : 'secondary'}>{button}</Button>}
      title={`فورم «${form}» لسه ما اتبناش`}
      description="ده تصميم الصفحة الرئيسية بس."
      footer={
        <Button variant="primary" onClick={() => setOpen(false)}>
          تمام
        </Button>
      }
    >
      <p>الزرار ده هيفتح فورم فيه: {asks}</p>
    </Dialog>
  );
}
