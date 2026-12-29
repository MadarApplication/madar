'use client';
/* eslint-disable jsx-a11y/no-redundant-roles, jsx-a11y/no-interactive-element-to-noninteractive-role --
   on phones these elements are not laid out as a table, which removes their built-in roles in some browsers */
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import type { ElementType, ReactNode } from 'react';
import { cn } from '../lib/cn';
import { useUiText } from '../lib/lang';
import { Button } from './button';
import { Pagination } from './navigation';
import { Loading, Skeleton } from './states';

export interface Column<Row> {
  key: string;
  header: string;
  cell: (row: Row) => ReactNode;
  /** Amounts and counts line up at the end of the column. */
  numeric?: boolean;
  /** Only when whoever supplies the rows can really sort by it. */
  sortable?: boolean;
  /**
   * On a phone each row is a block: `lead` starts it, `side` stands across from that, `line` is a
   * label with its value, and `hidden` is left for the record itself.
   */
  phone?: 'lead' | 'side' | 'line' | 'hidden';
  /** Leaves a `line` out of the block when this row has nothing to say in it. */
  hideOnPhone?: (row: Row) => boolean;
}

export interface Sort {
  key: string;
  descending: boolean;
}

export interface Selection<Row> {
  ids: string[];
  onChange: (ids: string[]) => void;
  /** How a screen reader names one row. */
  name: (row: Row) => string;
  /** What can be done with them. Never money and never an approval. */
  actions: ReactNode;
}

const PHONE_CELL = {
  lead: 'max-md:order-1 max-md:min-w-0',
  side: 'max-md:order-2 max-md:justify-self-end max-md:text-end',
  line: 'max-md:order-3 max-md:col-span-2 max-md:flex max-md:items-baseline max-md:justify-between max-md:gap-4',
  hidden: 'max-md:hidden',
};

/**
 * It shows the rows it is given and reports what the reader asks for. Sorting, filtering and paging
 * are done by whoever has all the rows: the server, or the page when the whole list is small.
 */
export function DataTable<Row>({
  caption,
  columns,
  rows,
  rowKey,
  sort,
  onSort,
  paging,
  older,
  open,
  selection,
  empty,
}: {
  caption: string;
  columns: Column<Row>[];
  /** Undefined while loading. */
  rows: Row[] | undefined;
  rowKey: (row: Row) => string;
  sort?: Sort | null;
  onSort?: (sort: Sort) => void;
  paging?: { page: number; pageSize: number; total: number; onPage: (page: number) => void };
  /** For a list without an end, such as a log: more rows are added below instead of pages. */
  older?: { hasMore: boolean; loading: boolean; onMore: () => void };
  /** Makes the whole row open its record. */
  open?: {
    /** Read before the first cell, such as "open the record of". */
    verb: string;
    /** The row whose record is open now. */
    current?: string | null;
  } & (
    | { onOpen: (row: Row) => void }
    /** For a record with a page of its own. `as` takes the router's own link. */
    | { href: (row: Row) => string; as?: ElementType }
  );
  selection?: Selection<Row>;
  /** In place of the table when there are no rows. */
  empty?: ReactNode;
}) {
  const text = useUiText();
  if (!rows) {
    return (
      <Loading className="flex flex-col gap-4 p-4.5">
        {[1, 2, 3, 4, 5].map((n) => (
          <Skeleton key={n} className="h-9" />
        ))}
      </Loading>
    );
  }
  if (rows.length === 0 && empty) return empty;

  const ids = rows.map(rowKey);
  const chosen = selection?.ids ?? [];
  const chosenHere = ids.filter((id) => chosen.includes(id)).length;
  const hasControls = open !== undefined || selection !== undefined || onSort !== undefined;
  return (
    <div>
      {selection && chosen.length > 0 && (
        <div className="flex animate-enter flex-wrap items-center gap-2 border-b border-line bg-accent-tint px-3.5 py-2 text-accent-text max-md:hidden">
          <span role="status" className="font-medium">
            {text.selected(chosen.length)}
          </span>
          {selection.actions}
          <Button variant="quiet" size="sm" onClick={() => selection.onChange([])}>
            {text.clearSelection}
          </Button>
        </div>
      )}
      <div
        className="overflow-x-auto"
        // With nothing inside to press, the keyboard could not reach the part out of view.
        {...(!hasControls && { tabIndex: 0, role: 'region', 'aria-label': caption })}
      >
        <table role="table" className="w-full border-separate border-spacing-0 max-md:block">
          <caption className="sr-only">{caption}</caption>
          {/* Not only out of sight on phones: its sort buttons would still take the focus. */}
          <thead role="rowgroup" className="max-md:hidden">
            <tr role="row">
              {selection && (
                <th
                  role="columnheader"
                  scope="col"
                  className="w-11 border-b border-line ps-3.5 text-start"
                >
                  <input
                    type="checkbox"
                    className="check align-middle"
                    aria-label={text.selectAll}
                    checked={chosenHere === ids.length}
                    ref={(box) => {
                      if (box) box.indeterminate = chosenHere > 0 && chosenHere < ids.length;
                    }}
                    onChange={() =>
                      selection.onChange(
                        chosenHere === ids.length
                          ? chosen.filter((id) => !ids.includes(id))
                          : [...new Set([...chosen, ...ids])],
                      )
                    }
                  />
                </th>
              )}
              {columns.map((c) => (
                <HeaderCell key={c.key} column={c} sort={sort} onSort={onSort} />
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup" className="max-md:block">
            {rows.map((row) => {
              const id = rowKey(row);
              const current = open?.current === id;
              const cellEdge = cn(
                'border-b border-line transition-colors',
                current ? 'md:bg-selected' : open && 'md:group-hover:bg-canvas',
              );
              return (
                <tr
                  key={id}
                  role="row"
                  data-current={current || undefined}
                  className={cn(
                    'group relative max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:items-center max-md:gap-x-3 max-md:gap-y-1 max-md:border-b max-md:border-line max-md:px-4 max-md:py-3 last:max-md:border-b-0 md:last:*:border-b-0',
                    current && 'max-md:bg-selected',
                  )}
                >
                  {selection && (
                    <td role="cell" className={cn(cellEdge, 'ps-3.5 max-md:hidden')}>
                      <input
                        type="checkbox"
                        className="check relative z-1 align-middle"
                        aria-label={text.selectRow(selection.name(row))}
                        checked={chosen.includes(id)}
                        onChange={(e) =>
                          selection.onChange(
                            e.target.checked ? [...chosen, id] : chosen.filter((x) => x !== id),
                          )
                        }
                      />
                    </td>
                  )}
                  {columns.map((c, i) => {
                    const phone = c.phone ?? (i === 0 ? 'lead' : 'line');
                    return (
                      <td
                        key={c.key}
                        role="cell"
                        className={cn(
                          cellEdge,
                          'h-13 px-3.5 py-1.75 align-middle max-md:h-auto max-md:border-0 max-md:p-0',
                          c.numeric && 'md:text-end',
                          PHONE_CELL[phone],
                          c.hideOnPhone?.(row) && 'max-md:hidden',
                        )}
                      >
                        {phone === 'line' && (
                          <span className="shrink-0 text-caption text-muted md:hidden">
                            {c.header}
                          </span>
                        )}
                        {open && i === 0 ? (
                          <Opener open={open} row={row} id={id} current={current}>
                            {c.cell(row)}
                          </Opener>
                        ) : (
                          <div className={cn(phone === 'line' && 'max-md:text-end')}>
                            {c.cell(row)}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {paging && (
        <div className="border-t border-line">
          <Pagination {...paging} />
        </div>
      )}
      {older && (
        <div className="flex min-h-13 flex-wrap items-center justify-between gap-2 border-t border-line px-3.5 py-2">
          <p role="status" className="tabular text-caption text-muted">
            {text.shown(rows.length)}
          </p>
          {older.hasMore && (
            <Button size="sm" loading={older.loading} onClick={older.onMore}>
              {text.older}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** What opens the record: a button beside the list, or a link to its page. It covers its whole row. */
function Opener<Row>({
  open,
  row,
  id,
  current,
  children,
}: {
  open: NonNullable<Parameters<typeof DataTable<Row>>[0]['open']>;
  row: Row;
  id: string;
  current: boolean;
  children: ReactNode;
}) {
  const className =
    'block w-full text-start outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus';
  const content = (
    <>
      <span className="sr-only">{open.verb} </span>
      {children}
    </>
  );
  if ('href' in open) {
    const Link = open.as ?? 'a';
    return (
      <Link href={open.href(row)} className={className}>
        {content}
      </Link>
    );
  }
  return (
    <button
      type="button"
      data-row={id}
      aria-current={current || undefined}
      onClick={() => open.onOpen(row)}
      className={className}
    >
      {content}
    </button>
  );
}

function HeaderCell<Row>({
  column: c,
  sort,
  onSort,
}: {
  column: Column<Row>;
  sort: Sort | null | undefined;
  onSort: ((sort: Sort) => void) | undefined;
}) {
  const sorted = sort?.key === c.key;
  const Arrow = !sorted ? ChevronsUpDown : sort.descending ? ArrowDown : ArrowUp;
  return (
    <th
      role="columnheader"
      scope="col"
      aria-sort={sorted ? (sort.descending ? 'descending' : 'ascending') : undefined}
      className={cn(
        'h-10 border-b border-line px-3.5 text-caption font-medium whitespace-nowrap text-muted',
        c.numeric ? 'text-end' : 'text-start',
      )}
    >
      {c.sortable && onSort ? (
        <button
          type="button"
          onClick={() => onSort({ key: c.key, descending: sorted && !sort.descending })}
          className={cn(
            'inline-flex min-h-7 items-center gap-1 rounded-[4px] font-medium transition-colors hover:text-ink',
            sorted && 'text-ink',
          )}
        >
          {c.header}
          <Arrow aria-hidden className={cn('size-3.25', sorted ? 'text-accent' : 'text-icon')} />
        </button>
      ) : (
        c.header
      )}
    </th>
  );
}
