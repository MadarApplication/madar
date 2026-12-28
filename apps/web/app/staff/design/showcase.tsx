'use client';
import {
  Button,
  Checkbox,
  CodeField,
  CommissionLines,
  DataTable,
  DateText,
  Dialog,
  DisclosurePanel,
  Drawer,
  EmptyState,
  ErrorState,
  EvidenceStrip,
  KeyValues,
  Ltr,
  Money,
  Notice,
  OfflineBanner,
  PageHeader,
  Panel,
  PermissionState,
  PhoneField,
  PropertyCard,
  PropertyDrawing,
  Section,
  Skeleton,
  StatusTag,
  TextField,
  TwoPersonGate,
} from '@madar/ui';
import { Plus } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { NAV } from '../../components/staff-nav';
import { Frame } from '../../components/staff-shell';

const DEMO_ME = {
  accountId: '00000000-0000-4000-8000-000000000000',
  refNo: 'DEMO-ACC-2026-000001',
  kind: 'staff' as const,
  name: 'موظف تجريبي',
  phone: '+201000000000',
  secondFactor: true,
  roles: ['sales_manager'],
  areas: [],
  permissions: Object.fromEntries(
    NAV.flatMap((g) => g.items.flatMap((i) => i.needs)).map((p) => [p, 'all' as const]),
  ),
};

const COLOURS: [string, string, string][] = [
  ['bg-action', 'الهيكل والفعل الأساسي', '#0B2343'],
  ['bg-next', 'الخطوة الجاية', '#C9A227'],
  ['bg-seal', 'ختم الإثبات', '#B8891A'],
  ['bg-ink', 'النص', '#0E1A2B'],
  ['bg-muted', 'النص الثانوي', '#566173'],
  ['bg-control', 'حدود الخانات', '#7C8798'],
  ['bg-line', 'الفواصل', '#DFE4EB'],
  ['bg-canvas', 'الخلفية', '#F6F7F9'],
  ['bg-success', 'موثق', '#0B6B49'],
  ['bg-warning', 'محتاج فعل', '#7A5A0B'],
  ['bg-danger', 'ممنوع أو متأخر', '#A83220'],
  ['bg-info', 'شغال', '#1F4E8C'],
];

const TYPE: [string, string, string][] = [
  ['text-display font-bold', 'عنوان الموقع العام', '32 / 44'],
  ['text-h1 font-bold', 'عنوان الصفحة', '24 / 36'],
  ['text-h2 font-bold', 'عنوان القسم', '18 / 28'],
  ['text-h3 font-semibold', 'عنوان المجموعة', '16 / 26'],
  ['text-body', 'النص الأساسي بيتقري براحة في الفقرات الطويلة', '15 / 26'],
  ['text-table', 'نص الجداول والبيانات الكتيرة', '14 / 22'],
  ['text-caption text-muted', 'أصغر مقاس مسموح: تواريخ ومصادر', '13 / 20'],
];

function Specimen({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-caption text-muted">{label}</h3>
      {children}
    </div>
  );
}

export function DesignShowcase() {
  return (
    <Frame me={DEMO_ME}>
      <PageHeader
        crumbs={[{ label: 'الرئيسية', href: '/' }]}
        title="نظام التصميم"
        description="كل المكونات اللي هتتبني منها الشاشات، بكل حالاتها. البيانات هنا تجريبية ومش حقيقية."
        actions={
          <Button asChild variant="primary">
            <a href="/design/home">شوف تصميم الصفحة الرئيسية</a>
          </Button>
        }
      />
      <DealRecord />
      <Foundations />
      <Actions />
      <Inputs />
      <DataAndStates />
      <Domain />
    </Frame>
  );
}

function DealRecord() {
  return (
    <Section title="سلسلة الإثبات" aside="المكوّن المميز لمدار، بيظهر في الطلب والصفقة والعمولة">
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3 pb-5">
          <div>
            <p className="font-bold">مصنع 2,000 م² في العاشر من رمضان</p>
            <Ltr className="text-caption text-muted">DEMO-DEAL-2026-000014</Ltr>
          </div>
          <StatusTag tone="info">قيد التوثيق</StatusTag>
        </div>
        <EvidenceStrip
          links={[
            {
              id: 'ack',
              label: 'الإقرار',
              state: 'proven',
              detail: '3 نوفمبر 2026، بكود الموبايل',
            },
            {
              id: 'protection',
              label: 'الحماية',
              state: 'proven',
              detail: 'سارية لحد 3 نوفمبر 2027',
            },
            { id: 'viewing', label: 'المعاينة', state: 'proven', detail: '9 نوفمبر 2026، منى س.' },
            { id: 'contract', label: 'العقد', state: 'proven', detail: 'نسخة 2، القيمة متراجعة' },
            { id: 'payment', label: 'أول دفعة', state: 'next', detail: 'ارفع إثبات الدفع' },
            {
              id: 'approval',
              label: 'الاعتماد',
              state: 'missing',
              detail: 'من المالية، بعد إثبات الدفع',
            },
          ]}
        />
      </Panel>
    </Section>
  );
}

function Foundations() {
  return (
    <>
      <Section title="الألوان" aside="الدهبي معناه الخطوة الجاية بس">
        <ul className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-4">
          {COLOURS.map(([swatch, use, value]) => (
            <li key={swatch} className="flex items-center gap-3">
              <span
                className={`size-11 shrink-0 rounded-control ring-1 ring-line ring-inset ${swatch}`}
              />
              <span>
                <span className="block font-semibold">{use}</span>
                <Ltr className="text-caption text-muted">{value}</Ltr>
              </span>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="الخط" aside="Cairo، من سيرفرنا مش من طرف تالت">
        <ul className="divide-y divide-line">
          {TYPE.map(([classes, sample, size]) => (
            <li key={classes} className="flex items-baseline justify-between gap-6 py-3">
              <span className={classes}>{sample}</span>
              <Ltr className="shrink-0 text-caption text-muted">{size}</Ltr>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="العربي مع الأرقام واللاتيني">
        <KeyValues
          items={[
            { label: 'رقم مرجعي', value: <Ltr>LD-2026-000101</Ltr> },
            { label: 'موبايل', value: <Ltr>+20 101 234 5678</Ltr> },
            { label: 'مبلغ', value: <Money piastres="62500000" /> },
            { label: 'مبلغ بقروش', value: <Money piastres="1041675" /> },
            { label: 'تاريخ', value: <DateText value="2026-12-28T09:30:00Z" /> },
            { label: 'تاريخ ووقت', value: <DateText value="2026-12-28T09:30:00Z" time /> },
          ]}
        />
      </Section>
    </>
  );
}

function Actions() {
  const [busy, setBusy] = useState(false);
  return (
    <Section title="الأزرار والنوافذ">
      <div className="flex flex-col gap-6">
        <Specimen label="الأنواع">
          <div className="flex flex-wrap gap-2">
            <Button variant="next">ابعت الكود</Button>
            <Button variant="primary">
              <Plus aria-hidden />
              ضيف عقار
            </Button>
            <Button>رجوع</Button>
            <Button variant="quiet">غيّر الرقم</Button>
            <Button variant="danger">ألغي الصفقة</Button>
          </div>
        </Specimen>
        <Specimen label="مشغول ومقفول">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              loading={busy}
              onClick={() => {
                setBusy(true);
                setTimeout(() => setBusy(false), 1500);
              }}
            >
              احفظ (اضغط للتجربة)
            </Button>
            <Button variant="primary" loading>
              احفظ
            </Button>
            <Button disabled>مقفول</Button>
          </div>
        </Specimen>
        <Specimen label="تأكيد مالي: بيكرر الطرف والمبلغ والنسخة، والزرار بيقول الفعل نفسه">
          <div className="flex flex-wrap gap-2">
            <Dialog
              title="اعتماد عمولة المشتري"
              description="الاعتماد بيتسجل باسمك وعلى نسخة العقد دي بس."
              trigger={<Button>افتح التأكيد</Button>}
              footer={
                <>
                  <Button variant="primary">
                    اعتماد <Money piastres="62500000" />
                  </Button>
                  <Button>رجوع</Button>
                </>
              }
            >
              <KeyValues
                items={[
                  { label: 'الطرف', value: 'المشتري' },
                  { label: 'العمولة', value: <Money piastres="62500000" /> },
                  { label: 'نسخة العقد', value: '2' },
                  { label: 'قيمة العقد', value: <Money piastres="5000000000" /> },
                ]}
              />
              <div className="pt-4">
                <Checkbox label="اتأكدت إن العقد اتوقّع في جلسة بإدارة مدار" />
                <Checkbox label="اتأكدت إن بند العمولة موجود في العقد" />
              </div>
            </Dialog>
            <Drawer title="تفاصيل الطلب" trigger={<Button>افتح الدرج الجانبي</Button>}>
              <KeyValues
                items={[
                  { label: 'النشاط', value: 'تعبئة وتغليف' },
                  { label: 'المساحة', value: '1,500 م²' },
                ]}
              />
            </Drawer>
          </div>
        </Specimen>
      </div>
    </Section>
  );
}

function Inputs() {
  return (
    <Section title="الخانات">
      <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
        <TextField
          label="اسم العقار"
          hint="اسم داخلي، مش بيظهر للعميل"
          defaultValue="مصنع المنطقة الصناعية الثالثة"
        />
        <TextField label="المساحة" error="اكتب المساحة بالمتر المربع" />
        <PhoneField label="رقم الموبايل" hint="بينفع بأرقام عربي أو إنجليزي" />
        <PhoneField
          label="رقم فيه خطأ"
          defaultValue="0101234"
          error="اكتب رقم موبايل مصري صحيح، زي 01012345678"
        />
        <CodeField label="الكود" />
        <CodeField label="كود غلط" defaultValue="482913" error="الكود مش صحيح" />
        <TextField label="خانة مقفولة" defaultValue="القيمة ثابتة من وقت الصفقة" disabled />
        <div>
          <Checkbox label="موافق على سياسة الخصوصية" defaultChecked />
          <Checkbox label="موافق على سياسة الخصوصية" error="لازم توافق عشان نقدر نحفظ رقمك" />
        </div>
      </div>
    </Section>
  );
}

const LEADS = [
  {
    id: 'DEMO-LD-2026-000101',
    activity: 'تعبئة وتغليف',
    area: 'العاشر من رمضان',
    tone: 'danger',
    state: 'متأخرة',
    budget: '4500000',
  },
  {
    id: 'DEMO-LD-2026-000102',
    activity: 'صيدلية',
    area: 'مدينة نصر',
    tone: 'warning',
    state: 'إقرار معلّق',
    budget: '6000000',
  },
  {
    id: 'DEMO-LD-2026-000103',
    activity: 'مخزن أدوات كهربائية',
    area: 'التجمع الخامس',
    tone: 'info',
    state: 'معاينة متحددة',
    budget: '9000000',
  },
] as const;

function DataAndStates() {
  return (
    <>
      <Section title="الحالات" aside="أيقونة وكلمة ولون، عمرها ما تبقى لون بس">
        <div className="flex flex-wrap gap-2">
          <StatusTag tone="neutral">مسودة</StatusTag>
          <StatusTag tone="info">قيد التوثيق</StatusTag>
          <StatusTag tone="warning">بانتظار الاعتماد</StatusTag>
          <StatusTag tone="success">موثق</StatusTag>
          <StatusTag tone="danger">محتاج قرار تسوية</StatusTag>
        </div>
      </Section>
      <Section title="الجداول" aside="على الموبايل كل صف بيبقى بلوك بعناوينه">
        <DataTable
          caption="طلبات تجريبية"
          rows={[...LEADS]}
          rowKey={(r) => r.id}
          columns={[
            {
              key: 'id',
              header: 'الطلب',
              cell: (r) => <Ltr className="font-semibold">{r.id}</Ltr>,
            },
            { key: 'activity', header: 'النشاط', cell: (r) => r.activity },
            { key: 'area', header: 'المنطقة', cell: (r) => r.area },
            {
              key: 'state',
              header: 'الحالة',
              cell: (r) => <StatusTag tone={r.tone}>{r.state}</StatusTag>,
            },
            {
              key: 'budget',
              header: 'الميزانية الشهرية',
              numeric: true,
              cell: (r) => <Money piastres={r.budget} />,
            },
          ]}
        />
      </Section>
      <Section title="لما مفيش حاجة تتعرض">
        <div className="grid gap-6 md:grid-cols-2">
          <EmptyState title="مفيش طلبات متأخرة" action={<Button>شوف كل الطلبات</Button>}>
            كل المتابعات في ميعادها.
          </EmptyState>
          <ErrorState
            message="حصلت مشكلة عندنا، جرّب تاني"
            requestId="6dc168d5-558c"
            onRetry={() => {}}
          />
          <PermissionState who="الإدارة العليا" />
          <Specimen label="تحميل، بنفس شكل المحتوى">
            <Skeleton className="h-6 w-1/2" />
            <Skeleton className="h-4" />
            <Skeleton className="h-4 w-3/4" />
          </Specimen>
        </div>
        <div className="flex flex-col gap-3 pt-6">
          <OfflineBanner />
          <Notice tone="warning" title="العقد اتغيّر وانت فاتح الصفحة">
            اترفعت نسخة 3. راجعها قبل ما تسجّل التحصيل. اللي كتبته لسه موجود.
          </Notice>
          <Notice tone="danger" title="المبلغ أكبر من المتبقي" />
        </div>
      </Section>
    </>
  );
}

function Domain() {
  return (
    <>
      <Section title="سطور العمولة" aside="الطرف اللي مالوش إثبات بيظهر، ومعاه السبب">
        <CommissionLines
          rows={[
            {
              party: 'المشتري',
              evidence: 'إقرار مكتمل',
              status: { tone: 'warning', label: 'بانتظار الاعتماد' },
              net: '62500000',
              vat: '0',
              gross: '62500000',
              collected: '0',
              remaining: '62500000',
            },
            { party: 'البائع', noLineBecause: 'موافقته كانت شفهية، ومفيش اتفاق ساري' },
          ]}
        />
        <p className="pt-3 text-caption text-muted">
          الضريبة صفر هنا لأن نسبتها لسه مستنية قرار المحاسب.
        </p>
      </Section>
      <Section title="قاعدة الشخصين">
        <div className="grid gap-6 md:grid-cols-2">
          <Specimen label="اللي مايقدرش ياخد الخطوة">
            <TwoPersonGate
              blockedBecause="أنت مسؤول الصفقة."
              whoCan="تأكيد الإتمام لازم من شخص تاني."
            >
              <Button variant="next">أكّد الإتمام</Button>
            </TwoPersonGate>
          </Specimen>
          <Specimen label="اللي يقدر">
            <div>
              <TwoPersonGate blockedBecause={null} whoCan="">
                <Button variant="next">أكّد الإتمام</Button>
              </TwoPersonGate>
            </div>
          </Specimen>
        </div>
      </Section>
      <Section title="الإفصاح قبل الكود" aside="مالوش زرار إخفاء، ده شرط قانوني">
        <div className="max-w-lg">
          <DisclosurePanel
            rate="1.25%"
            payer="أنت كمشتري"
            base="قيمة العقد النهائية"
            dueWhen="بعد توقيع العقد وأول دفعة"
            vat="تتحدد بقرار المحاسب"
            example={{ pricePiastres: '5000000000', commissionPiastres: '62500000' }}
          />
        </div>
      </Section>
      <Section title="كارت العقار العام" aside="مفيهوش مكان لعنوان أو مالك">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <PropertyCard
            href="#factory"
            title="مصنع بارتفاع 9 متر وكهرباء 500 ك.ف.أ"
            area="العاشر من رمضان"
            operation="sale"
            pricePiastres="5000000000"
            refNo="DEMO-L-2026-000021"
            specs={[
              { label: 'المساحة', value: '2,000 م²' },
              { label: 'البوابات', value: '2' },
            ]}
            image={<PropertyDrawing property={{ kind: 'factory', heightM: 9, gates: 2 }} />}
          />
          <PropertyCard
            href="#shop"
            title="محل بواجهة 6 متر"
            area="مدينة نصر"
            operation="rent"
            pricePiastres="4000000"
            refNo="DEMO-L-2026-000022"
            specs={[
              { label: 'المساحة', value: '85 م²' },
              { label: 'الدور', value: 'أرضي' },
            ]}
            image={<PropertyDrawing property={{ kind: 'shop', frontageM: 6 }} />}
          />
        </div>
      </Section>
    </>
  );
}
