'use client';
import {
  Button,
  cn,
  type DrawnProperty,
  Money,
  PropertyCard,
  PropertyDrawing,
  SelectField,
} from '@madar/ui';
import { Check, Search } from 'lucide-react';
import { useState } from 'react';
import { PublicFrame } from '../../../components/public-frame';
import { PublicHero } from '../../../components/public-hero';

type Sector = 'industrial' | 'commercial';

const LISTINGS: {
  sector: Sector;
  title: string;
  area: string;
  operation: 'sale' | 'rent';
  price: string;
  refNo: string;
  specs: { label: string; value: string }[];
  drawing: DrawnProperty;
}[] = [
  {
    sector: 'industrial',
    title: 'مصنع بارتفاع 9 متر وكهرباء 500 ك.ف.أ',
    area: 'العاشر من رمضان',
    operation: 'sale',
    price: '5000000000',
    refNo: 'DEMO-L-2026-000021',
    specs: [
      { label: 'المساحة', value: '2,000 م²' },
      { label: 'البوابات', value: '2' },
    ],
    drawing: { kind: 'factory', heightM: 9, gates: 2 },
  },
  {
    sector: 'industrial',
    title: 'مخزن بأربع بوابات تحميل',
    area: 'العاشر من رمضان',
    operation: 'rent',
    price: '9000000',
    refNo: 'DEMO-L-2026-000023',
    specs: [
      { label: 'المساحة', value: '1,200 م²' },
      { label: 'البوابات', value: '4' },
    ],
    drawing: { kind: 'warehouse', heightM: 7, gates: 4 },
  },
  {
    sector: 'industrial',
    title: 'أرض صناعية بواجهة 30 متر',
    area: 'العاشر من رمضان',
    operation: 'sale',
    price: '1800000000',
    refNo: 'DEMO-L-2026-000025',
    specs: [{ label: 'المساحة', value: '1,500 م²' }],
    drawing: { kind: 'land', frontageM: 30 },
  },
  {
    sector: 'commercial',
    title: 'محل بواجهة 6 متر',
    area: 'مدينة نصر',
    operation: 'rent',
    price: '4000000',
    refNo: 'DEMO-L-2026-000022',
    specs: [
      { label: 'المساحة', value: '85 م²' },
      { label: 'الدور', value: 'أرضي' },
    ],
    drawing: { kind: 'shop', frontageM: 6 },
  },
  {
    sector: 'commercial',
    title: 'معرض بواجهة 14 متر',
    area: 'التجمع الخامس',
    operation: 'rent',
    price: '16000000',
    refNo: 'DEMO-L-2026-000024',
    specs: [
      { label: 'المساحة', value: '260 م²' },
      { label: 'الدور', value: 'أرضي' },
    ],
    drawing: { kind: 'shop', frontageM: 14 },
  },
];

const AREAS: Record<Sector, string[]> = {
  industrial: ['العاشر من رمضان'],
  commercial: ['مدينة نصر', 'التجمع الخامس'],
};

const options = (first: string, rest: string[]) => [
  { value: '', label: first },
  ...rest.map((label) => ({ value: label, label })),
];

export function HomePreview() {
  const [sector, setSector] = useState<Sector>('industrial');
  return (
    <PublicFrame
      links={[
        { href: '#listings', label: 'العقارات' },
        { href: '#cost', label: 'هتدفع إيه' },
        { href: '#request', label: 'اطلب عقار بمواصفاتك' },
      ]}
    >
      <PublicHero>
        <SearchBar sector={sector} onSector={setSector} />
      </PublicHero>
      <Listings sector={sector} />
      <Reviewed />
      <Cost />
      <Request />
    </PublicFrame>
  );
}

function SearchBar({ sector, onSector }: { sector: Sector; onSector: (s: Sector) => void }) {
  return (
    <form
      aria-label="بحث عن عقار"
      onSubmit={(e) => {
        e.preventDefault();
        document.getElementById('listings')?.scrollIntoView({ behavior: 'smooth' });
      }}
    >
      <fieldset className="flex gap-6">
        <legend className="sr-only">نوع العقار</legend>
        {(
          [
            ['industrial', 'صناعي'],
            ['commercial', 'تجاري'],
          ] as const
        ).map(([value, label]) => (
          <label
            key={value}
            className={cn(
              'flex min-h-11 cursor-pointer items-center border-b-2 text-lead has-focus-visible:outline-2 has-focus-visible:outline-frame-accent',
              sector === value
                ? 'border-on-frame font-semibold'
                : 'border-transparent opacity-80 hover:opacity-100',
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
            {label}
          </label>
        ))}
      </fieldset>
      <div className="grid grid-cols-2 items-end gap-4 pt-4 md:grid-cols-[1fr_1fr_1fr_auto] [&_select]:border-transparent">
        <SelectField key={sector} label="المنطقة" options={options('كل المناطق', AREAS[sector])} />
        <SelectField label="بيع ولا إيجار" options={options('الاتنين', ['بيع', 'إيجار'])} />
        <SelectField
          label="المساحة"
          options={options(
            'أي مساحة',
            sector === 'industrial'
              ? ['لحد 1,000 م²', '1,000 لـ 3,000 م²', 'أكتر من 3,000 م²']
              : ['لحد 100 م²', '100 لـ 300 م²', 'أكتر من 300 م²'],
          )}
        />
        <Button type="submit" variant="primary" className="min-h-11 px-8 md:min-h-11">
          <Search aria-hidden />
          دوّر
        </Button>
      </div>
    </form>
  );
}

function Listings({ sector }: { sector: Sector }) {
  return (
    <section
      id="listings"
      aria-labelledby="listings-title"
      className="mx-auto max-w-6xl px-5 pt-14 pb-16"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 id="listings-title" className="text-title font-semibold">
          {sector === 'industrial' ? 'مصانع ومخازن وأراضي' : 'محلات ومعارض'}
        </h2>
        <p className="text-caption text-muted">
          رسومات توضيحية لحد ما صور العقار تتراجع. البيانات تجريبية.
        </p>
      </div>
      <div className="grid gap-5 pt-6 sm:grid-cols-2 lg:grid-cols-3">
        {LISTINGS.filter((l) => l.sector === sector).map((l) => (
          <PropertyCard
            key={l.refNo}
            href="#listings"
            title={l.title}
            area={l.area}
            operation={l.operation}
            pricePiastres={l.price}
            refNo={l.refNo}
            specs={l.specs}
            image={<PropertyDrawing property={l.drawing} />}
          />
        ))}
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

function Request() {
  return (
    <section
      id="request"
      aria-labelledby="request-title"
      className="border-t border-line bg-sunken"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-10 gap-y-6 px-5 py-12">
        <div>
          <h2 id="request-title" className="text-title font-semibold">
            مش لاقي اللي محتاجه؟
          </h2>
          <p className="max-w-xl pt-1">
            اكتب النشاط والمساحة والارتفاع والكهرباء اللي محتاجهم، وفريق مدار يدوّرلك.
          </p>
        </div>
        <Button variant="primary" className="px-6">
          اطلب عقار بمواصفاتك
        </Button>
      </div>
    </section>
  );
}
