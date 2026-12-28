'use client';
import { STAFF_ROLES, staffList, type StaffMember } from '@madar/contracts';
import {
  AreaStreet,
  BadgeMark,
  Button,
  cn,
  DateText,
  ErrorState,
  Ltr,
  Notice,
  PageBody,
  PageSky,
  PermissionState,
  sceneOf,
  Skeleton,
  StatusTag,
  type Stretch,
  TextField,
  Toast,
} from '@madar/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, UserPlus } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { type ReactNode, useCallback, useState } from 'react';
import { api, ApiFailure } from '../lib/api';
import { ROLE_DUTIES, ROLE_LABELS } from './staff-nav';
import { AddStaff, StaffRecord } from './staff-record';
import { useMe } from './staff-shell';
import {
  type Area,
  emptyRoles,
  firstName,
  localPhone,
  placesOf,
  roleNames,
  stateOf,
  useAreas,
} from './staff-view';

export function StaffDirectory() {
  if (!('staff.manage' in useMe().permissions)) {
    return (
      <PageBody>
        <PermissionState who="الإدارة العليا" />
      </PageBody>
    );
  }
  return <Directory />;
}

function Directory() {
  const query = useQuery({ queryKey: ['staff'], queryFn: () => api('GET', '/staff', staffList) });
  const areas = useAreas();
  const [adding, setAdding] = useState(false);
  // The home page links straight to one person.
  const asked = useSearchParams().get('person');
  const [openId, setOpenId] = useState(asked);
  const [message, setMessage] = useState<string | null>(null);
  const clear = useCallback(() => setMessage(null), []);
  const client = useQueryClient();

  const finish = (text: string) => {
    setMessage(text);
    setAdding(false);
    setOpenId(null);
    return client.invalidateQueries({ queryKey: ['staff'] });
  };
  const staff = query.data?.staff ?? [];
  const selected = staff.find((s) => s.id === openId);

  return (
    <>
      <StaffPage
        staff={query.data?.staff}
        areas={areas}
        onOpen={setOpenId}
        actions={
          <Button variant="next" onClick={() => setAdding(true)}>
            <UserPlus aria-hidden />
            ضيف موظف
          </Button>
        }
        notice={
          query.error instanceof ApiFailure && (
            <ErrorState
              message={query.error.message}
              requestId={query.error.requestId}
              onRetry={() => void query.refetch()}
            />
          )
        }
        failed={query.isError}
      />
      <AddStaff open={adding} onOpenChange={setAdding} onDone={finish} areas={areas} />
      <StaffRecord
        member={selected}
        onClose={() => setOpenId(null)}
        onDone={finish}
        onStale={query.refetch}
        areas={areas}
      />
      <Toast message={message} onClose={clear} />
    </>
  );
}

const OFFICE = 'office';
const SEARCH_FROM = 9;

/** The page without its data loading, so that the design page can show it with a full team. */
export function StaffPage({
  staff,
  areas,
  actions,
  notice,
  failed = false,
  onOpen,
}: {
  /** Undefined while loading. */
  staff: StaffMember[] | undefined;
  areas: Area[];
  actions: ReactNode;
  notice?: ReactNode;
  failed?: boolean;
  onOpen: (id: string) => void;
}) {
  const [place, setPlace] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const active = (staff ?? []).filter((s) => s.active);
  const former = (staff ?? []).filter((s) => !s.active);
  const isAt = (s: StaffMember, id: string) =>
    id === OFFICE ? s.areas.length === 0 : s.areas.some((a) => a.id === id);
  const peopleAt = (id: string) => active.filter((s) => isAt(s, id)).map((s) => firstName(s.name));
  const street: Stretch[] = [
    { id: OFFICE, name: 'المكتب', scene: 'office', people: peopleAt(OFFICE) },
    ...areas.map((a) => ({
      id: a.id,
      name: a.nameAr,
      scene: sceneOf(a),
      people: peopleAt(a.id),
    })),
  ];
  const wanted = search.trim();
  const shown = active.filter(
    (s) =>
      (place === null || isAt(s, place)) &&
      (wanted === '' || s.name.includes(wanted) || localPhone(s.phone).includes(wanted)),
  );
  const placeName = street.find((s) => s.id === place)?.name;

  return (
    <>
      <PageSky
        title="الموظفين"
        description="مين شغال فين، ومين شايل إيه."
        actions={!failed && actions}
      >
        {!failed && (
          <AreaStreet
            label="المناطق ومين ماسكها"
            stretches={street}
            selected={place}
            onSelect={setPlace}
          />
        )}
      </PageSky>
      <PageBody>
        {notice && <div className="pb-8">{notice}</div>}
        {!staff ? (
          !failed && (
            <div role="status" aria-label="جاري التحميل" className="flex flex-col gap-4">
              {[1, 2, 3].map((n) => (
                <Skeleton key={n} className="h-16" />
              ))}
            </div>
          )
        ) : (
          <div className="grid gap-x-14 gap-y-12 xl:grid-cols-[minmax(0,1fr)_19rem]">
            <div className="flex min-w-0 flex-col gap-12">
              <section>
                <div className="flex flex-wrap items-end justify-between gap-4 pb-3">
                  <h2 className="text-h1 font-bold">
                    {placeName ?? 'شغالين دلوقتي'}{' '}
                    <span className="tabular font-normal text-muted">{shown.length}</span>
                  </h2>
                  {place !== null && (
                    <Button variant="quiet" onClick={() => setPlace(null)}>
                      كل الموظفين
                    </Button>
                  )}
                </div>
                {active.length >= SEARCH_FROM && (
                  <div className="pb-4 sm:max-w-xs">
                    <TextField
                      type="search"
                      label="دوّر بالاسم أو الرقم"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                )}
                {shown.length > 0 ? (
                  <People caption="الموظفين الشغالين" people={shown} onOpen={onOpen} />
                ) : (
                  <p className="border-t border-control py-6 text-muted">
                    {wanted ? 'مفيش حد بالاسم أو الرقم ده.' : 'لسه محدش ماسك المنطقة دي.'}
                  </p>
                )}
                {active.length === 1 && (
                  <div className="pt-8">
                    <Notice tone="warning" title="مفيش حد غيرك من الإدارة العليا">
                      ضيف حد تاني الأول. لو موبايلك ضاع، محدش غيره يقدر يرجّعلك الدخول.
                    </Notice>
                  </div>
                )}
              </section>
              {former.length > 0 && (
                <section>
                  <h2 className="pb-3 text-h1 font-bold">
                    موقوفين <span className="tabular font-normal text-muted">{former.length}</span>
                  </h2>
                  <People caption="الموظفين الموقوفين" people={former} onOpen={onOpen} />
                </section>
              )}
            </div>
            <RoleBoard active={active} onOpen={onOpen} />
          </div>
        )}
      </PageBody>
    </>
  );
}

const ROW =
  'grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_10.5rem]';

/* eslint-disable jsx-a11y/no-redundant-roles, jsx-a11y/no-interactive-element-to-noninteractive-role --
   the rows are laid out as grids, which removes the built-in table roles in some browsers */
/** One person per row, and the whole row opens their record. */
function People({
  caption,
  people,
  onOpen,
}: {
  caption: string;
  people: StaffMember[];
  onOpen: (id: string) => void;
}) {
  return (
    <table role="table" className="block w-full">
      <caption className="sr-only">{caption}</caption>
      <thead role="rowgroup" className="block border-b border-control max-md:sr-only">
        <tr role="row" className={cn(ROW, 'pb-2 text-caption text-muted')}>
          <th role="columnheader" scope="col" className="ps-14 text-start font-normal">
            الاسم
          </th>
          <th role="columnheader" scope="col" className="text-start font-normal">
            الدور والمنطقة
          </th>
          <th role="columnheader" scope="col" className="text-start font-normal">
            رقم الشغل
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup" className="stagger block max-md:border-t max-md:border-control">
        {people.map((s) => {
          const state = stateOf(s);
          return (
            <tr
              key={s.id}
              role="row"
              className={cn(
                ROW,
                'group relative items-center border-b border-line py-3.5 transition-colors duration-[120ms] hover:bg-sunken',
              )}
            >
              <td role="cell" className="flex min-w-0 items-center gap-4 max-md:row-span-2">
                <BadgeMark name={s.name} state={state} />
                <div className="min-w-0">
                  {/* The button covers its whole row. */}
                  <button
                    type="button"
                    onClick={() => onOpen(s.id)}
                    className="block max-w-full truncate text-start text-h2 leading-snug font-bold outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus"
                  >
                    <span className="sr-only">افتح ملف </span>
                    {s.name}
                  </button>
                  <span className="block text-caption text-muted max-md:hidden">
                    <Ltr>{s.refNo}</Ltr>
                  </span>
                  <span className="block text-table md:hidden">
                    {roleNames(s.roles).join('، ')}
                  </span>
                </div>
              </td>
              <td role="cell" className="min-w-0 max-md:hidden">
                <span className="block font-semibold">{roleNames(s.roles).join('، ')}</span>
                <span className="block text-table text-muted">
                  {placesOf(
                    s.roles,
                    s.areas.map((a) => a.nameAr),
                  )}
                </span>
              </td>
              <td role="cell" className="pe-8 text-table max-md:pe-6">
                <span className="block max-md:text-end">
                  <Ltr>{localPhone(s.phone)}</Ltr>
                </span>
                {s.isSelf ? (
                  <span className="text-muted">ده حسابك</span>
                ) : state === 'waiting' ? (
                  <StatusTag tone="info">مستني يدخل</StatusTag>
                ) : (
                  s.deactivatedAt && (
                    <span className="text-muted">
                      من <DateText value={s.deactivatedAt} />
                    </span>
                  )
                )}
                <ChevronLeft
                  aria-hidden
                  className="pointer-events-none absolute inset-y-0 end-1 my-auto size-5 text-control transition-transform duration-[180ms] group-hover:-translate-x-1 group-hover:text-action"
                />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
/* eslint-enable jsx-a11y/no-redundant-roles, jsx-a11y/no-interactive-element-to-noninteractive-role */

/** Every role in the company and who holds it, so that a role nobody holds is easy to see. */
function RoleBoard({ active, onOpen }: { active: StaffMember[]; onOpen: (id: string) => void }) {
  const vacant = emptyRoles(active);
  return (
    <section>
      <h2 className="pb-3 text-h1 font-bold">الأدوار</h2>
      <ul className="stagger border-t border-control">
        {STAFF_ROLES.map((role) => {
          const holders = active.filter((s) => s.roles.includes(role));
          return (
            <li key={role} className="border-b border-line py-3">
              <div className="flex items-baseline justify-between gap-4">
                <h3 className={cn('text-h3 font-bold', vacant.includes(role) && 'text-muted')}>
                  {ROLE_LABELS[role]}
                </h3>
                <p className="flex flex-wrap justify-end gap-x-3">
                  {holders.length === 0 && 'لسه محدش'}
                  {holders.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onOpen(s.id)}
                      className="font-semibold text-info underline decoration-line underline-offset-4 hover:decoration-current"
                    >
                      {firstName(s.name)}
                    </button>
                  ))}
                </p>
              </div>
              <p className="text-caption text-muted">{ROLE_DUTIES[role]}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
