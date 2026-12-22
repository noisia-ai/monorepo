"use client";

import { useState, type ReactNode } from "react";

import { UiIcon } from "./UiIcon";

/** What a colour means, the same in the product, on the site and in a study. */
export type UiTone = "neutral" | "finding" | "barrier" | "positive" | "warning";

/**
 * A state, or where a value came from. With `evidence` (the quote or the address behind the value) it opens with a
 * tap and shows it underneath: a finger has no hover, so nothing is left in a tooltip.
 */
export function UiTag({ children, tone = "neutral", evidence }: { children: ReactNode; tone?: UiTone; evidence?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const look = `ui-tag${tone === "neutral" ? "" : ` ui-tag--${tone}`}`;
  if (!evidence) return <span className={look}>{children}</span>;
  // Only a verbatim needs browser quotation marks. Source cards contain
  // links and metadata, and some supplied excerpts already include quotes.
  const quote = typeof evidence === "string" && !/^(?:“[\s\S]*”|«[\s\S]*»|"[\s\S]*")$/u.test(evidence.trim());
  return <>
    <button data-ui-control="UiTag" className={`${look} ui-tag--opens`} type="button" aria-expanded={open} onClick={() => setOpen(current => !current)}>{children}</button>
    {open && <div className="ui-evidence">{quote ? <q>{evidence}</q> : evidence}</div>}
  </>;
}

/**
 * An optional field, offered without showing it. Essentials stay in view; what is optional is one tap away, and a
 * screen never has to choose between hiding an option and showing all of them.
 */
export function UiAddChip({ label, onOpen, disabled = false }: { label: string; onOpen: () => void; disabled?: boolean }) {
  return <button data-ui-control="UiTag" className="ui-add-chip" type="button" disabled={disabled} onClick={onOpen}><UiIcon name="add" size={14} />{label}</button>;
}

/** A row of chips that wraps. */
export function UiChipRow({ children }: { children: ReactNode }) {
  return <div className="ui-chip-row">{children}</div>;
}
