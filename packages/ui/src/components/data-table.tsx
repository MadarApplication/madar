/* eslint-disable jsx-a11y/no-redundant-roles, jsx-a11y/no-interactive-element-to-noninteractive-role --
   on phones these elements use `display: block`, which removes their built-in roles in some browsers */
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface Column<Row> {
  key: string;
  header: string;
  cell: (row: Row) => ReactNode;
  /** Amounts and counts line up at the end of the column. */
  numeric?: boolean;
  /** Leaves the line out of a phone block when the row has nothing to say here. */
  hideOnPhone?: (row: Row) => boolean;
}

/** A table on wide screens. On phones each row becomes a labelled block, with the same markup. */
export function DataTable<Row>({
  caption,
  columns,
  rows,
  rowKey,
}: {
  caption: string;
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
}) {
  return (
    <table role="table" className="w-full border-collapse text-table max-md:block">
      <caption className="sr-only">{caption}</caption>
      <thead role="rowgroup" className="max-md:sr-only">
        <tr role="row" className="border-b border-control">
          {columns.map((c) => (
            <th
              key={c.key}
              role="columnheader"
              scope="col"
              className={cn(
                'px-3 py-2 font-semibold text-muted',
                c.numeric ? 'text-end' : 'text-start',
              )}
            >
              {c.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup" className="max-md:block">
        {rows.map((row) => (
          <tr
            key={rowKey(row)}
            role="row"
            className="border-b border-line hover:bg-canvas max-md:block max-md:py-3"
          >
            {columns.map((c) => (
              <td
                key={c.key}
                role="cell"
                className={cn(
                  'px-3 py-2.5 align-top max-md:flex max-md:items-baseline max-md:justify-between max-md:gap-4 max-md:px-0 max-md:py-1',
                  c.numeric && 'md:text-end',
                  c.hideOnPhone?.(row) && 'max-md:hidden',
                )}
              >
                <span aria-hidden className="shrink-0 text-muted md:hidden">
                  {c.header}
                </span>
                <div className="max-md:text-end">{c.cell(row)}</div>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
