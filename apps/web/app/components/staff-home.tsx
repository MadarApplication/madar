'use client';
import { propertyPage, type PropertyRow, staffList, type StaffRole } from '@madar/contracts';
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
import { ClipboardCheck, Clock, PencilLine, ShieldAlert, UserSearch } from 'lucide-react';
import Link from 'next/link';
import { useFailureText, useWords } from '../i18n/words';
import { api, ApiFailure } from '../lib/api';
import { HOLDS_PROPERTIES, usePropertyNames } from './property-view';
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
          {'staff.manage' in me.permissions || HOLDS_PROPERTIES.some((p) => p in me.permissions) ? (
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
  const { permissions } = useMe();
  const manages = 'staff.manage' in permissions;
  const holds = HOLDS_PROPERTIES.some((p) => p in permissions);
  const staff = useQuery({
    queryKey: ['staff'],
    queryFn: () => api('GET', '/staff', staffList),
    enabled: manages,
  });
  const properties = useQuery({
    queryKey: ['properties', 'waiting'],
    queryFn: () => api('GET', `/properties?waiting=1&order=asc&size=${SHOWN}`, propertyPage),
    enabled: holds,
  });
  const failed = [staff, properties].find((q) => q.error instanceof ApiFailure);
  if (failed?.error instanceof ApiFailure) {
    return (
      <ErrorState
        message={failureText(failed.error)}
        requestId={failed.error.requestId}
        onRetry={() => void failed.refetch()}
      />
    );
  }
  if ((manages && !staff.data) || (holds && !properties.data)) {
    return (
      <Loading className="flex flex-col gap-3 px-4.5 pt-1 pb-4.5">
        <Skeleton className="h-11" />
        <Skeleton className="h-11" />
      </Loading>
    );
  }

  const reviews = properties.data ?? { properties: [], total: 0 };
  const active = (staff.data?.staff ?? []).filter((s) => s.active);
  const waiting = active.filter((s) => !s.hasLoggedIn);
  const alone = active.filter((s) => s.roles.includes('executive')).length === 1;
  const vacant = manages ? emptyRoles(active) : [];
  if (reviews.total === 0 && !alone && waiting.length === 0 && vacant.length === 0) {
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
      {reviews.properties.map((p) => (
        <li key={p.id}>
          <WaitingProperty property={p} />
        </li>
      ))}
      {reviews.total > reviews.properties.length && (
        <li>
          <ActionLink
            as={Link}
            href="/reviews"
            icon={ClipboardCheck}
            title={words.home.moreProperties(reviews.total - reviews.properties.length)}
            text={words.home.moreWhy}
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

/** Why it waits for this person: a review that is due, notes to answer, or a source to decide. */
function WaitingProperty({ property: p }: { property: PropertyRow }) {
  const { home, properties, join } = useWords();
  const { permissions } = useMe();
  const names = usePropertyNames();
  const reviews =
    (p.state === 'first_review' && 'property.review_first' in permissions) ||
    (p.state === 'second_review' && 'property.review_second' in permissions);
  const fixes = p.state === 'returned' && 'property.update' in permissions;
  return (
    <ActionLink
      as={Link}
      href={`/properties/${p.id}`}
      icon={fixes ? PencilLine : ClipboardCheck}
      title={(reviews ? home.review : fixes ? home.fix : home.source)(p.name)}
      text={
        reviews || fixes
          ? [properties.states[p.state], names.type(p.type), names.area(p)].join(join)
          : home.sourceWhy
      }
    />
  );
}
