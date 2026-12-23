"use client";

import {UiScrollArea} from "./UiScrollArea";
import type { ReactNode } from "react";
import { UiChipRow } from "./UiTag";
import { UiSkeleton } from "./UiEmpty";
import { UiButton, UiLinkButton } from "./UiButton";

type Column = { label: string; summary?: boolean; flexible?: boolean; detail?: boolean; numeric?: boolean; order?: "ascending" | "descending"; sort?: () => void };
type Row = { key: string; href?: string; mobileSummary?: string; continuation?: boolean; cells: ReactNode[]; tags?: ReactNode; onOpen?: () => void; onRowClick?:()=>void; selected?: boolean };

/** One DOM for both widths, with an accessible opener and a full-row pointer target. */
export function UiTable({ caption, label, columns, rows, state, compact=false }: {
  compact?:boolean; caption?: ReactNode; label?: string; columns: Column[]; rows: Row[]; state?: ReactNode;
}) {
  if (!columns.length || columns.length > 7 || rows.some(row => row.cells.length !== columns.length))
    throw Error("Invalid Studio table shape");
  return <UiScrollArea axis={compact ? "both" : "x"}
    className={compact ? "ui-compact-table" : rows.length > 10 ? "ui-table-directory" : undefined}><table className="ui-table" role="table" aria-label={label}>
    {caption ? <caption>{caption}</caption> : null}
    <thead role="rowgroup"><tr role="row">{columns.map((col, index) =>
      <th role="columnheader" key={index} scope="col" aria-sort={col.order} data-numeric={col.numeric}>
        <div>{col.sort ? <UiButton variant="quiet" onClick={col.sort}>{col.label}
          {col.order ? <span aria-hidden>{col.order === "ascending" ? "↑" : "↓"}</span> : null}
        </UiButton> : col.label}</div>
      </th>)}</tr></thead>
    <tbody role="rowgroup">{state ? <tr role="row"><td role="cell" colSpan={columns.length}>{state}</td></tr>
      : rows.map(row => <tr key={row.key} className="ui-table__row" role="row" data-selected={row.selected} data-continuation={row.continuation || undefined}
          data-linked={row.href ? true : undefined} data-summary={row.href && row.mobileSummary ? true : undefined} data-opens={!!(row.onOpen||row.onRowClick)} onClick={event => {
            if (!(event.target as Element).closest("button, a, label, input, [role=checkbox]")) {
              event.currentTarget.querySelector<HTMLButtonElement>("th button")?.focus({ preventScroll: true });
              (row.onOpen??row.onRowClick)?.();
            }
          }}>
          <th role="rowheader" scope="row">{row.href ?
            <UiLinkButton variant="quiet" href={row.href} iconAfter="arrow-right">
              <span>{row.cells[0]}{row.mobileSummary && <span className="ui-table__summary">{row.mobileSummary}</span>}</span>
            </UiLinkButton> : row.onOpen ?
            <UiChipRow><UiButton variant="quiet" expanded={!!row.selected} onClick={row.onOpen}>{row.cells[0]}</UiButton>
              {row.tags}</UiChipRow> : row.cells[0]}</th>
          {row.cells.slice(1).map((cell, i) => <td key={i} role="cell" data-numeric={columns[i + 1]!.numeric}
            data-summary={columns[i + 1]!.summary || undefined}
            data-flexible={columns[i + 1]!.flexible || undefined}
            data-detail={(!!row.onOpen && columns[i + 1]!.detail) || undefined}>
            <span className="ui-table__label" aria-hidden>{columns[i + 1]!.label}</span>
            <div>{cell}</div>
          </td>)}
        </tr>)}</tbody>
  </table></UiScrollArea>;
}


/** Metadata stays compact while retaining the complete label on hover. */
export function UiTableText({value}: {value?:string|null}) {
  return value ? <span className="ui-table__text" title={value}>{value}</span> : <>—</>;
}

/** Wide comparisons keep their row and column headers, even on a phone. */
export function MatrixTable({children,records}:{children:ReactNode;records?:boolean}){
  return <UiScrollArea axis="x"><table className="ui-matrix" data-records={records||undefined}>{children}</table></UiScrollArea>;
}

/** Keep the real column headers and responsive row geometry on the first read. */
export function UiPendingTable({ labels, label, matrix }: {
  labels: string[]; label: string; matrix?: boolean;
}) {
  const rows = Array.from({ length: 8 }, (_, index) => ({
    key: String(index),
    cells: labels.map((_, column) => <UiSkeleton key={column} lines={column === 0 ? 2 : 1} />),
  }));
  if (!matrix) return <UiTable label={label} columns={labels.map(label => ({ label }))} rows={rows} />;
  return <MatrixTable records>
    <caption>{label}</caption>
    <thead><tr>{labels.map((text, i) => <th key={i} scope="col">{text}</th>)}</tr></thead>
    <tbody aria-hidden="true">{rows.map(row => <tr key={row.key}>
      {row.cells.map((cell, i) => <td key={i}>{cell}</td>)}
    </tr>)}</tbody>
  </MatrixTable>;
}

/** Keep long text readable and its preview in sight while scrolling a wide list. */
export function UiReadingList({children, preview, stack}: {children: ReactNode; preview?: ReactNode; stack?:boolean}) {
  if (stack && !preview) return <>{children}</>;
  return <div className="ui-reading-list" data-stack={stack}>
    <div>{children}</div>
    {preview && <aside>{preview}</aside>}
  </div>;
}
