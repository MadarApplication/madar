'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  changeStaffPhoneRequest,
  createStaffRequest,
  reopenStaffRequest,
  STAFF_ROLES,
  staffChanged,
  type StaffMember,
  type StaffRole,
  updateStaffRequest,
} from '@madar/contracts';
import {
  ActionList,
  ActionRow,
  AreaScene,
  BadgeWall,
  Button,
  CheckboxGroup,
  type Choice,
  cn,
  DateText,
  Dialog,
  Drawer,
  Ltr,
  Notice,
  PhoneField,
  sceneOf,
  StaffBadge,
  TextField,
  TwoPersonGate,
} from '@madar/ui';
import { useMutation } from '@tanstack/react-query';
import {
  ArrowRight,
  CircleSlash,
  type LucideIcon,
  PencilLine,
  Smartphone,
  SmartphoneNfc,
  UserCheck,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { type FieldErrors, useForm, type UseFormRegisterReturn, useWatch } from 'react-hook-form';
import { api, ApiFailure } from '../lib/api';
import { ROLE_DUTIES, ROLE_LABELS } from './staff-nav';
import { type Area, localPhone, placesOf, roleNames, scenesOf, stateOf } from './staff-view';

type Done = (message: string) => unknown;

const roleChoices: Choice[] = STAFF_ROLES.map((value) => ({
  value,
  label: ROLE_LABELS[value]!,
  hint: ROLE_DUTIES[value],
}));
/** `kept`: areas the person already has, which may have been switched off since. */
function areaChoices(areas: Area[], kept: StaffMember['areas'] = []): Choice[] {
  const picture = (area?: Area) => (
    <AreaScene scene={area ? sceneOf(area) : 'empty'} className="aspect-[1.7] w-full bg-canvas" />
  );
  const closed = kept.filter((k) => !areas.some((a) => a.id === k.id));
  return [
    ...areas.map((a) => ({ value: a.id, label: a.nameAr, picture: picture(a) })),
    ...closed.map((a) => ({ value: a.id, label: a.nameAr, picture: picture() })),
  ];
}

function Failure({ error }: { error: Error | null }) {
  return error && <Notice tone="danger" title={error.message} />;
}
const isStale = (error: Error | null) =>
  error instanceof ApiFailure && error.code === 'STALE_VERSION';

/** The two questions every form about a person asks. */
function Access({
  areas,
  kept,
  errors,
  register,
}: {
  areas: Area[];
  kept?: StaffMember['areas'];
  errors: FieldErrors<{ roles: StaffRole[]; areaIds: string[] }>;
  register: (name: 'roles' | 'areaIds') => UseFormRegisterReturn;
}) {
  return (
    <>
      <CheckboxGroup
        label="الدور"
        options={roleChoices}
        error={errors.roles?.message}
        {...register('roles')}
      />
      <CheckboxGroup
        label="المناطق"
        hint="لازم للمبيعات وجامع البيانات: بيشوفوا مناطقهم بس."
        options={areaChoices(areas, kept)}
        error={errors.areaIds?.message}
        {...register('areaIds')}
      />
    </>
  );
}

function Badge({
  name,
  roles,
  areaIds,
  areas,
  member,
}: {
  name: string;
  roles: readonly string[];
  areaIds: string[];
  areas: Area[];
  member?: StaffMember;
}) {
  const known = new Map([...areas, ...(member?.areas ?? [])].map((a) => [a.id, a.nameAr]));
  return (
    <StaffBadge
      name={name}
      roles={roleNames(roles)}
      places={
        roles.length === 0
          ? 'المنطقة'
          : placesOf(
              roles,
              areaIds.map((id) => known.get(id) ?? ''),
            )
      }
      scenes={scenesOf(areaIds, areas)}
      {...(member && { refNo: member.refNo, state: stateOf(member) })}
    />
  );
}

export function AddStaff({
  open,
  onOpenChange,
  areas,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  areas: Area[];
  onDone: Done;
}) {
  const form = useForm({
    resolver: zodResolver(createStaffRequest),
    defaultValues: { phone: '', name: '', roles: [], areaIds: [] },
  });
  const { errors } = form.formState;
  const draft = useWatch({ control: form.control });
  const create = useMutation({
    mutationFn: (body: unknown) => api('POST', '/staff', staffChanged, body),
    onSuccess: () => {
      onDone(`${form.getValues('name')} اتضاف. يدخل برقم الشغل، وأول مرة هيسجّل تطبيق المصادقة.`);
      form.reset();
    },
  });
  return (
    <Drawer
      wide
      open={open}
      onOpenChange={onOpenChange}
      title="ضيف موظف"
      banner={
        <BadgeWall>
          <Badge
            name={draft.name ?? ''}
            roles={draft.roles ?? []}
            areaIds={draft.areaIds ?? []}
            areas={areas}
          />
        </BadgeWall>
      }
    >
      <form
        noValidate
        onSubmit={(e) => void form.handleSubmit((v) => create.mutate(v))(e)}
        className="flex flex-col gap-8"
      >
        <div className="grid items-start gap-x-4 gap-y-6 sm:grid-cols-2">
          <TextField
            label="الاسم"
            hint="زي ما هيظهر لزمايله."
            autoComplete="off"
            error={errors.name?.message}
            {...form.register('name')}
          />
          <PhoneField
            label="رقم الشغل"
            hint="رقم مالوش حساب عميل على مدار."
            autoComplete="off"
            error={errors.phone?.message}
            {...form.register('phone')}
          />
        </div>
        <Access areas={areas} errors={errors} register={form.register} />
        <Failure error={create.error} />
        <Button type="submit" variant="primary" loading={create.isPending}>
          ضيف الموظف
        </Button>
      </form>
    </Drawer>
  );
}

type Step = 'read' | 'edit' | 'phone' | 'reopen';

export function StaffRecord({
  member: chosen,
  onClose,
  ...rest
}: {
  member: StaffMember | undefined;
  onClose: () => void;
  areas: Area[];
  onDone: Done;
  onStale: () => unknown;
}) {
  // The record stays readable while its drawer slides away.
  const [last, setLast] = useState(chosen);
  if (chosen && chosen !== last) setLast(chosen);
  const member = chosen ?? last;
  return (
    <Drawer
      wide
      open={chosen !== undefined}
      onOpenChange={(open) => !open && onClose()}
      title={member ? `ملف ${member.name}` : ''}
      banner={
        member && (
          <BadgeWall>
            <Badge
              name={member.name}
              roles={member.roles}
              areaIds={member.areas.map((a) => a.id)}
              areas={rest.areas}
              member={member}
            />
          </BadgeWall>
        )
      }
    >
      {/* A newer version starts again, so nobody saves over what they have not seen. */}
      {member && <Steps key={`${member.id}:${member.version}`} member={member} {...rest} />}
    </Drawer>
  );
}

function Steps(props: {
  member: StaffMember;
  areas: Area[];
  onDone: Done;
  onStale: () => unknown;
}) {
  const [step, setStep] = useState<Step>('read');
  const back = () => setStep('read');
  switch (step) {
    case 'read':
      return <Reading {...props} go={setStep} />;
    case 'edit':
      return (
        <StepFrame title="عدّل الاسم والدور والمناطق" back={back}>
          <EditForm {...props} />
        </StepFrame>
      );
    case 'phone':
      return (
        <StepFrame title="غيّر رقم الشغل" back={back}>
          <PhoneForm {...props} />
        </StepFrame>
      );
    case 'reopen':
      return (
        <StepFrame title={`رجّع ${props.member.name} للشغل`} back={back}>
          <ReopenForm {...props} />
        </StepFrame>
      );
  }
}

/** One focused task inside the record. Focus moves to its title, so a screen reader follows. */
function StepFrame({
  title,
  back,
  children,
}: {
  title: string;
  back: () => void;
  children: ReactNode;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    frame.current?.scrollIntoView({ block: 'start' });
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div ref={frame} className="animate-step-in scroll-mt-4">
      <Button variant="quiet" onClick={back} className="-ms-4">
        <ArrowRight aria-hidden />
        رجوع للملف
      </Button>
      <h3 ref={heading} tabIndex={-1} className="pt-1 pb-6 text-h1 font-bold outline-none">
        {title}
      </h3>
      {children}
    </div>
  );
}

function Reading({
  member,
  onDone,
  go,
}: {
  member: StaffMember;
  onDone: Done;
  go: (step: Step) => void;
}) {
  return (
    <div className="flex flex-col gap-8">
      <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
        <Fact label="رقم الشغل">
          <Ltr className="text-h1 font-bold">{localPhone(member.phone)}</Ltr>
        </Fact>
        <Fact label="المناطق">
          <span className="text-h2 font-bold">
            {placesOf(
              member.roles,
              member.areas.map((a) => a.nameAr),
            )}
          </span>
        </Fact>
        <Fact wide label={member.active ? 'بيعمل إيه' : 'كان بيعمل إيه'}>
          <ul className="flex flex-col gap-1.5">
            {member.roles.map((r) => (
              <li key={r}>
                <strong className="font-bold">{ROLE_LABELS[r]}:</strong> {ROLE_DUTIES[r]}
              </li>
            ))}
          </ul>
        </Fact>
      </dl>

      {!member.active && member.deactivatedAt && (
        <p className="text-muted">
          الحساب موقوف من <DateText value={member.deactivatedAt} />. كل اللي عمله لسه متسجّل باسمه.
        </p>
      )}
      <TwoPersonGate
        blockedBecause={member.isSelf ? 'ده حسابك.' : null}
        whoCan="حد تاني من الإدارة العليا هو اللي يعدّله."
      >
        <ActionList>
          {member.active ? (
            <>
              <li>
                <ActionRow
                  icon={PencilLine}
                  title="عدّل الاسم والدور والمناطق"
                  text="التغيير بيتطبق فورًا، وبيتسجّل باسمك."
                  onClick={() => go('edit')}
                />
              </li>
              <li>
                <ActionRow
                  icon={Smartphone}
                  title="غيّر رقم الشغل"
                  text="خط جديد أو رقم اتغيّر. هيدخل بالرقم الجديد من الأول."
                  onClick={() => go('phone')}
                />
              </li>
              <Consequence
                icon={SmartphoneNfc}
                title="موبايله أو تطبيق المصادقة ضاع"
                text="هيخرج من كل الأجهزة، وفي الدخول الجاي هيسجّل تطبيق جديد."
                button="رجّع له الدخول"
                question={`نلغي تطبيق المصادقة بتاع ${member.name}؟`}
                path={`/staff/${member.id}/authenticator/reset`}
                onDone={() => onDone(`${member.name} خرج من كل الأجهزة، ومستني يسجّل تطبيق جديد.`)}
              >
                اتأكد الأول إنه هو اللي طلب، بمكالمة أو وش لوش. اللي معاه خط الشغل دلوقتي هو اللي
                هيقدر يسجّل التطبيق الجديد.
              </Consequence>
              <Consequence
                icon={CircleSlash}
                title="ساب الشغل"
                text="دخوله هيقف فورًا، وكل اللي عمله هيفضل متسجّل باسمه."
                button="أوقف الحساب"
                danger
                question={`نوقف حساب ${member.name}؟`}
                path={`/staff/${member.id}/deactivate`}
                onDone={() => onDone(`حساب ${member.name} اتوقف.`)}
              >
                هيخرج من كل الأجهزة دلوقتي. لو رجع الشغل بعدين، تقدر تفتح حسابه تاني وتختار له الرقم
                والدور والمناطق من جديد.
              </Consequence>
            </>
          ) : (
            <li>
              <ActionRow
                icon={UserCheck}
                title="رجّعه للشغل"
                text="بنفس الملف، وبرقم ودور ومناطق بتختارهم من جديد."
                onClick={() => go('reopen')}
              />
            </li>
          )}
        </ActionList>
      </TwoPersonGate>
    </div>
  );
}

function Fact({
  label,
  wide = false,
  children,
}: {
  label: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cn(wide && 'sm:col-span-2')}>
      <dt className="text-caption text-muted">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** An act that ends something at once. The dialog says what will happen before it does. */
function Consequence(props: {
  icon: LucideIcon;
  title: string;
  text: string;
  button: string;
  question: string;
  path: string;
  danger?: boolean;
  onDone: () => unknown;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const run = useMutation({
    mutationFn: () => api('POST', props.path, staffChanged),
    onSuccess: props.onDone,
  });
  return (
    <li>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        trigger={
          <ActionRow
            icon={props.icon}
            title={props.title}
            text={props.text}
            {...(props.danger && { danger: true })}
          />
        }
        title={props.question}
        footer={
          <>
            <Button
              variant={props.danger ? 'danger' : 'primary'}
              loading={run.isPending}
              onClick={() => run.mutate()}
            >
              {props.button}
            </Button>
            <Button variant="quiet" onClick={() => setOpen(false)}>
              لأ، سيبه
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <p>{props.children}</p>
          <Failure error={run.error} />
        </div>
      </Dialog>
    </li>
  );
}

interface FormProps {
  member: StaffMember;
  areas: Area[];
  onDone: Done;
  onStale: () => unknown;
}

/** Someone else changed this person first: show the new data instead of saving over it. */
function Submit({
  error,
  pending,
  onStale,
  children,
}: {
  error: Error | null;
  pending: boolean;
  onStale: () => unknown;
  children: ReactNode;
}) {
  return (
    <>
      <Failure error={error} />
      {isStale(error) ? (
        <Button onClick={() => onStale()}>هات البيانات الجديدة</Button>
      ) : (
        <Button type="submit" variant="primary" loading={pending}>
          {children}
        </Button>
      )}
    </>
  );
}

function EditForm({ member, areas, onDone, onStale }: FormProps) {
  const form = useForm({
    resolver: zodResolver(updateStaffRequest),
    defaultValues: {
      version: member.version,
      name: member.name,
      roles: member.roles,
      areaIds: member.areas.map((a) => a.id),
    },
  });
  const { errors } = form.formState;
  const save = useMutation({
    mutationFn: (body: unknown) => api('PATCH', `/staff/${member.id}`, staffChanged, body),
    onSuccess: () => onDone(`بيانات ${form.getValues('name')} اتحفظت.`),
  });
  return (
    <form
      noValidate
      onSubmit={(e) => void form.handleSubmit((v) => save.mutate(v))(e)}
      className="flex flex-col gap-8"
    >
      <TextField label="الاسم" error={errors.name?.message} {...form.register('name')} />
      <Access areas={areas} kept={member.areas} errors={errors} register={form.register} />
      <Submit error={save.error} pending={save.isPending} onStale={onStale}>
        احفظ
      </Submit>
    </form>
  );
}

/** Two steps: a wrong digit here would send the next login code to a stranger. */
function PhoneForm({ member, onDone, onStale }: FormProps) {
  const [chosen, setChosen] = useState<{ version: number; phone: string } | null>(null);
  const form = useForm({
    resolver: zodResolver(changeStaffPhoneRequest),
    defaultValues: { version: member.version, phone: '' },
  });
  const move = useMutation({
    mutationFn: (body: unknown) => api('POST', `/staff/${member.id}/phone`, staffChanged, body),
    onSuccess: () =>
      onDone(`${member.name} بقى على ${localPhone(chosen!.phone)}، ومستني يدخل بالرقم الجديد.`),
  });
  if (!chosen) {
    return (
      <form
        noValidate
        onSubmit={(e) => void form.handleSubmit(setChosen)(e)}
        className="flex flex-col gap-6"
      >
        <PhoneField
          label="الرقم الجديد"
          hint={`الرقم الحالي ${localPhone(member.phone)}. الجديد لازم مايكونش ليه حساب عميل على مدار.`}
          autoComplete="off"
          error={form.formState.errors.phone?.message}
          {...form.register('phone')}
        />
        <Button type="submit" variant="primary">
          راجع الرقم
        </Button>
      </form>
    );
  }
  return (
    <div className="flex animate-step-in flex-col gap-6">
      <div className="rounded-panel bg-sunken px-5 py-6 text-center" role="status">
        <p className="text-muted">كود الدخول هيتبعت على</p>
        <Ltr className="text-title font-bold text-action">{localPhone(chosen.phone)}</Ltr>
      </div>
      <p>
        {member.name} هيخرج من كل الأجهزة دلوقتي. هيدخل بالرقم ده، ويسجّل تطبيق المصادقة من الأول.
        الرقم القديم مش هيدخّله تاني.
      </p>
      <Failure error={move.error} />
      <div className="flex flex-wrap gap-2">
        {isStale(move.error) ? (
          <Button onClick={() => onStale()}>هات البيانات الجديدة</Button>
        ) : (
          <Button variant="primary" loading={move.isPending} onClick={() => move.mutate(chosen)}>
            انقل الدخول للرقم ده
          </Button>
        )}
        <Button
          variant="quiet"
          onClick={() => {
            move.reset();
            setChosen(null);
          }}
        >
          عدّل الرقم
        </Button>
      </div>
    </div>
  );
}

/** Number, roles and areas start empty: old powers and an old SIM must not come back unseen. */
function ReopenForm({ member, areas, onDone, onStale }: FormProps) {
  const form = useForm({
    resolver: zodResolver(reopenStaffRequest),
    defaultValues: {
      version: member.version,
      name: member.name,
      phone: '',
      roles: [],
      areaIds: [],
    },
  });
  const { errors } = form.formState;
  const reopen = useMutation({
    mutationFn: (body: unknown) => api('POST', `/staff/${member.id}/reopen`, staffChanged, body),
    onSuccess: () =>
      onDone(`${form.getValues('name')} رجع. يدخل برقم الشغل، وهيسجّل تطبيق المصادقة من الأول.`),
  });
  return (
    <form
      noValidate
      onSubmit={(e) => void form.handleSubmit((v) => reopen.mutate(v))(e)}
      className="flex flex-col gap-8"
    >
      <p>
        قبل ما يتوقف كان {roleNames(member.roles).join('، ')}، على رقم{' '}
        <Ltr>{localPhone(member.phone)}</Ltr>. اختار من جديد، ممكن الخط يكون بقى مع حد تاني.
      </p>
      <div className="grid items-start gap-x-4 gap-y-6 sm:grid-cols-2">
        <TextField label="الاسم" error={errors.name?.message} {...form.register('name')} />
        <PhoneField
          label="رقم الشغل"
          autoComplete="off"
          error={errors.phone?.message}
          {...form.register('phone')}
        />
      </div>
      <Access areas={areas} errors={errors} register={form.register} />
      <Submit error={reopen.error} pending={reopen.isPending} onStale={onStale}>
        رجّعه للشغل
      </Submit>
    </form>
  );
}
