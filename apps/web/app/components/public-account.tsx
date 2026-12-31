'use client';
import {
  COMPANY_CAPACITIES,
  companyRequest,
  ERRORS,
  myAccount,
  type MyAccount,
  roleRequest,
  type VerificationState,
} from '@madar/contracts';
import {
  Button,
  Loading,
  Ltr,
  Notice,
  Panel,
  SelectField,
  Skeleton,
  StatusTag,
  TextField,
  type Tone,
} from '@madar/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { type FieldValues, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { api, ApiFailure } from '../lib/api';
import { requestResolver } from './form-parts';
import { LoginFlow } from './login-flow';
import { MyData } from './public-privacy';

/** The public site is in Arabic only (D-31). */
const ROLES = { broker: 'سمسار مقيّد', referrer: 'مُرشِّح' };
const CAPACITIES = { representative: 'ممثل', owner: 'مالك', employee: 'موظف' };
const STATES: Record<VerificationState, { tone: Tone; label: string }> = {
  pending: { tone: 'warning', label: 'مستني المراجعة' },
  verified: { tone: 'success', label: 'متأكد' },
  rejected: { tone: 'danger', label: 'اترفض' },
  expired: { tone: 'neutral', label: 'القيد انتهى' },
};
const PAPERS = {
  broker: 'كارنيه أو شهادة القيد في سجل السماسرة',
  referrer: 'البطاقة القومية',
  company: 'السجل التجاري والبطاقة الضريبية',
};

const done = z.object({ done: z.literal(true) });
const message = (error: Error) =>
  error instanceof ApiFailure && error.code !== 'OFFLINE'
    ? ERRORS[error.code].message
    : 'مفيش اتصال بالإنترنت. راجع الشبكة وجرّب تاني';

/** A customer's own roles and companies (BR-01, BR-04). */
export function Account() {
  const { data, error, refetch } = useQuery({
    queryKey: ['account'],
    queryFn: () => api('GET', '/me/account', myAccount),
  });
  const code = error instanceof ApiFailure ? error.code : null;
  // A closed account, for example one that was anonymised, is refused until the person logs in anew.
  if (code === 'UNAUTHENTICATED' || code === 'SESSION_EXPIRED' || code === 'FORBIDDEN') {
    return <LoginFlow site="public" afterLogin="/account" />;
  }
  if (error) {
    return (
      <Notice tone="danger" title={message(error)}>
        <Button size="sm" onClick={() => void refetch()}>
          جرّب تاني
        </Button>
      </Notice>
    );
  }
  if (!data) {
    return (
      <Loading>
        <Skeleton className="h-40" />
      </Loading>
    );
  }
  return <Records account={data} />;
}

function Status({ state, reason }: { state: VerificationState; reason: string | null }) {
  return (
    <>
      <StatusTag tone={STATES[state].tone}>{STATES[state].label}</StatusTag>
      {reason && <p className="w-full text-caption text-muted">{reason}</p>}
    </>
  );
}

function Records({ account }: { account: MyAccount }) {
  const items = [
    ...account.roles.map((r) => ({ key: r.role, title: ROLES[r.role], text: null, ...r })),
    ...account.companies.map((c) => ({
      key: `${c.registerNo}-${c.capacity}`,
      title: c.name,
      text: (
        <>
          سجل تجاري <Ltr>{c.registerNo}</Ltr>، {CAPACITIES[c.capacity]}
        </>
      ),
      state: c.state,
      reason: c.reason,
    })),
  ];
  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted">
        رقمك <Ltr>{account.phone.replace('+20', '0')}</Ltr> متأكد بالكود. أي صفة تانية بتتفعّل بعد ما
        فريق مدار يشوف ورقها.
      </p>
      {items.length > 0 && (
        <Panel title="طلباتك" flush>
          <ul className="divide-y divide-line">
            {items.map((item) => (
              <li key={item.key} className="flex flex-wrap items-center gap-2 px-4.5 py-3">
                <div className="me-auto">
                  <p className="font-medium">{item.title}</p>
                  {item.text && <p className="text-caption text-muted">{item.text}</p>}
                </div>
                <Status state={item.state} reason={item.reason} />
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <RoleForm />
      <CompanyForm />
      <MyData />
    </div>
  );
}

/** Says what happens next: Madar's team asks for the paper, and it is not uploaded here. */
function Sent({ paper }: { paper: string }) {
  return (
    <div role="status">
      <Notice tone="success" title="طلبك وصل">
        <p>فريق مدار هيتواصل معاك عشان يشوف {paper}.</p>
      </Notice>
    </div>
  );
}

function useRequest(path: string, clear: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: object) => api('POST', path, done, body),
    onSuccess: () => {
      clear();
      return client.invalidateQueries({ queryKey: ['account'] });
    },
  });
}

interface RoleDraft extends FieldValues {
  role: 'broker' | 'referrer';
  name: string;
  registrationNo: string;
}

function RoleForm() {
  const form = useForm<RoleDraft, unknown, z.output<typeof roleRequest>>({
    resolver: requestResolver<RoleDraft, typeof roleRequest>(roleRequest, (d) => ({
      role: d.role,
      name: d.name,
      ...(d.role === 'broker' && { registrationNo: d.registrationNo }),
    })),
    defaultValues: { role: 'broker', name: '', registrationNo: '' },
  });
  const role = useWatch({ control: form.control, name: 'role' });
  const [sent, setSent] = useState<RoleDraft['role'] | null>(null);
  const send = useRequest('/me/roles', () => form.reset());
  const { errors } = form.formState;
  return (
    <Panel title="اطلب صفة">
      <form
        noValidate
        className="flex flex-col gap-4 pb-3"
        onSubmit={(event) =>
          void form.handleSubmit((values) => {
            setSent(null);
            send.mutate(values, { onSuccess: () => setSent(values.role) });
          })(event)
        }
      >
        <SelectField
          label="الصفة"
          options={[
            { value: 'broker', label: ROLES.broker },
            { value: 'referrer', label: ROLES.referrer },
          ]}
          {...form.register('role')}
        />
        <TextField
          label="اسمك زي ما هو في الورق"
          autoComplete="name"
          error={errors.name?.message}
          {...form.register('name')}
        />
        {role === 'broker' && (
          <TextField
            label="رقم القيد في سجل السماسرة"
            error={errors.registrationNo?.message}
            {...form.register('registrationNo')}
          />
        )}
        {send.error && <Notice tone="danger" title={message(send.error)} />}
        {sent && <Sent paper={PAPERS[sent]} />}
        <Button type="submit" variant="primary" loading={send.isPending}>
          ابعت طلب الصفة
        </Button>
      </form>
    </Panel>
  );
}

interface CompanyDraft extends FieldValues {
  name: string;
  registerNo: string;
  taxCardNo: string;
  capacity: (typeof COMPANY_CAPACITIES)[number];
}

function CompanyForm() {
  const form = useForm<CompanyDraft, unknown, z.output<typeof companyRequest>>({
    resolver: requestResolver<CompanyDraft, typeof companyRequest>(companyRequest, (d) => d),
    defaultValues: { name: '', registerNo: '', taxCardNo: '', capacity: 'representative' },
  });
  const [sent, setSent] = useState(false);
  const send = useRequest('/me/companies', () => form.reset());
  const { errors } = form.formState;
  return (
    <Panel title="اربط حسابك بشركة">
      <form
        noValidate
        className="flex flex-col gap-4 pb-3"
        onSubmit={(event) =>
          void form.handleSubmit((values) => {
            setSent(false);
            send.mutate(values, { onSuccess: () => setSent(true) });
          })(event)
        }
      >
        <TextField label="اسم الشركة" error={errors.name?.message} {...form.register('name')} />
        <TextField
          label="رقم السجل التجاري"
          inputMode="numeric"
          error={errors.registerNo?.message}
          {...form.register('registerNo')}
        />
        <TextField
          label="رقم البطاقة الضريبية"
          inputMode="numeric"
          error={errors.taxCardNo?.message}
          {...form.register('taxCardNo')}
        />
        <SelectField
          label="صفتك في الشركة"
          options={COMPANY_CAPACITIES.map((value) => ({ value, label: CAPACITIES[value] }))}
          {...form.register('capacity')}
        />
        {send.error && <Notice tone="danger" title={message(send.error)} />}
        {sent && <Sent paper={PAPERS.company} />}
        <Button type="submit" variant="primary" loading={send.isPending}>
          ابعت بيانات الشركة
        </Button>
      </form>
    </Panel>
  );
}
