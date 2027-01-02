'use client';
import {
  brokerAddPropertyRequest,
  brokerPropertyAdded,
  ERRORS,
  type Measure,
  ownerAddPropertyRequest,
  ownerSplitRequest,
  ownerSubmissions,
  type OwnerSubmissions,
  propertyChanged,
  type PropertyType,
  readNumber,
  readPounds,
  referenceResponse,
  type Spec,
  SPECS,
} from '@madar/contracts';
import {
  Button,
  Checkbox,
  FilePicker,
  Loading,
  Notice,
  Panel,
  SelectField,
  Skeleton,
  StatusTag,
  TextField,
  type Tone,
} from '@madar/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useRef, useState } from 'react';
import { api, ApiFailure } from '../lib/api';
import { uploadOwnerFile } from '../lib/upload';
import { LoginFlow } from './login-flow';
import { showNumber } from './public-listing-text';

/** The public site is in Arabic only (D-31). */
const SPEC_LABELS: Record<Spec, string> = {
  activity: 'النشاط',
  utilities: 'المرافق',
  floor: 'الدور',
  fire_system: 'منظومة حريق',
  crane: 'ونش',
  building_licence: 'رخصة بناء',
  corner: 'ناصية',
  parking: 'جراج',
};
const MEASURE_LABELS: Record<Measure, string> = {
  height: 'الارتفاع (م)',
  power: 'قدرة الكهرباء (ك.ف.أ)',
  doors: 'أبواب التحميل',
  frontage: 'الواجهة (م)',
};
const KINDS = [
  { value: 'building', label: 'مبنى' },
  { value: 'floor', label: 'دور' },
  { value: 'unit', label: 'وحدة' },
];
const STATES: Record<
  OwnerSubmissions['submissions'][number]['state'],
  { tone: Tone; label: string }
> = {
  received: { tone: 'info', label: 'وصلنا، وفريق مدار بيكمّله' },
  checking: { tone: 'warning', label: 'بانتظار التحقق' },
  needs_more: { tone: 'warning', label: 'محتاج استكمال' },
};

export const message = (error: Error) => {
  if (!(error instanceof ApiFailure) || error.code === 'OFFLINE') {
    return 'مفيش اتصال بالإنترنت. راجع الشبكة وجرّب تاني';
  }
  // The team's words for these speak to staff. An owner is told what happens next.
  if (error.code === 'OWNER_NUMBER_KNOWN') return 'رقمك متسجل عندنا من قبل. فريق مدار هيكلمك.';
  if (error.code === 'RATE_LIMITED') return 'وصلت للحد المسموح دلوقتي. كلّم فريق مدار.';
  return ERRORS[error.code].message;
};

type Errors = Record<string, string>;
const errorsOf = (issues: { path: PropertyKey[]; message: string }[]): Errors =>
  Object.fromEntries(issues.map((i) => [i.path.join('.'), i.message]));

// What the person typed. The contract sees numbers, nulls and piastres.
const number = (text: string) => (text.trim() ? readNumber(text) : null);
const pounds = (text: string) => readPounds(text) ?? '';
const words = (text: string) => text.trim() || null;

interface Row {
  key: number;
  name: string;
  kind: string;
  areaM2: string;
  heightM: string;
  powerKva: string;
}
interface Facility {
  key: number;
  name: string;
  capacity: string;
  usageRight: string;
}
interface Part {
  key: number;
  name: string;
  price: string;
  components: number[];
}
interface Division {
  rows: Row[];
  facilities: Facility[];
  parts: Part[];
}
const row = (key: number): Row => ({
  key,
  name: '',
  kind: 'building',
  areaM2: '',
  heightM: '',
  powerKva: '',
});
const emptyDivision: Division = { rows: [row(1)], facilities: [], parts: [] };

const requestDivision = (d: Division) => ({
  components: d.rows.map((r) => ({
    name: r.name,
    kind: r.kind,
    areaM2: readNumber(r.areaM2),
    heightM: number(r.heightM),
    powerKva: number(r.powerKva),
  })),
  facilities: d.facilities.map((f) => ({
    name: f.name,
    capacity: words(f.capacity),
    usageRight: words(f.usageRight),
  })),
  parts: d.parts.map((p) => ({ name: p.name, price: pounds(p.price), components: p.components })),
});

export function OwnerAddProperty() {
  const mine = useSubmissions();
  const reference = useQuery({
    queryKey: ['reference'],
    queryFn: () => api('GET', '/reference', referenceResponse),
  });
  const [mode, setMode] = useState<'whole' | 'parts' | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const gate = useGate(mine.error, '/owner/add', () => void mine.refetch());
  if (gate) return gate;
  if (!mine.data || !reference.data) {
    return (
      <Loading>
        <Skeleton className="h-40" />
      </Loading>
    );
  }
  const submission = mine.data.submissions.find((s) => s.id === sent);
  if (submission) {
    return (
      <div className="flex flex-col gap-4">
        <Notice tone="success" title={`اتبعت لفريق مدار · ${submission.refNo}`}>
          <p>
            ضيف الصور ومستند الملكية من هنا. الفريق هيتواصل معاك لو فيه حاجة ناقصة، والإعلان
            مابينزلش غير بعد التحقق وموافقتك.
          </p>
        </Notice>
        <Submission submission={submission} />
        <div>
          <Button
            size="sm"
            onClick={() => {
              setSent(null);
              setMode(null);
            }}
          >
            إضافة عقار آخر
          </Button>
        </div>
      </div>
    );
  }
  if (!mode) {
    return (
      <Panel title="هتعرض العقار إزاي؟">
        <div className="flex flex-col gap-3">
          <p className="text-caption text-muted">
            مش متأكد؟ ابدأ بـ«العقار كله»، وتقدر تقسّمه بعدين.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Button onClick={() => setMode('whole')}>العقار كله</Button>
            <Button onClick={() => setMode('parts')}>أجزاء منه</Button>
          </div>
        </div>
      </Panel>
    );
  }
  return (
    <AddForm
      mode={mode}
      reference={reference.data}
      knownName={mine.data.name}
      onBack={() => setMode(null)}
      onSent={setSent}
    />
  );
}

export function useSubmissions() {
  return useQuery({
    queryKey: ['owner-submissions'],
    queryFn: () => api('GET', '/owner/submissions', ownerSubmissions),
  });
}

/** Sign in first, or say what went wrong. */
function useGate(error: Error | null, path: string, retry: () => void) {
  const code = error instanceof ApiFailure ? error.code : null;
  if (code === 'UNAUTHENTICATED' || code === 'SESSION_EXPIRED' || code === 'FORBIDDEN') {
    return <LoginFlow site="public" afterLogin={path} />;
  }
  if (!error) return null;
  return (
    <Notice tone="danger" title={message(error)}>
      <Button size="sm" onClick={retry}>
        جرّب تاني
      </Button>
    </Notice>
  );
}

/** With `broker`, the form also asks for the owner the broker represents (BR-35). */
export function AddForm({
  mode,
  reference,
  knownName,
  onBack,
  onSent,
  broker = false,
}: {
  mode: 'whole' | 'parts';
  reference: ReturnType<typeof referenceResponse.parse>;
  knownName: string | null;
  onBack: () => void;
  /** Null: received, and the team looks at it before anything else. */
  onSent: (id: string | null) => void;
  broker?: boolean;
}) {
  const client = useQueryClient();
  // One key for this form, however often it is sent: a lost answer never adds it twice.
  const key = useRef<string>(undefined);
  const [form, setForm] = useState({
    ownerName: knownName ?? '',
    ownerPhone: '',
    ownerInformed: false,
    name: '',
    type: '',
    areaId: '',
    areaM2: '',
    landM2: '',
    heightM: '',
    powerKva: '',
    loadingDoors: '',
    frontageM: '',
    multi: false,
    buildings: '2',
    rent: false,
    rentPrice: '',
    sale: false,
    salePrice: '',
  });
  const [specs, setSpecs] = useState<Partial<Record<Spec, string>>>({});
  const [division, setDivision] = useState(emptyDivision);
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<Errors>({});
  // A message goes as soon as its field is typed in again. The next send checks everything.
  const forget = (...paths: string[]) =>
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([p]) => !paths.includes(p))));
  const set = (name: keyof typeof form, value: string | boolean) => {
    setForm((f) => ({ ...f, [name]: value }));
    forget(name, `measures.${name}`, ...(name === 'rent' || name === 'sale' ? ['offers'] : []));
  };
  const field = (name: keyof typeof form, path: string = name) => ({
    value: form[name] as string,
    onChange: (e: { target: { value: string } }) => set(name, e.target.value),
    error: errors[path],
  });
  const type: PropertyType | undefined = reference.propertyTypes.find((t) => t.code === form.type);
  const areas = type ? reference.areas.filter((a) => a[type.segment]) : [];
  const manyBuildings = type?.segment === 'industrial' && type.code !== 'industrial-land';
  const asked = (m: Measure) => type?.measures.includes(m) ?? false;

  const send = useMutation({
    mutationFn: (body: unknown): Promise<{ id: string | null }> => {
      const headers = { 'idempotency-key': (key.current ??= crypto.randomUUID()) };
      return broker
        ? api('POST', '/broker/properties', brokerPropertyAdded, body, headers)
        : api('POST', '/owner/properties', propertyChanged, body, headers);
    },
    onSuccess: async ({ id }) => {
      await client.invalidateQueries({
        queryKey: [broker ? 'broker-portal' : 'owner-submissions'],
      });
      onSent(id);
    },
  });

  const body = () => {
    const whole = mode === 'whole';
    const total = division.rows.reduce((sum, r) => sum + (readNumber(r.areaM2) || 0), 0);
    return {
      type: form.type,
      areaId: form.areaId,
      name: form.name,
      ownerName: form.ownerName,
      ...(broker && { ownerPhone: form.ownerPhone, ownerInformed: form.ownerInformed }),
      landM2: number(form.landM2),
      specs: Object.fromEntries(
        (type?.specs ?? []).flatMap((s) => {
          const answer = specs[s]?.trim();
          return answer ? [[s, SPECS[s] ? answer === 'yes' : answer]] : [];
        }),
      ),
      buildings: whole && manyBuildings && form.multi ? readNumber(form.buildings) : null,
      measures: {
        // A divided property is as large as what it is divided into.
        areaM2: whole ? readNumber(form.areaM2) : total,
        heightM: whole && asked('height') ? number(form.heightM) : null,
        powerKva: asked('power') ? number(form.powerKva) : null,
        loadingDoors: whole && asked('doors') ? number(form.loadingDoors) : null,
        frontageM: whole && asked('frontage') ? number(form.frontageM) : null,
      },
      offers: (['rent', 'sale'] as const)
        .filter((o) => form[o])
        .map((operation) => ({ operation, price: pounds(form[`${operation}Price`]) })),
      division: whole ? null : requestDivision(division),
    };
  };
  const submit = () => {
    const request = body();
    const checked = (broker ? brokerAddPropertyRequest : ownerAddPropertyRequest).safeParse(
      request,
    );
    if (checked.success) {
      setErrors({});
      send.mutate(request);
      return;
    }
    const found = errorsOf(checked.error.issues);
    // The price is named by what was typed, and not by its place in the list.
    request.offers.forEach((o, i) => {
      if (found[`offers.${i}.price`]) found[`${o.operation}Price`] = found[`offers.${i}.price`]!;
    });
    setErrors(found);
  };

  const basics = (
    <Panel title="البيانات">
      <div className="flex flex-col gap-4">
        {broker ? (
          <>
            <TextField label="اسم المالك اللي بتمثّله" autoComplete="off" {...field('ownerName')} />
            <TextField
              label="موبايل المالك"
              hint="هيوصله طلب موافقة على واتساب. العقار مابينزلش من غير موافقته."
              inputMode="tel"
              dir="ltr"
              autoComplete="off"
              {...field('ownerPhone')}
            />
            <Checkbox
              label="المالك عارف إن مدار هتبعتله رسالة"
              checked={form.ownerInformed}
              onChange={(e) => set('ownerInformed', e.target.checked)}
            />
            {errors.ownerInformed && (
              <Notice tone="danger" title="لازم المالك يبقى عارف قبل ما نبعتله" />
            )}
          </>
        ) : (
          <TextField label="اسمك" autoComplete="name" {...field('ownerName')} />
        )}
        <TextField label="اسم العقار" autoComplete="off" {...field('name')} />
        <SelectField
          label="النوع"
          options={[
            { value: '', label: 'اختار' },
            ...reference.propertyTypes.map((t) => ({ value: t.code, label: t.nameAr })),
          ]}
          value={form.type}
          onChange={(e) => {
            setForm((f) => ({ ...f, type: e.target.value, areaId: '' }));
            forget('type');
          }}
          error={errors.type}
        />
        <SelectField
          label="المنطقة"
          hint="المناطق المتاحة حسب النوع: صناعي أو تجاري."
          options={[
            { value: '', label: type ? 'اختار' : 'اختار النوع الأول' },
            ...areas.map((a) => ({ value: a.id, label: a.nameAr })),
          ]}
          {...field('areaId')}
        />
        <TextField label="مساحة الأرض (م²) — اختياري" inputMode="decimal" {...field('landM2')} />
        {type?.specs.map((s) =>
          SPECS[s] ? (
            <SelectField
              key={s}
              label={SPEC_LABELS[s]}
              options={[
                { value: '', label: 'مش عارف' },
                { value: 'yes', label: 'آه' },
                { value: 'no', label: 'لأ' },
              ]}
              value={specs[s] ?? ''}
              onChange={(e) => setSpecs({ ...specs, [s]: e.target.value })}
            />
          ) : (
            <TextField
              key={s}
              label={SPEC_LABELS[s]}
              value={specs[s] ?? ''}
              onChange={(e) => setSpecs({ ...specs, [s]: e.target.value })}
            />
          ),
        )}
      </div>
    </Panel>
  );
  const size = (
    <Panel title="المساحة">
      <div className="flex flex-col gap-4">
        <TextField
          label="المساحة (م²)"
          inputMode="decimal"
          {...field('areaM2', 'measures.areaM2')}
        />
        {asked('height') && (
          <TextField label={MEASURE_LABELS.height} inputMode="decimal" {...field('heightM')} />
        )}
        {asked('power') && (
          <TextField label={MEASURE_LABELS.power} inputMode="numeric" {...field('powerKva')} />
        )}
        {asked('doors') && (
          <TextField label={MEASURE_LABELS.doors} inputMode="numeric" {...field('loadingDoors')} />
        )}
        {asked('frontage') && (
          <TextField label={MEASURE_LABELS.frontage} inputMode="decimal" {...field('frontageM')} />
        )}
        {manyBuildings && (
          <>
            <Checkbox
              label="العقار فيه أكتر من مبنى"
              checked={form.multi}
              onChange={(e) => set('multi', e.target.checked)}
            />
            {form.multi && (
              <TextField
                label="عدد المباني"
                hint="بنسجل العدد بس. فريق مدار بيكمل تفاصيل المباني مع التحقق."
                inputMode="numeric"
                {...field('buildings')}
              />
            )}
          </>
        )}
      </div>
    </Panel>
  );
  const offers = (
    <Panel title={mode === 'whole' ? 'العملية والسعر' : 'العقار كله، لو معروض'}>
      <div className="flex flex-col gap-3">
        {(
          [
            ['rent', 'للإيجار', 'الإيجار في الشهر (جنيه)'],
            ['sale', 'للبيع', 'سعر البيع (جنيه)'],
          ] as const
        ).map(([operation, label, priceLabel]) => (
          <div key={operation} className="flex flex-col gap-2">
            <Checkbox
              label={label}
              checked={form[operation]}
              onChange={(e) => set(operation, e.target.checked)}
            />
            {form[operation] && (
              <TextField label={priceLabel} inputMode="decimal" {...field(`${operation}Price`)} />
            )}
          </div>
        ))}
        {errors.offers && <Notice tone="danger" title="اختار إيجار أو بيع، واكتب السعر" />}
      </div>
    </Panel>
  );
  const STEPS = ['البيانات', 'المباني والأدوار', 'المرافق المشتركة', 'الأجزاء المعروضة', 'الإرسال'];
  const last = mode === 'whole' || step === STEPS.length - 1;
  const problems = Object.entries(errors);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">
          {mode === 'whole' ? 'العقار كله' : `${step + 1} من 5 · ${STEPS[step]}`}
        </p>
        <Button size="sm" onClick={onBack}>
          غيّر الاختيار
        </Button>
      </div>
      {mode === 'whole' && (
        <>
          {basics}
          {size}
          {offers}
        </>
      )}
      {mode === 'parts' && step === 0 && basics}
      {mode === 'parts' && step === 1 && (
        <>
          {asked('power') && (
            <TextField
              label="إجمالي قدرة كهرباء الموقع (ك.ف.أ) — اختياري"
              inputMode="numeric"
              {...field('powerKva')}
            />
          )}
          <Buildings division={division} onChange={setDivision} errors={errors} />
        </>
      )}
      {mode === 'parts' && step === 2 && (
        <Facilities division={division} onChange={setDivision} errors={errors} />
      )}
      {mode === 'parts' && step === 3 && (
        <>
          {offers}
          <Parts division={division} onChange={setDivision} errors={errors} />
        </>
      )}
      {mode === 'parts' && step === 4 && (
        <Panel title="راجع وابعت">
          <p>
            {form.name || 'العقار'}: {showNumber(division.rows.length)} مبنى أو دور،{' '}
            {showNumber(division.parts.length)} جزء معروض للإيجار. الصور ومستند الملكية بتضيفهم بعد
            الإرسال.
          </p>
        </Panel>
      )}
      {problems.length > 0 && (
        <Notice tone="danger" title="فيه خانات محتاجة تتراجع">
          <p>{[...new Set(problems.map(([, m]) => m))].join('، ')}</p>
        </Notice>
      )}
      {send.error && <Notice tone="danger" title={message(send.error)} />}
      <div className="flex flex-wrap gap-2">
        {mode === 'parts' && step > 0 && <Button onClick={() => setStep(step - 1)}>السابق</Button>}
        {last ? (
          <Button variant="primary" loading={send.isPending} onClick={submit}>
            ابعت لفريق مدار
          </Button>
        ) : (
          <Button variant="primary" onClick={() => setStep(step + 1)}>
            التالي
          </Button>
        )}
      </div>
    </div>
  );
}

interface Editor {
  division: Division;
  onChange: (d: Division) => void;
  errors: Errors;
}
const nextKey = (list: { key: number }[]) => Math.max(0, ...list.map((x) => x.key)) + 1;

function Buildings({ division: d, onChange, errors }: Editor) {
  const edit = (key: number, change: Partial<Row>) =>
    onChange({ ...d, rows: d.rows.map((r) => (r.key === key ? { ...r, ...change } : r)) });
  const total = d.rows.reduce((sum, r) => sum + (readNumber(r.areaM2) || 0), 0);
  const power = d.rows.reduce((sum, r) => sum + (number(r.powerKva) || 0), 0);
  return (
    <Panel title="المباني والأدوار">
      <div className="flex flex-col gap-4">
        {d.rows.map((r, i) => (
          <div
            key={r.key}
            role="group"
            aria-label={`المبنى أو الدور ${i + 1}`}
            className="grid gap-3 border-b border-line pb-4 sm:grid-cols-2"
          >
            <TextField
              label="الاسم"
              value={r.name}
              onChange={(e) => edit(r.key, { name: e.target.value })}
              error={errors[`division.components.${i}.name`] ?? errors[`components.${i}.name`]}
            />
            <SelectField
              label="نوعه"
              options={KINDS}
              value={r.kind}
              onChange={(e) => edit(r.key, { kind: e.target.value })}
            />
            <TextField
              label="المساحة (م²)"
              inputMode="decimal"
              value={r.areaM2}
              onChange={(e) => edit(r.key, { areaM2: e.target.value })}
              error={errors[`division.components.${i}.areaM2`] ?? errors[`components.${i}.areaM2`]}
            />
            <TextField
              label="الارتفاع (م) — اختياري"
              inputMode="decimal"
              value={r.heightM}
              onChange={(e) => edit(r.key, { heightM: e.target.value })}
            />
            <TextField
              label="الكهرباء (ك.ف.أ) — اختياري"
              inputMode="numeric"
              value={r.powerKva}
              onChange={(e) => edit(r.key, { powerKva: e.target.value })}
            />
            {d.rows.length > 1 && (
              <div className="self-end">
                <Button
                  size="sm"
                  onClick={() =>
                    // The parts point at places in the list, so they are chosen again.
                    onChange({
                      ...d,
                      rows: d.rows.filter((x) => x.key !== r.key),
                      parts: d.parts.map((p) => ({ ...p, components: [] })),
                    })
                  }
                >
                  شيله
                </Button>
              </div>
            )}
          </div>
        ))}
        <p className="text-caption text-muted">
          الإجمالي: {showNumber(total)} م²{power ? ` · ${showNumber(power)} ك.ف.أ` : ''}
        </p>
        <div>
          <Button
            size="sm"
            onClick={() => onChange({ ...d, rows: [...d.rows, row(nextKey(d.rows))] })}
          >
            إضافة مبنى أو دور
          </Button>
        </div>
      </div>
    </Panel>
  );
}

function Facilities({ division: d, onChange }: Editor) {
  const edit = (key: number, change: Partial<Facility>) =>
    onChange({
      ...d,
      facilities: d.facilities.map((f) => (f.key === key ? { ...f, ...change } : f)),
    });
  return (
    <Panel title="المرافق المشتركة">
      <div className="flex flex-col gap-4">
        <p className="text-caption text-muted">
          مش عارف توزيع الكهرباء بالظبط؟ سيبه، وفريق مدار يكمله معاك في زيارة التحقق.
        </p>
        {d.facilities.map((f) => (
          <div key={f.key} className="grid gap-3 border-b border-line pb-4 sm:grid-cols-3">
            <TextField
              label="المرفق"
              value={f.name}
              onChange={(e) => edit(f.key, { name: e.target.value })}
            />
            <TextField
              label="السعة"
              value={f.capacity}
              onChange={(e) => edit(f.key, { capacity: e.target.value })}
            />
            <TextField
              label="حق الاستخدام"
              value={f.usageRight}
              onChange={(e) => edit(f.key, { usageRight: e.target.value })}
            />
          </div>
        ))}
        <div>
          <Button
            size="sm"
            onClick={() =>
              onChange({
                ...d,
                facilities: [
                  ...d.facilities,
                  { key: nextKey(d.facilities), name: '', capacity: '', usageRight: '' },
                ],
              })
            }
          >
            إضافة مرفق
          </Button>
        </div>
      </div>
    </Panel>
  );
}

function Parts({ division: d, onChange, errors }: Editor) {
  const edit = (key: number, change: Partial<Part>) =>
    onChange({ ...d, parts: d.parts.map((p) => (p.key === key ? { ...p, ...change } : p)) });
  return (
    <Panel title="الأجزاء المعروضة للإيجار">
      <div className="flex flex-col gap-4">
        <p className="text-caption text-muted">
          بيع جزء من العقار مش متاح دلوقتي. الأجزاء اللي بتتشارك في مبنى بدايل لبعض.
        </p>
        {d.parts.map((p, i) => (
          <div
            key={p.key}
            role="group"
            aria-label={`الجزء ${i + 1}`}
            className="flex flex-col gap-3 border-b border-line pb-4"
          >
            <TextField
              label="اسم الجزء"
              value={p.name}
              onChange={(e) => edit(p.key, { name: e.target.value })}
            />
            <TextField
              label="إيجاره في الشهر (جنيه)"
              inputMode="decimal"
              value={p.price}
              onChange={(e) => edit(p.key, { price: e.target.value })}
              error={errors[`division.parts.${i}.price`] ?? errors[`parts.${i}.price`]}
            />
            <div role="group" aria-label="بيتكوّن من إيه" className="flex flex-wrap gap-x-5 gap-y-2">
              {d.rows.map((r, at) => (
                <Checkbox
                  key={r.key}
                  label={r.name || `المبنى أو الدور ${at + 1}`}
                  checked={p.components.includes(at)}
                  onChange={(e) =>
                    edit(p.key, {
                      components: e.target.checked
                        ? [...p.components, at]
                        : p.components.filter((c) => c !== at),
                    })
                  }
                />
              ))}
            </div>
            <div>
              <Button
                size="sm"
                onClick={() => onChange({ ...d, parts: d.parts.filter((x) => x.key !== p.key) })}
              >
                شيل الجزء
              </Button>
            </div>
          </div>
        ))}
        <div>
          <Button
            size="sm"
            onClick={() =>
              onChange({
                ...d,
                parts: [...d.parts, { key: nextKey(d.parts), name: '', price: '', components: [] }],
              })
            }
          >
            إضافة جزء
          </Button>
        </div>
      </div>
    </Panel>
  );
}

type Card = Omit<
  OwnerSubmissions['submissions'][number],
  'state' | 'createdAt' | 'photos' | 'papers'
> & {
  state: OwnerSubmissions['submissions'][number]['state'] | 'verified';
  /** Null where the person is no longer told. */
  photos: number | null;
  papers: number | null;
};

const PAPERS = ['application/pdf', 'image/jpeg', 'image/png'];
const UPLOADS = [
  { kind: 'photo', label: 'ارفع صورة للعقار', accept: ['image/jpeg', 'image/png'] },
  { kind: 'ownership', label: 'ارفع عقد الملكية أو السجل', accept: PAPERS },
  { kind: 'licence', label: 'ارفع رخصة التشغيل — لو موجودة', accept: PAPERS },
] as const;

/** One property that was sent and is not yet verified: where it stands, and what can be added. */
export function Submission({
  submission: s,
  title = s.name,
  tags,
  list = 'owner-submissions',
}: {
  submission: Card;
  title?: string;
  /** Where it stands, when that is more than the owner's four words. */
  tags?: ReactNode;
  list?: 'owner-submissions' | 'broker-portal';
}) {
  const client = useQueryClient();
  const [dividing, setDividing] = useState(false);
  const upload = useMutation({
    mutationFn: async ({ kind, file }: { kind: (typeof UPLOADS)[number]['kind']; file: File }) => {
      const { state } = await uploadOwnerFile(s.id, kind, file);
      if (state === 'infected' || state === 'locked') throw new ApiFailure('DOCUMENT_BLOCKED');
      return state;
    },
    onSettled: () => client.invalidateQueries({ queryKey: [list] }),
  });
  return (
    <Panel title={title}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {tags ??
            (s.state !== 'verified' && (
              <StatusTag tone={STATES[s.state].tone}>{STATES[s.state].label}</StatusTag>
            ))}
          <span className="text-caption text-muted">
            <bdi dir="ltr">{s.refNo}</bdi> · {s.title}
          </span>
        </div>
        {s.photos !== null && s.papers !== null && (
          <p className="text-caption text-muted">
            الصور: {showNumber(s.photos)} · المستندات: {showNumber(s.papers)}
          </p>
        )}
        {s.canUpload && (
          <div className="flex flex-col items-start gap-3">
            {!upload.isPending &&
              UPLOADS.map((u) => (
                <FilePicker
                  key={u.kind}
                  look="button"
                  label={u.label}
                  accept={[...u.accept]}
                  onFile={(file) => upload.mutate({ kind: u.kind, file })}
                />
              ))}
            {upload.isPending && <p role="status">بنرفع الملف…</p>}
            {upload.data === 'scanning' && <p role="status">الملف وصل، وبيتفحص.</p>}
            {upload.error && <Notice tone="danger" title={message(upload.error)} />}
          </div>
        )}
        {s.canSplit && !dividing && (
          <div>
            <Button size="sm" onClick={() => setDividing(true)}>
              إضافة تفاصيل أو تقسيم العقار
            </Button>
          </div>
        )}
        {s.canSplit && dividing && (
          <Split id={s.id} version={s.version} list={list} onDone={() => setDividing(false)} />
        )}
      </div>
    </Panel>
  );
}

function Split({
  id,
  version,
  list,
  onDone,
}: {
  id: string;
  version: number;
  list: string;
  onDone: () => void;
}) {
  const client = useQueryClient();
  const [division, setDivision] = useState(emptyDivision);
  const [errors, setErrors] = useState<Errors>({});
  const send = useMutation({
    mutationFn: (body: unknown) =>
      api('POST', `/owner/properties/${id}/parts`, propertyChanged, body),
    onSuccess: onDone,
    onSettled: () => client.invalidateQueries({ queryKey: [list] }),
  });
  const submit = () => {
    const request = { version, ...requestDivision(division) };
    const checked = ownerSplitRequest.safeParse(request);
    setErrors(checked.success ? {} : errorsOf(checked.error.issues));
    if (checked.success) send.mutate(request);
  };
  const editor = { division, onChange: setDivision, errors };
  return (
    <div className="flex flex-col gap-4">
      <Buildings {...editor} />
      <Facilities {...editor} />
      <Parts {...editor} />
      {Object.keys(errors).length > 0 && (
        <Notice tone="danger" title="فيه خانات محتاجة تتراجع">
          <p>{[...new Set(Object.values(errors))].join('، ')}</p>
        </Notice>
      )}
      {send.error && <Notice tone="danger" title={message(send.error)} />}
      <div className="flex gap-2">
        <Button variant="primary" loading={send.isPending} onClick={submit}>
          ابعت التقسيم
        </Button>
        <Button onClick={onDone}>إلغاء</Button>
      </div>
    </div>
  );
}
