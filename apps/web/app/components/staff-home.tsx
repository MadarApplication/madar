'use client';
import { staffList } from '@madar/contracts';
import {
  ActionLink,
  ActionList,
  cn,
  ErrorState,
  Ltr,
  PageBody,
  SKY,
  Skeleton,
  StaffBadge,
  StreetDrawing,
} from '@madar/ui';
import { useQuery } from '@tanstack/react-query';
import { Clock, ShieldAlert, UserSearch } from 'lucide-react';
import Link from 'next/link';
import { api, ApiFailure } from '../lib/api';
import { ROLE_DUTIES, ROLE_LABELS } from './staff-nav';
import { useMe } from './staff-shell';
import {
  emptyRoles,
  firstName,
  localPhone,
  placesOf,
  roleNames,
  scenesOf,
  useAreas,
} from './staff-view';

const today = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'Africa/Cairo',
});

/** The daily work blocks arrive with their modules in Phase 2. Until then, only real data shows. */
export function StaffHome() {
  const me = useMe();
  const areas = useAreas();
  const own = areas.filter((a) => me.areas.includes(a.code));
  const places = placesOf(
    me.roles,
    own.map((a) => a.nameAr),
  );
  const manages = 'staff.manage' in me.permissions;
  return (
    <>
      <div className={cn(SKY, 'relative overflow-hidden')}>
        <StreetDrawing
          measured={false}
          shop={false}
          over="sky"
          className="absolute inset-x-0 bottom-0 h-56 w-full max-md:hidden"
        />
        <div className="relative mx-auto flex w-full max-w-7xl flex-wrap justify-between gap-x-8 px-4 md:min-h-96 md:px-8">
          <div className="py-6 md:py-10">
            <h1 className="text-title font-bold text-action">أهلًا يا {firstName(me.name ?? '')}</h1>
            <p className="text-h3">{today.format(new Date())}</p>
          </div>
          <div className="w-full max-w-[22rem] pb-8 max-md:mx-auto">
            <StaffBadge
              name={me.name ?? ''}
              roles={roleNames(me.roles)}
              places={places}
              scenes={scenesOf(
                own.map((a) => a.id),
                areas,
              )}
            />
          </div>
        </div>
      </div>
      <div className="h-3 bg-frame" />
      <PageBody>
        <div className="grid gap-x-14 gap-y-12 xl:grid-cols-[minmax(0,1fr)_19rem]">
          {manages ? <WaitingForYou /> : <NothingYet />}
          <section>
            <h2 className="pb-3 text-h1 font-bold">شغلك</h2>
            <dl className="stagger border-t border-control">
              {me.roles.map((r) => (
                <div key={r} className="border-b border-line py-3">
                  <dt className="text-h3 font-bold">{ROLE_LABELS[r] ?? r}</dt>
                  <dd className="text-table text-muted">
                    {ROLE_DUTIES[r as keyof typeof ROLE_DUTIES]}
                  </dd>
                </div>
              ))}
              <div className="flex justify-between gap-4 border-b border-line py-3">
                <dt className="text-muted">المناطق</dt>
                <dd className="text-end font-semibold">{places}</dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-line py-3">
                <dt className="text-muted">رقم الشغل</dt>
                <dd className="font-semibold">
                  <Ltr>{localPhone(me.phone)}</Ltr>
                </dd>
              </div>
            </dl>
          </section>
        </div>
      </PageBody>
    </>
  );
}

function NothingYet() {
  return (
    <section>
      <h2 className="pb-3 text-h1 font-bold">مستني منك</h2>
      <p className="max-w-prose border-t border-control pt-4 text-h3">
        مفيش حاجة دلوقتي. شاشات شغلك اليومي لسه بتتبني، وأول ما واحدة تخلص هتلاقي المطلوب منك هنا.
      </p>
    </section>
  );
}

const SHOWN = 4;

function WaitingForYou() {
  const query = useQuery({ queryKey: ['staff'], queryFn: () => api('GET', '/staff', staffList) });
  const active = query.data?.staff.filter((s) => s.active) ?? [];
  const waiting = active.filter((s) => !s.hasLoggedIn);
  const alone = active.filter((s) => s.roles.includes('executive')).length === 1;
  const vacant = emptyRoles(active);
  return (
    <section>
      <h2 className="pb-3 text-h1 font-bold">مستني منك</h2>
      {query.error instanceof ApiFailure ? (
        <ErrorState
          message={query.error.message}
          requestId={query.error.requestId}
          onRetry={() => void query.refetch()}
        />
      ) : !query.data ? (
        <div role="status" aria-label="جاري التحميل" className="flex flex-col gap-4">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      ) : !alone && waiting.length === 0 && vacant.length === 0 ? (
        <p className="border-t border-control pt-4 text-h3">مفيش حاجة دلوقتي.</p>
      ) : (
        <ActionList>
          {alone && (
            <li>
              <ActionLink
                as={Link}
                href="/staff"
                icon={ShieldAlert}
                danger
                title="ضيف حد تاني من الإدارة العليا"
                text="لو موبايلك ضاع، محدش غيره يقدر يرجّعلك الدخول."
              />
            </li>
          )}
          {waiting.slice(0, waiting.length === SHOWN + 1 ? SHOWN + 1 : SHOWN).map((s) => (
            <li key={s.id}>
              <ActionLink
                as={Link}
                href={`/staff?person=${s.id}`}
                icon={Clock}
                title={`${s.name} لسه مادخلش`}
                text={`يدخل برقم الشغل ${localPhone(s.phone)}، ويسجّل تطبيق المصادقة.`}
              />
            </li>
          ))}
          {waiting.length > SHOWN + 1 && (
            <li>
              <ActionLink
                as={Link}
                href="/staff"
                icon={Clock}
                title={`و${waiting.length - SHOWN} كمان لسه مادخلوش`}
                text="شوف الباقي في صفحة الموظفين."
              />
            </li>
          )}
          {vacant.length > 0 && (
            <li>
              <ActionLink
                as={Link}
                href="/staff"
                icon={UserSearch}
                title="أدوار لسه محدش شايلها"
                text={roleNames(vacant).join('، ')}
              />
            </li>
          )}
        </ActionList>
      )}
    </section>
  );
}
