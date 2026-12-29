'use client';
import { staffList, type StaffRole } from '@madar/contracts';
import {
  ActionLink,
  ActionList,
  Columns,
  EmptyState,
  ErrorState,
  formatDate,
  KeyValues,
  Loading,
  Ltr,
  PageBody,
  PageHeader,
  Panel,
  Skeleton,
  useLang,
} from '@madar/ui';
import { useQuery } from '@tanstack/react-query';
import { Clock, ShieldAlert, UserSearch } from 'lucide-react';
import Link from 'next/link';
import { useFailureText, useWords } from '../i18n/words';
import { api, ApiFailure } from '../lib/api';
import { useMe } from './staff-shell';
import { emptyRoles, firstName, localPhone, useAreas, usePlaces, useRoleNames } from './staff-view';

/** The daily work blocks arrive with their modules in Phase 2. Until then, only real data shows. */
export function StaffHome() {
  const me = useMe();
  const words = useWords();
  const lang = useLang();
  const areas = useAreas();
  const places = usePlaces(areas);
  const own = areas.filter((a) => me.areas.includes(a.code));
  return (
    <PageBody>
      <PageHeader
        title={words.home.hello(firstName(me.name ?? ''))}
        description={formatDate(new Date(), lang, 'day')}
      />
      <Columns>
        <Panel title={words.home.waiting} flush>
          {'staff.manage' in me.permissions ? (
            <WaitingForYou />
          ) : (
            <EmptyState title={words.home.nothing}>{words.home.nothingYet}</EmptyState>
          )}
        </Panel>
        <Panel title={words.home.yourWork}>
          <ul className="flex flex-col gap-3 pb-3">
            {me.roles.map((r) => (
              <li key={r}>
                <p className="font-medium">{words.roles[r as StaffRole] ?? r}</p>
                <p className="text-caption text-muted">{words.duties[r as StaffRole]}</p>
              </li>
            ))}
          </ul>
          <div className="border-t border-line pt-1">
            <KeyValues
              items={[
                { label: words.staff.areas, value: places(me.roles, own) },
                { label: words.staff.phone, value: <Ltr>{localPhone(me.phone)}</Ltr> },
              ]}
            />
          </div>
        </Panel>
      </Columns>
    </PageBody>
  );
}

const SHOWN = 4;

function WaitingForYou() {
  const words = useWords();
  const roleNames = useRoleNames();
  const failureText = useFailureText();
  const query = useQuery({ queryKey: ['staff'], queryFn: () => api('GET', '/staff', staffList) });
  if (query.error instanceof ApiFailure) {
    return (
      <ErrorState
        message={failureText(query.error)}
        requestId={query.error.requestId}
        onRetry={() => void query.refetch()}
      />
    );
  }
  if (!query.data) {
    return (
      <Loading className="flex flex-col gap-3 px-4.5 pt-1 pb-4.5">
        <Skeleton className="h-11" />
        <Skeleton className="h-11" />
      </Loading>
    );
  }

  const active = query.data.staff.filter((s) => s.active);
  const waiting = active.filter((s) => !s.hasLoggedIn);
  const alone = active.filter((s) => s.roles.includes('executive')).length === 1;
  const vacant = emptyRoles(active);
  if (!alone && waiting.length === 0 && vacant.length === 0) {
    return <EmptyState title={words.home.nothing} />;
  }
  return (
    <ActionList>
      {alone && (
        <li>
          <ActionLink
            as={Link}
            href="/staff"
            icon={ShieldAlert}
            danger
            title={words.home.addExecutive}
            text={words.home.addExecutiveWhy}
          />
        </li>
      )}
      {/* "One more" would take the same room as that one. */}
      {waiting.slice(0, waiting.length === SHOWN + 1 ? SHOWN + 1 : SHOWN).map((s) => (
        <li key={s.id}>
          <ActionLink
            as={Link}
            href={`/staff?person=${s.id}`}
            icon={Clock}
            title={words.home.notIn(s.name)}
            text={words.home.notInWhy(localPhone(s.phone))}
          />
        </li>
      ))}
      {waiting.length > SHOWN + 1 && (
        <li>
          <ActionLink
            as={Link}
            href="/staff"
            icon={Clock}
            title={words.home.moreNotIn(waiting.length - SHOWN)}
            text={words.home.moreNotInWhy}
          />
        </li>
      )}
      {vacant.length > 0 && (
        <li>
          <ActionLink
            as={Link}
            href="/staff"
            icon={UserSearch}
            title={words.home.emptyRoles}
            text={roleNames(vacant)}
          />
        </li>
      )}
    </ActionList>
  );
}
