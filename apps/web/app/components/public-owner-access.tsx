'use client';
import {
  ERRORS,
  FIELD_MESSAGES,
  ownerSiteAccess,
  type OwnerSiteAccess,
  siteAccessChanged,
  siteAccessRequest,
} from '@madar/contracts';
import {
  Button,
  Checkbox,
  formatDate,
  KeyValues,
  Loading,
  Notice,
  Panel,
  Skeleton,
  StatusTag,
  TextField,
} from '@madar/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { api, ApiFailure } from '../lib/api';
import { LoginFlow } from './login-flow';
import { cairoDayOf } from './viewing-text';

/** The public site is in Arabic only (D-31). */
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
type Entry = OwnerSiteAccess['properties'][number];

const message = (error: Error) =>
  error instanceof ApiFailure && error.code !== 'OFFLINE'
    ? ERRORS[error.code].message
    : 'مفيش اتصال بالإنترنت. راجع الشبكة وجرّب تاني';

/** Who opens each property for viewings, and when (BR-31). */
export function OwnerAccess() {
  const { data, error, refetch } = useQuery({
    queryKey: ['owner-access'],
    queryFn: () => api('GET', '/owner/site-access', ownerSiteAccess),
  });
  const code = error instanceof ApiFailure ? error.code : null;
  if (code === 'UNAUTHENTICATED' || code === 'SESSION_EXPIRED' || code === 'FORBIDDEN') {
    return <LoginFlow site="public" afterLogin="/owner/access" />;
  }
  if (error && !data) {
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
  return (
    <div className="flex flex-col gap-4">
      <Notice tone="info" title="مسؤول يفتح العقار للمعاينات نيابة عنك">
        <p>الصلاحية دي منفصلة عن التسويق: إيقافها مابيشيلش إعلانك.</p>
      </Notice>
      {data.properties.length === 0 && <p className="text-muted">مفيش عقارات موثقة بالرقم ده.</p>}
      {data.properties.map((p) => (
        <Property key={p.propertyId} entry={p} />
      ))}
    </div>
  );
}

function useCommand(done?: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ method, path, body }: { method: 'PUT' | 'POST'; path: string; body: unknown }) =>
      api(method, path, siteAccessChanged, body),
    onSuccess: () => done?.(),
    onSettled: () => client.invalidateQueries({ queryKey: ['owner-access'] }),
  });
}

function Property({ entry: p }: { entry: Entry }) {
  const stop = useCommand();
  const [editing, setEditing] = useState(false);
  const a = p.access;
  return (
    <Panel title={p.property}>
      <div className="flex flex-col gap-3">
        {!a && !editing && (
          <p className="text-muted">
            مفيش صلاحية دخول متسجلة. المعاينات بتترتب مع فريق مدار زي المعتاد.
          </p>
        )}
        {a && (
          <>
            <div>
              <StatusTag tone={a.stopped ? 'danger' : a.expired ? 'neutral' : 'success'}>
                {a.stopped ? 'موقوفة' : a.expired ? 'انتهت' : 'سارية'}
              </StatusTag>
            </div>
            <KeyValues
              items={[
                { label: 'المسؤول', value: a.personName ?? 'اتمسحت بياناته' },
                ...(a.personPhone
                  ? [
                      {
                        label: 'رقمه',
                        value: <bdi dir="ltr">{a.personPhone.replace('+20', '0')}</bdi>,
                      },
                    ]
                  : []),
                { label: 'الأيام', value: a.days.map((d) => DAYS[d]).join('، ') },
                {
                  label: 'الساعات',
                  value: (
                    <>
                      من <bdi dir="ltr">{a.from}</bdi> لحد <bdi dir="ltr">{a.to}</bdi>
                    </>
                  ),
                },
                { label: 'لحد يوم', value: formatDate(a.expiresOn, 'ar') },
              ]}
            />
          </>
        )}
        {stop.error && <Notice tone="danger" title={message(stop.error)} />}
        {editing ? (
          <Form entry={p} close={() => setEditing(false)} />
        ) : (
          <div className="flex flex-wrap gap-2">
            {a && (
              <Button
                size="sm"
                variant={a.stopped ? 'primary' : 'secondary'}
                loading={stop.isPending}
                onClick={() =>
                  stop.mutate({
                    method: 'POST',
                    path: `/owner/properties/${p.propertyId}/site-access/state`,
                    body: { stopped: !a.stopped },
                  })
                }
              >
                {a.stopped ? 'إعادة التفعيل' : 'إيقاف فوري'}
              </Button>
            )}
            <Button size="sm" onClick={() => setEditing(true)}>
              {a ? 'تعديل' : 'تحديد مسؤول الدخول'}
            </Button>
          </div>
        )}
        {a && (
          <div className="border-t border-line pt-3">
            <h3 className="font-semibold">سجل الاستخدام</h3>
            {p.log.length === 0 ? (
              <p className="text-caption text-muted">لسه مفيش استخدام متسجل.</p>
            ) : (
              <ul className="divide-y divide-line">
                {p.log.map((g) => (
                  <li key={g.at} className="py-2 text-caption">
                    {formatDate(g.at, 'ar', 'time')} · دخول لمعاينة مع فريق مدار
                    {g.requestNo && (
                      <>
                        {' '}
                        · الطلب <bdi dir="ltr">{g.requestNo}</bdi>
                      </>
                    )}
                    {g.exception && (
                      <span className="block text-muted">
                        برا الصلاحية المتسجلة، بإذن خاص سجّله الفريق.
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}

function Form({ entry: p, close }: { entry: Entry; close: () => void }) {
  const save = useCommand(close);
  const [invalid, setInvalid] = useState<string | null>(null);
  const a = p.access;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const body = {
      personName: data.get('personName'),
      personPhone: data.get('personPhone'),
      days: data.getAll('days').map(Number),
      from: data.get('from'),
      to: data.get('to'),
      expiresOn: data.get('expiresOn'),
    };
    const checked = siteAccessRequest.safeParse(body);
    const wrong = !checked.success
      ? checked.error.issues[0]!.message
      : checked.data.expiresOn < cairoDayOf(new Date())
        ? FIELD_MESSAGES.DATE_PAST
        : null;
    setInvalid(wrong);
    if (wrong) return;
    // The number goes as typed: the server reads it the same way.
    save.mutate({
      method: 'PUT',
      path: `/owner/properties/${p.propertyId}/site-access`,
      body,
    });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      <TextField label="اسم المسؤول" name="personName" defaultValue={a?.personName ?? ''} />
      <TextField
        label="رقم موبايله"
        hint="فريق مدار بس اللي بيشوفه، عشان يرتب معاه المعاينة."
        name="personPhone"
        inputMode="tel"
        dir="ltr"
        defaultValue={a?.personPhone?.replace('+20', '0') ?? ''}
      />
      <fieldset>
        <legend className="font-medium">الأيام</legend>
        <div className="grid grid-cols-2 gap-x-3 sm:grid-cols-4">
          {DAYS.map((label, i) => (
            <Checkbox
              key={label}
              label={label}
              name="days"
              value={i}
              defaultChecked={a?.days.includes(i) ?? false}
            />
          ))}
        </div>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="من الساعة" type="time" name="from" defaultValue={a?.from ?? ''} />
        <TextField label="لحد الساعة" type="time" name="to" defaultValue={a?.to ?? ''} />
      </div>
      <TextField
        label="تنتهي يوم"
        type="date"
        name="expiresOn"
        min={cairoDayOf(new Date())}
        defaultValue={a?.expiresOn ?? ''}
      />
      {invalid && <Notice tone="danger" title={invalid} />}
      {save.error && <Notice tone="danger" title={message(save.error)} />}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" variant="primary" loading={save.isPending}>
          احفظ
        </Button>
        <Button size="sm" onClick={close}>
          إلغاء
        </Button>
      </div>
    </form>
  );
}
