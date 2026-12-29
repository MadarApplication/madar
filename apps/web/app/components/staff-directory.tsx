'use client';
import { AREA_ROLES, STAFF_ROLES, staffList, type StaffMember } from '@madar/contracts';
import {
  Avatar,
  Button,
  ClearFilters,
  type Column,
  ColumnsMenu,
  DataTable,
  DateText,
  EmptyState,
  ErrorState,
  FilterChip,
  Ltr,
  Notice,
  PageBody,
  PageHeader,
  Panel,
  PermissionState,
  SearchField,
  Segmented,
  SortMenu,
  StatusTag,
  Toolbar,
  useLang,
  useToast,
  WithPanel,
} from '@madar/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useAreaName, useFailureText, useWords } from '../i18n/words';
import { api, ApiFailure } from '../lib/api';
import { readList, sortAndPage, sortParam, useAddress } from '../lib/list-address';
import { usePreference } from '../lib/preference';
import { AddStaff, StaffRecord, StateTag } from './staff-record';
import { useMe } from './staff-shell';
import { type Area, localPhone, stateOf, useAreas, usePlaces, useRoleNames } from './staff-view';

export function StaffDirectory() {
  const words = useWords();
  if (!('staff.manage' in useMe().permissions)) {
    return (
      <PageBody>
        <Panel>
          <PermissionState who={words.roles.executive} />
        </Panel>
      </PageBody>
    );
  }
  return <Directory />;
}

function Directory() {
  const words = useWords();
  const failureText = useFailureText();
  const query = useQuery({ queryKey: ['staff'], queryFn: () => api('GET', '/staff', staffList) });
  const areas = useAreas();
  const [adding, setAdding] = useState(false);
  const toast = useToast();
  const client = useQueryClient();
  const finish = async (message: string) => {
    await client.invalidateQueries({ queryKey: ['staff'] });
    toast(message);
  };
  return (
    <>
      <StaffPage
        staff={query.data?.staff}
        areas={areas}
        actions={
          <Button variant="primary" onClick={() => setAdding(true)}>
            <UserPlus aria-hidden />
            {words.staff.add}
          </Button>
        }
        failure={
          query.error instanceof ApiFailure && (
            <ErrorState
              message={failureText(query.error)}
              requestId={query.error.requestId}
              onRetry={() => void query.refetch()}
            />
          )
        }
        onDone={finish}
        onStale={query.refetch}
      />
      <AddStaff open={adding} onOpenChange={setAdding} onDone={finish} areas={areas} />
    </>
  );
}

const PAGE_SIZE = 12;
/** People who work in no particular area: the office. */
const ALL_AREAS = 'all';

/** The page without its data loading, so that the design page can show it with a full team. */
export function StaffPage({
  staff,
  areas,
  actions,
  failure,
  onDone,
  onStale,
}: {
  /** Undefined while loading. */
  staff: StaffMember[] | undefined;
  areas: Area[];
  actions?: ReactNode;
  /** In place of the list when it could not be loaded. */
  failure?: ReactNode;
  onDone: (message: string) => Promise<unknown>;
  onStale: () => unknown;
}) {
  const words = useWords();
  const text = words.staff;
  const lang = useLang();
  const areaName = useAreaName();
  const roleNames = useRoleNames();
  const places = usePlaces(areas);
  const [params, change] = useAddress();
  const [hiddenColumns, hideColumns] = usePreference('staff-columns');
  const hidden = (hiddenColumns ?? '').split(',').filter(Boolean);

  const formerView = params.get('show') === 'former';
  const active = (staff ?? []).filter((s) => s.active);
  const former = (staff ?? []).filter((s) => !s.active);
  const list = readList(params, {
    sorts: formerView ? ['name', 'stopped'] : ['name', 'app'],
    filters: { role: STAFF_ROLES, area: [...areas.map((a) => a.code), ALL_AREAS] },
  });
  const { role = [], area = [] } = list.filters;
  const codeOf = new Map(areas.map((a) => [a.id, a.code]));
  const wanted = list.search.trim().toLowerCase();
  const matching = (formerView ? former : active).filter(
    (s) =>
      (role.length === 0 || s.roles.some((r) => role.includes(r))) &&
      (area.length === 0 ||
        (s.areas.length === 0
          ? area.includes(ALL_AREAS)
          : s.areas.some((a) => area.includes(codeOf.get(a.id) ?? '')))) &&
      (!wanted || s.name.toLowerCase().includes(wanted) || localPhone(s.phone).includes(wanted)),
  );
  const { rows, page } = sortAndPage(
    matching,
    list,
    (s, key) => (key === 'app' ? stateOf(s) : key === 'stopped' ? (s.deactivatedAt ?? '') : s.name),
    PAGE_SIZE,
    lang,
  );
  const selected = staff?.find((s) => s.id === params.get('person'));
  const filtered = wanted !== '' || role.length > 0 || area.length > 0;
  const clear = () => change({ q: null, role: null, area: null });

  const columns: Column<StaffMember>[] = [
    {
      key: 'name',
      header: text.person,
      sortable: true,
      cell: (s) => (
        <span className="flex items-center gap-2.5">
          <Avatar name={s.name} />
          <span className="min-w-0">
            <span className="block font-medium">{s.name}</span>
            <span className="block text-caption text-muted">
              <Ltr>{localPhone(s.phone)}</Ltr>
              {s.isSelf && `${words.join}${text.you}`}
            </span>
          </span>
        </span>
      ),
    },
    { key: 'roles', header: text.roles, cell: (s) => roleNames(s.roles) },
    {
      key: 'areas',
      header: text.areas,
      cell: (s) => (
        <span className={s.areas.length === 0 ? 'text-muted' : undefined}>
          {places(s.roles, s.areas)}
        </span>
      ),
    },
    formerView
      ? {
          key: 'stopped',
          header: text.stopped,
          sortable: true,
          cell: (s) => s.deactivatedAt && <DateText value={s.deactivatedAt} />,
        }
      : {
          key: 'app',
          header: text.app,
          sortable: true,
          phone: 'side',
          cell: (s) => <StateTag member={s} />,
        },
  ];
  const shown = columns.filter((c, i) => i === 0 || !hidden.includes(c.key));
  const onSort = (sort: typeof list.sort) => change({ sort: sortParam(sort) });

  return (
    <PageBody>
      <PageHeader title={text.title} description={text.about} actions={!failure && actions} />
      {failure ? (
        <Panel>{failure}</Panel>
      ) : (
        <div className="flex flex-col gap-4">
          {active.length === 1 && (
            <Notice tone="warning" title={text.aloneTitle}>
              {text.aloneText}
            </Notice>
          )}
          <div>
            <Toolbar
              end={
                <>
                  <SortMenu columns={shown} sort={list.sort} onSort={onSort} />
                  <ColumnsMenu
                    columns={columns}
                    hidden={hidden}
                    onChange={(next) => hideColumns(next.join())}
                  />
                </>
              }
            >
              {former.length > 0 && (
                <Segmented
                  label={text.show}
                  value={formerView ? 'former' : 'active'}
                  options={[
                    { value: 'active', label: text.active, count: active.length },
                    { value: 'former', label: text.former, count: former.length },
                  ]}
                  onChange={(show) => change({ show: show === 'former' ? show : null, sort: null })}
                />
              )}
              <SearchField
                label={text.search}
                value={list.search}
                onChange={(q) => change({ q })}
              />
              <FilterChip
                label={text.role}
                options={STAFF_ROLES.map((r) => ({ value: r, label: words.roles[r] }))}
                value={role}
                onChange={(next) => change({ role: next })}
              />
              <FilterChip
                label={text.area}
                options={[
                  ...areas.map((a) => ({ value: a.code, label: areaName(a) })),
                  { value: ALL_AREAS, label: text.allAreas },
                ]}
                value={area}
                onChange={(next) => change({ area: next })}
              />
              {filtered && <ClearFilters onClear={clear} />}
            </Toolbar>
            <WithPanel
              panel={
                <StaffRecord
                  member={selected}
                  areas={areas}
                  onClose={() => change({ person: null })}
                  onDone={onDone}
                  onStale={onStale}
                />
              }
            >
              <Panel flush>
                <DataTable
                  caption={formerView ? text.formerList : text.activeList}
                  columns={shown}
                  rows={staff && rows}
                  rowKey={(s) => s.id}
                  sort={list.sort}
                  onSort={onSort}
                  open={{
                    verb: text.open,
                    onOpen: (s) => change({ person: s.id }),
                    current: selected?.id ?? null,
                  }}
                  paging={{
                    page,
                    pageSize: PAGE_SIZE,
                    total: matching.length,
                    onPage: (next) => change({ page: String(next) }),
                  }}
                  empty={
                    filtered ? (
                      <EmptyState title={text.noMatch} action={<ClearFilters onClear={clear} />}>
                        {text.noMatchHint}
                      </EmptyState>
                    ) : (
                      <EmptyState title={text.noFormer} />
                    )
                  }
                />
              </Panel>
            </WithPanel>
          </div>
          {staff && areas.length > 0 && <Coverage active={active} areas={areas} />}
        </div>
      )}
    </PageBody>
  );
}

/** Who covers each area, so that one nobody covers is easy to see. */
function Coverage({ active, areas }: { active: StaffMember[]; areas: Area[] }) {
  const words = useWords();
  const areaName = useAreaName();
  return (
    <Panel title={words.staff.coverage} flush>
      <DataTable
        caption={words.staff.coverage}
        rows={areas}
        rowKey={(a) => a.id}
        columns={[
          {
            key: 'area',
            header: words.staff.area,
            cell: (a) => <span className="font-medium">{areaName(a)}</span>,
          },
          ...AREA_ROLES.map((role): Column<Area> => ({
            key: role,
            header: words.roles[role],
            cell: (a) => {
              const people = active.filter(
                (s) => s.roles.includes(role) && s.areas.some((own) => own.id === a.id),
              );
              if (people.length === 0)
                return <StatusTag tone="danger">{words.staff.nobody}</StatusTag>;
              return people.map((s) => s.name).join(words.join);
            },
          })),
        ]}
      />
    </Panel>
  );
}
