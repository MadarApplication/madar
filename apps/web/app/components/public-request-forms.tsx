'use client';
import {
  type Disclosure,
  ERRORS,
  generalRequest,
  referralRequest,
  submitted,
  toLatinDigits,
  viewingRequest,
} from '@madar/contracts';
import {
  Button,
  Checkbox,
  DisclosurePanel,
  Notice,
  PhoneField,
  SelectField,
  TextAreaField,
  TextField,
} from '@madar/ui';
import { useMutation } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { type FieldValues, useForm, useWatch } from 'react-hook-form';
import { useHumanCheck } from './human-check';
import { api, ApiFailure } from '../lib/api';
import { requestResolver } from './form-parts';
import type { Door, Sector } from './public-finder';

const message = (error: Error) =>
  error instanceof ApiFailure && error.code !== 'OFFLINE'
    ? ERRORS[error.code].message
    : 'مفيش اتصال بالإنترنت. راجع الشبكة وجرّب تاني';

/** One key per filled form, so that pressing twice, or retrying, sends once. */
function useSend(path: string) {
  const [key] = useState(() => crypto.randomUUID());
  const check = useHumanCheck();
  const send = useMutation({
    mutationFn: (body: object) => api('POST', path, submitted, { ...body, key }, check.headers()),
    onSettled: check.reset,
  });
  return { key, send, check };
}

/** The same answer for every number, known or not. */
function Received({ children }: { children: ReactNode }) {
  return (
    <div role="status">
      <Notice tone="success" title="طلبك وصل">
        <p>{children}</p>
      </Notice>
    </div>
  );
}

/** Name, mobile, consent and the button: the end of both forms. */
function Sender({
  register,
  errors,
  agreed,
  send,
  check,
  action,
}: {
  register: (name: 'name' | 'phone' | 'agreed') => object;
  errors: { name?: { message?: string }; phone?: { message?: string } };
  agreed: boolean;
  send: ReturnType<typeof useSend>['send'];
  check: ReturnType<typeof useSend>['check'];
  action: string;
}) {
  const stale = send.error instanceof ApiFailure && send.error.code === 'DISCLOSURE_CHANGED';
  return (
    <>
      <TextField
        label="الاسم"
        autoComplete="name"
        error={errors.name?.message}
        {...register('name')}
      />
      <PhoneField
        label="رقم الموبايل (عليه واتساب)"
        error={errors.phone?.message}
        {...register('phone')}
      />
      <Checkbox
        label={
          <>
            موافق على{' '}
            <a className="underline" href="/legal/privacy" target="_blank" rel="noreferrer">
              سياسة الخصوصية
            </a>
          </>
        }
        {...register('agreed')}
      />
      {check.widget}
      {send.error && <Notice tone="danger" title={message(send.error)} />}
      {stale ? (
        <Button variant="primary" onClick={() => window.location.reload()}>
          اقرا البيانات الجديدة
        </Button>
      ) : (
        <Button type="submit" variant="primary" disabled={!agreed} loading={send.isPending}>
          {action}
        </Button>
      )}
    </>
  );
}

interface Person extends FieldValues {
  name: string;
  phone: string;
  agreed: boolean;
}

/**
 * Asking to see one property. Everything BR-47 requires is on the screen above the button, with
 * nothing to unfold (decision D-21: the approval itself comes by WhatsApp).
 */
export function ViewingForm({
  slug,
  disclosure,
  privacyVersionId,
}: {
  slug: string;
  disclosure: Disclosure;
  privacyVersionId: string;
}) {
  const { key, send, check } = useSend(`/public/listings/${slug}/viewing-requests`);
  const build = (d: Person & { knew: boolean; statement: string }) => ({
    key,
    name: d.name,
    phone: d.phone,
    privacyVersionId,
    disclosureHash: disclosure.hash,
    priorKnowledge: d.knew ? d.statement : null,
  });
  type Draft = Parameters<typeof build>[0];
  const form = useForm<Draft, unknown, unknown>({
    resolver: requestResolver<Draft, typeof viewingRequest>(viewingRequest, build, (path) =>
      path === 'priorKnowledge' ? 'statement' : path,
    ),
    defaultValues: { name: '', phone: '', agreed: false, knew: false, statement: '' },
  });
  const [agreed, knew] = useWatch({ control: form.control, name: ['agreed', 'knew'] });
  const rent = disclosure.operation === 'rent';

  if (send.isSuccess) {
    return (
      <Received>
        هتوصلك رسالة على واتساب فيها نفس الإقرار. رد عليها بالموافقة، وبعدها هنكلمك نحدد المعاينة.
      </Received>
    );
  }
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => void form.handleSubmit(() => send.mutate(build(form.getValues())))(e)}
    >
      <p className="whitespace-pre-line">{disclosure.statement}</p>
      <DisclosurePanel
        rate={disclosure.rateLine}
        base={rent ? 'الإيجار الشهري' : 'قيمة العقد النهائية'}
        payer="أنت، لو الصفقة تمت"
        dueWhen="بعد توقيع العقد وأول دفعة"
        vat={disclosure.vatLine}
        exampleOf={rent ? 'إيجار شهري' : 'عقد'}
        example={{
          pricePiastres: disclosure.base,
          commissionPiastres: disclosure.commission,
          vatPiastres: disclosure.vat,
          totalPiastres: disclosure.total,
        }}
      />
      <Checkbox label="أنا أعرف العقار ده من قبل" {...form.register('knew')} />
      {knew && (
        <TextAreaField
          label="عرفته إزاي وإمتى؟"
          error={form.formState.errors.statement?.message}
          {...form.register('statement')}
        />
      )}
      <Sender
        register={form.register}
        errors={form.formState.errors}
        agreed={!!agreed}
        send={send}
        check={check}
        action="ابعت طلب المعاينة"
      />
    </form>
  );
}

export interface Wishes {
  operation: 'sale' | 'rent';
  segment: Sector;
  type: string;
  area: string;
}

/** Whole pounds as typed, in either kind of digits, to piastres. Anything else is left to fail. */
function piastres(typed: string) {
  const digits = toLatinDigits(typed).replace(/[\s,،٬]/g, '');
  return digits === '' ? null : /^\d+$/.test(digits) ? `${digits}00` : digits;
}

/** "سيب طلبك": what someone is looking for when nothing on the site is it. */
export function RequestForm({
  doors,
  wanted,
  privacyVersionId,
}: {
  doors: Record<Sector, Door>;
  wanted: Wishes;
  privacyVersionId: string;
}) {
  const { key, send, check } = useSend('/public/requests');
  type Draft = Person &
    Wishes & {
      minArea: string;
      maxArea: string;
      budget: string;
      activity: string;
      start: string;
    };
  const build = (d: Draft) => ({
    key,
    name: d.name,
    phone: d.phone,
    privacyVersionId,
    operation: d.operation,
    segment: d.segment,
    types: d.type ? [d.type] : [],
    areas: d.area ? [d.area] : [],
    minArea: d.minArea.trim() || null,
    maxArea: d.maxArea.trim() || null,
    budget: piastres(d.budget),
    activity: d.activity.trim() || null,
    start: d.start.trim() || null,
  });
  const form = useForm<Draft, unknown, unknown>({
    resolver: requestResolver<Draft, typeof generalRequest>(generalRequest, build),
    defaultValues: {
      ...wanted,
      name: '',
      phone: '',
      agreed: false,
      minArea: '',
      maxArea: '',
      budget: '',
      activity: '',
      start: '',
    },
  });
  const [agreed, segment] = useWatch({ control: form.control, name: ['agreed', 'segment'] });
  const door = doors[segment];
  const { errors } = form.formState;

  if (send.isSuccess) {
    return <Received>هنكلمك على رقمك لما نلاقي اللي يناسبك، أو لو محتاجين تفاصيل أكتر.</Received>;
  }
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => void form.handleSubmit(() => send.mutate(build(form.getValues())))(e)}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="النشاط صناعي ولا تجاري"
          options={[
            { value: 'industrial', label: 'صناعي' },
            { value: 'commercial', label: 'تجاري' },
          ]}
          {...form.register('segment', {
            // The kinds and areas of one door are not those of the other.
            onChange: () => {
              form.setValue('type', '');
              form.setValue('area', '');
            },
          })}
        />
        <SelectField
          label="إيجار ولا شراء"
          options={[
            { value: 'rent', label: 'إيجار' },
            { value: 'sale', label: 'شراء' },
          ]}
          {...form.register('operation')}
        />
        <SelectField
          label="النوع"
          options={[{ value: '', label: 'أي نوع' }, ...door.types]}
          {...form.register('type')}
        />
        <SelectField
          label="المنطقة"
          options={[{ value: '', label: 'أي منطقة' }, ...door.areas]}
          {...form.register('area')}
        />
        <TextField
          label="أقل مساحة (م²)"
          inputMode="decimal"
          error={errors.minArea?.message}
          {...form.register('minArea')}
        />
        <TextField
          label="أكبر مساحة (م²)"
          inputMode="decimal"
          error={errors.maxArea?.message}
          {...form.register('maxArea')}
        />
        <TextField
          label="الميزانية (جنيه)"
          inputMode="numeric"
          error={errors.budget?.message}
          {...form.register('budget')}
        />
        <TextField label="محتاج تبدأ إمتى" {...form.register('start')} />
      </div>
      <TextField label="نشاطك" hint="مثلاً: تخزين، أو خط تعبئة" {...form.register('activity')} />
      <Sender
        register={form.register}
        errors={errors}
        agreed={!!agreed}
        send={send}
        check={check}
        action="سيب طلبك"
      />
    </form>
  );
}

/** "رشّح عقار": someone names an owner who has a property (BR-33, BR-34, BR-65). */
export function ReferForm({
  types,
  areas,
  privacyVersionId,
}: {
  types: { value: string; label: string }[];
  areas: { value: string; label: string }[];
  privacyVersionId: string;
}) {
  const { key, send, check } = useSend('/public/referrals');
  type Draft = Person & {
    ownerName: string;
    ownerPhone: string;
    ownerAware: boolean;
    type: string;
    area: string;
    operation: 'rent' | 'sale' | '';
    areaM2: string;
  };
  const build = (d: Draft) => ({
    key,
    name: d.name,
    phone: d.phone,
    privacyVersionId,
    ownerName: d.ownerName,
    ownerPhone: d.ownerPhone,
    ownerAware: d.ownerAware as true,
    type: d.type,
    area: d.area,
    // Empty until chosen, and the schema says so.
    operation: d.operation as 'rent' | 'sale',
    areaM2: d.areaM2.trim() || null,
  });
  const form = useForm<Draft, unknown, unknown>({
    resolver: requestResolver<Draft, typeof referralRequest>(referralRequest, build),
    defaultValues: {
      name: '',
      phone: '',
      agreed: false,
      ownerName: '',
      ownerPhone: '',
      ownerAware: false,
      type: '',
      area: '',
      operation: '',
      areaM2: '',
    },
  });
  const [agreed, ownerAware] = useWatch({ control: form.control, name: ['agreed', 'ownerAware'] });
  const { errors } = form.formState;

  if (send.isSuccess) {
    return (
      <Received>هتوصلك رسالة على واتساب برقم الترشيح، وحد من فريق مدار هيكلم المالك.</Received>
    );
  }
  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => void form.handleSubmit(() => send.mutate(build(form.getValues())))(e)}
    >
      <p className="font-medium">
        الترشيح مش تفويض إنك تعرض العقار أو تمثل المالك، ومفيش عليه أي مقابل مالي.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="النوع"
          error={errors.type?.message}
          options={[{ value: '', label: 'اختار النوع' }, ...types]}
          {...form.register('type')}
        />
        <SelectField
          label="المنطقة"
          error={errors.area?.message}
          options={[{ value: '', label: 'اختار المنطقة' }, ...areas]}
          {...form.register('area')}
        />
        <SelectField
          label="للإيجار ولا للبيع"
          error={errors.operation?.message}
          options={[
            { value: '', label: 'اختار' },
            { value: 'rent', label: 'للإيجار' },
            { value: 'sale', label: 'للبيع' },
          ]}
          {...form.register('operation')}
        />
        <TextField
          label="المساحة التقريبية (م²)"
          inputMode="decimal"
          error={errors.areaM2?.message}
          {...form.register('areaM2')}
        />
        <TextField
          label="اسم المالك"
          error={errors.ownerName?.message}
          {...form.register('ownerName')}
        />
        <PhoneField
          label="موبايل المالك"
          autoComplete="off"
          error={errors.ownerPhone?.message}
          {...form.register('ownerPhone')}
        />
      </div>
      <Checkbox label="المالك يعلم إني بديكم رقمه" {...form.register('ownerAware')} />
      <Sender
        register={form.register}
        errors={errors}
        agreed={!!agreed && !!ownerAware}
        send={send}
        check={check}
        action="ابعت الترشيح"
      />
    </form>
  );
}
