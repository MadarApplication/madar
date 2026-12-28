'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  createStaffRequest,
  referenceResponse,
  STAFF_ROLES,
  staffChanged,
  staffList,
  type StaffMember,
  updateStaffRequest,
} from '@madar/contracts';
import {
  Button,
  CheckboxGroup,
  type Column,
  DataTable,
  DateText,
  Dialog,
  Drawer,
  EmptyState,
  ErrorState,
  Ltr,
  Notice,
  PageHeader,
  PermissionState,
  PhoneField,
  Section,
  Skeleton,
  StatusTag,
  TextField,
  TwoPersonGate,
} from '@madar/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useForm } from 'react-hook-form';
import { api, ApiFailure } from '../lib/api';
import { ROLE_DUTIES, ROLE_LABELS } from './staff-nav';
import { useMe } from './staff-shell';

const localPhone = (phone: string) => phone.replace(/^\+20/, '0');
const roleOptions = STAFF_ROLES.map((value) => ({
  value,
  label: ROLE_LABELS[value]!,
  hint: ROLE_DUTIES[value],
}));

export function StaffDirectory() {
  if (!('staff.manage' in useMe().permissions)) return <PermissionState who="الإدارة العليا" />;
  return <Directory />;
}

function Directory() {
  const query = useQuery({ queryKey: ['staff'], queryFn: () => api('GET', '/staff', staffList) });
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const client = useQueryClient();

  const finish = (text: string) => {
    setMessage(text);
    setAdding(false);
    setOpenId(null);
    return client.invalidateQueries({ queryKey: ['staff'] });
  };
  const staff = query.data?.staff ?? [];
  const active = staff.filter((s) => s.active);
  const former = staff.filter((s) => !s.active);
  const selected = staff.find((s) => s.id === openId);

  const name: Column<StaffMember> = {
    key: 'name',
    header: 'الاسم',
    cell: (s) => (
      <>
        <span className="font-semibold">{s.name}</span>
        <span className="block text-caption text-muted">
          <Ltr>{s.refNo}</Ltr>
        </span>
      </>
    ),
  };
  const phone: Column<StaffMember> = {
    key: 'phone',
    header: 'رقم الشغل',
    cell: (s) => <Ltr>{localPhone(s.phone)}</Ltr>,
  };
  const roles: Column<StaffMember> = {
    key: 'roles',
    header: 'الدور',
    cell: (s) => s.roles.map((r) => ROLE_LABELS[r]).join('، '),
  };

  return (
    <>
      <PageHeader
        title="الموظفين"
        description="كل موظف بيدخل بحسابه. أي تغيير هنا بيتطبق فورًا وبيتسجل باسمك."
        actions={
          <Button variant="next" onClick={() => setAdding(true)}>
            <UserPlus aria-hidden />
            ضيف موظف
          </Button>
        }
      />
      {message && (
        <div className="pb-6">
          <Notice tone="success" title={message} />
        </div>
      )}
      {query.error instanceof ApiFailure ? (
        <ErrorState
          message={query.error.message}
          requestId={query.error.requestId}
          onRetry={() => void query.refetch()}
        />
      ) : !query.data ? (
        <div role="status" aria-label="جاري التحميل" className="flex flex-col gap-3">
          {[1, 2, 3].map((n) => (
            <Skeleton key={n} className="h-14" />
          ))}
        </div>
      ) : (
        <>
          <Section title="شغالين دلوقتي" aside={`${active.length}`}>
            <DataTable
              caption="الموظفين الشغالين"
              rows={active}
              rowKey={(s) => s.id}
              columns={[
                name,
                phone,
                roles,
                {
                  key: 'areas',
                  header: 'المناطق',
                  cell: (s) => s.areas.map((a) => a.nameAr).join('، ') || 'مش محددة',
                  hideOnPhone: (s) => s.areas.length === 0,
                },
                {
                  key: 'login',
                  header: 'الدخول',
                  cell: (s) =>
                    s.hasLoggedIn ? (
                      <StatusTag tone="success">دخل قبل كده</StatusTag>
                    ) : (
                      <StatusTag tone="info">مستني يدخل</StatusTag>
                    ),
                },
                {
                  key: 'open',
                  header: 'تعديل',
                  cell: (s) =>
                    s.isSelf ? (
                      <span className="text-muted">حسابك</span>
                    ) : (
                      <Button aria-label={`عدّل ${s.name}`} onClick={() => setOpenId(s.id)}>
                        عدّل
                      </Button>
                    ),
                },
              ]}
            />
            {active.length === 1 && (
              <div className="pt-6">
                <EmptyState title="مفيش حد غيرك لسه">
                  ضيف حد تاني من الإدارة العليا الأول. لو موبايلك ضاع، محدش غيره يقدر يرجّعلك الدخول.
                </EmptyState>
              </div>
            )}
          </Section>
          {former.length > 0 && (
            <Section title="موقوفين" aside={`${former.length}`}>
              <DataTable
                caption="الموظفين الموقوفين"
                rows={former}
                rowKey={(s) => s.id}
                columns={[
                  name,
                  phone,
                  roles,
                  {
                    key: 'date',
                    header: 'اتوقف يوم',
                    cell: (s) => s.deactivatedAt && <DateText value={s.deactivatedAt} />,
                  },
                ]}
              />
            </Section>
          )}
        </>
      )}

      <Drawer open={adding} onOpenChange={setAdding} title="ضيف موظف">
        <CreateForm onDone={finish} />
      </Drawer>
      <Drawer
        open={selected !== undefined}
        onOpenChange={(open) => !open && setOpenId(null)}
        title={selected?.name ?? ''}
        {...(selected && { description: `رقم الشغل ${localPhone(selected.phone)}` })}
      >
        {/* A newer version starts the form again, so nobody saves over what they have not seen. */}
        {selected && (
          <EditPanel
            key={selected.version}
            member={selected}
            onDone={finish}
            onStale={query.refetch}
          />
        )}
      </Drawer>
    </>
  );
}

function useAreaOptions(kept: StaffMember['areas'] = []) {
  const { data } = useQuery({
    queryKey: ['reference'],
    queryFn: () => api('GET', '/reference', referenceResponse),
  });
  const options = new Map(kept.map((a) => [a.id, a.nameAr]));
  for (const a of data?.areas ?? []) options.set(a.id, a.nameAr);
  return [...options].map(([value, label]) => ({ value, label }));
}

function Failure({ error }: { error: Error | null }) {
  return error && <Notice tone="danger" title={error.message} />;
}

const AREA_HINT = 'لازم للمبيعات وجامع البيانات: بيشوفوا مناطقهم بس.';

function CreateForm({ onDone }: { onDone: (message: string) => unknown }) {
  const areas = useAreaOptions();
  const form = useForm({
    resolver: zodResolver(createStaffRequest),
    defaultValues: { phone: '', name: '', roles: [], areaIds: [] },
  });
  const { errors } = form.formState;
  const create = useMutation({
    mutationFn: (body: unknown) => api('POST', '/staff', staffChanged, body),
    onSuccess: () =>
      onDone(`${form.getValues('name')} اتضاف. يدخل برقم الشغل، وأول مرة هيسجّل تطبيق المصادقة.`),
  });
  return (
    <form
      noValidate
      onSubmit={(e) => void form.handleSubmit((v) => create.mutate(v))(e)}
      className="flex flex-col gap-6"
    >
      <TextField
        label="الاسم"
        autoComplete="off"
        error={errors.name?.message}
        {...form.register('name')}
      />
      <PhoneField
        label="رقم الشغل"
        hint="رقم مالوش حساب عميل على مدار. مش هيتغير بعد كده."
        autoComplete="off"
        error={errors.phone?.message}
        {...form.register('phone')}
      />
      <CheckboxGroup
        label="الدور"
        options={roleOptions}
        error={errors.roles?.message}
        {...form.register('roles')}
      />
      <CheckboxGroup
        label="المناطق"
        hint={AREA_HINT}
        options={areas}
        error={errors.areaIds?.message}
        {...form.register('areaIds')}
      />
      <Failure error={create.error} />
      <Button type="submit" variant="primary" loading={create.isPending}>
        ضيف الموظف
      </Button>
    </form>
  );
}

function EditPanel({
  member,
  onDone,
  onStale,
}: {
  member: StaffMember;
  onDone: (message: string) => unknown;
  onStale: () => unknown;
}) {
  const areas = useAreaOptions(member.areas);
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
  const stale = save.error instanceof ApiFailure && save.error.code === 'STALE_VERSION';
  return (
    <TwoPersonGate
      blockedBecause={member.isSelf ? 'ده حسابك.' : null}
      whoCan="حد تاني من الإدارة العليا هو اللي يعدّله."
    >
      <form
        noValidate
        onSubmit={(e) => void form.handleSubmit((v) => save.mutate(v))(e)}
        className="flex flex-col gap-6"
      >
        <TextField label="الاسم" error={errors.name?.message} {...form.register('name')} />
        <CheckboxGroup
          label="الدور"
          options={roleOptions}
          error={errors.roles?.message}
          {...form.register('roles')}
        />
        <CheckboxGroup
          label="المناطق"
          hint={AREA_HINT}
          options={areas}
          error={errors.areaIds?.message}
          {...form.register('areaIds')}
        />
        <Failure error={save.error} />
        {stale ? (
          <Button onClick={() => onStale()}>هات البيانات الجديدة</Button>
        ) : (
          <Button type="submit" variant="primary" loading={save.isPending}>
            احفظ
          </Button>
        )}
      </form>
      <div className="mt-8 flex flex-col gap-6 border-t border-line pt-6">
        <Consequence
          title="موبايله أو تطبيق المصادقة ضاع"
          text="هيخرج من كل الأجهزة، وفي الدخول الجاي هيسجّل تطبيق جديد."
          button="رجّع له الدخول"
          question={`نلغي تطبيق المصادقة بتاع ${member.name}؟`}
          path={`/staff/${member.id}/authenticator/reset`}
          onDone={() => onDone(`${member.name} خرج من كل الأجهزة، ومستني يسجّل تطبيق جديد.`)}
        >
          اتأكد الأول إنه هو اللي طلب، بمكالمة أو وش لوش. اللي معاه خط الشغل دلوقتي هو اللي هيقدر
          يسجّل التطبيق الجديد.
        </Consequence>
        <Consequence
          title="ساب الشغل"
          text="دخوله هيقف فورًا، وكل اللي عمله هيفضل متسجّل باسمه."
          button="أوقف الحساب"
          danger
          question={`نوقف حساب ${member.name}؟`}
          path={`/staff/${member.id}/deactivate`}
          onDone={() => onDone(`حساب ${member.name} اتوقف.`)}
        >
          مفيش رجوع من الشاشة دي: الحساب مش هيتفتح تاني، ورقم الشغل ده مش هينفع لحساب جديد.
        </Consequence>
      </div>
    </TwoPersonGate>
  );
}

/** An action that cannot be taken back. The dialog says what will happen before it does. */
function Consequence(props: {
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
    <div className="flex flex-col items-start gap-3">
      <div>
        <h3 className="text-h3 font-bold">{props.title}</h3>
        <p className="text-muted">{props.text}</p>
      </div>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        trigger={<Button>{props.button}</Button>}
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
    </div>
  );
}
