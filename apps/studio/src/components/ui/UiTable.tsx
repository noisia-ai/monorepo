"use client";

import {UiScrollArea} from "./UiScrollArea";
import type { ReactNode } from "react";
import { UiChipRow } from "./UiTag";
import { UiButton } from "./UiButton";

type Column = { label: string; numeric?: boolean; order?: "ascending" | "descending"; sort?: () => void };
type Row = { key: string; cells: ReactNode[]; tags?: ReactNode; onOpen?: () => void; onRowClick?:()=>void; selected?: boolean };

/** One DOM for both widths, with an accessible opener and a full-row pointer target. */
export function UiTable({ caption, label, columns, rows, state }: {
  caption?: ReactNode; label?: string; columns: Column[]; rows: Row[]; state?: ReactNode;
}) {
  if (!columns.length || columns.length > 7 || rows.some(row => row.cells.length !== columns.length))
    throw Error("Invalid Studio table shape");
  return <UiScrollArea axis="x"><table className="ui-table" role="table" aria-label={label}>
    {caption ? <caption>{caption}</caption> : null}
    <thead role="rowgroup"><tr role="row">{columns.map((col, index) =>
      <th role="columnheader" key={index} scope="col" aria-sort={col.order} data-numeric={col.numeric}>
        {col.sort ? <UiButton variant="quiet" onClick={col.sort}>{col.label}
          {col.order ? <span aria-hidden>{col.order === "ascending" ? "↑" : "↓"}</span> : null}
        </UiButton> : col.label}
      </th>)}</tr></thead>
    <tbody role="rowgroup">{state ? <tr role="row"><td role="cell" colSpan={columns.length}>{state}</td></tr>
      : rows.map(row => <tr key={row.key} className="ui-table__row" role="row" data-selected={row.selected}
          data-opens={!!(row.onOpen||row.onRowClick)} onClick={event => {
            if (!(event.target as Element).closest("button, a, label, input, [role=checkbox]")) {
              event.currentTarget.querySelector<HTMLButtonElement>("th button")?.focus({ preventScroll: true });
              (row.onOpen??row.onRowClick)?.();
            }
          }}>
          <th role="rowheader" scope="row">{row.onOpen ?
            <UiChipRow><UiButton variant="quiet" expanded={!!row.selected} onClick={row.onOpen}>{row.cells[0]}</UiButton>
              {row.tags}</UiChipRow> : row.cells[0]}</th>
          {row.cells.slice(1).map((cell, i) => <td key={i} role="cell" data-numeric={columns[i + 1]!.numeric}>
            <span className="ui-table__label" aria-hidden>{columns[i + 1]!.label}</span>
            <div>{cell}</div>
          </td>)}
        </tr>)}</tbody>
  </table></UiScrollArea>;
}


/** Wide comparisons keep their row and column headers, even on a phone. */
export function MatrixTable({children,records}:{children:ReactNode;records?:boolean}){
  return <UiScrollArea axis="x"><table className="ui-matrix" data-records={records||undefined}>{children}</table></UiScrollArea>;
}
