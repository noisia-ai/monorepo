import { UiScrollArea } from "./UiScrollArea";
import {UiCardHeader} from "./primitives/surfaces";
import type { ReactNode } from "react";

/** A white surface. Its sections are separated by a hairline: one sheet, not a card per group. */
export function UiSheet({ children, label, as: Tag = "section", id }: { children: ReactNode; label?: string; as?: "section" | "aside" | "form" | "div"; id?: string }) {
  return <Tag className="ui-sheet" aria-label={label} id={id}>{children}</Tag>;
}

/** A part of a sheet: what it is about, and what can be done about it. A section without a title has none drawn. */
export function UiSection({ title, description, actions, children }: { title?: string; description?: string; actions?: ReactNode; children?: ReactNode }) {
  return <div className="ui-section">
    {title || actions ? <UiCardHeader title={title} action={actions} subtitle={description}/> : null}
    {children}
  </div>;
}

/** Rows of "name → value". */
export function UiProperties({ children }: { children: ReactNode }) {
  return <dl className="ui-properties">{children}</dl>;
}

/**
 * One property. `children` is its value and whatever says where it came from; `action` is what changes it. While it
 * is being edited (`editing`) the value's place is taken by its control, at full width.
 */
export function UiProperty({ label, children, action, empty = false, editing = false }: { label: string; children: ReactNode; action?: ReactNode; empty?: boolean; editing?: boolean }) {
  return <div className={`ui-property${editing ? " ui-property--editing" : ""}`}>
    <dt className="ui-property__label">{label}</dt>
    <dd className={`ui-property__value${empty ? " ui-property__value--empty" : ""}`}>{children}</dd>
    {editing ? null : action}
  </div>;
}

/** Things one under another, evenly apart. `gap` is one of the system's spaces. */
export function UiStack({ children, gap = 3, as: Tag = "div", label, id, narrow = false, reading=false }: {
  children: ReactNode; gap?: 2 | 3 | 4 | 5; as?: "div" | "section" | "span" | "ul"; label?: string; id?: string;
  /** A column of reading width, for a page that is one thing to do. */
  narrow?: boolean; reading?:boolean;
}) {
  return <Tag className={`ui-stack ui-stack--${gap}${Tag === "ul" ? " tw:list-none tw:m-0 tw:p-0" : ""}${narrow ? " ui-stack--narrow" : ""}${reading ? " ui-stack--reading" : ""}`} aria-label={label} id={id}>{children}</Tag>;
}

/**
 * Fields side by side on a wide screen, one under another on a phone. A field that needs the whole width (a long
 * text, a list) is wrapped in `UiFormGridWide`.
 */
export function UiFormGrid({ children, cards }: { children: ReactNode; cards?: boolean }) {
  return <div className={cards ? "ui-form-grid ui-form-grid--cards" : "ui-form-grid"}>{children}</div>;
}
export function UiFormGridWide({ children }: { children: ReactNode }) {
  return <div className="ui-form-grid__wide">{children}</div>;
}

/**
 * Two panels: what a person is working on, and what stays beside it. On a wide screen both are in view, the second
 * one staying in place while the first scrolls. On a phone only `shown` is drawn; the screen puts a `UiTabs` with
 * `dock` inside to switch between them. Use `both` to stack them on phones, with optional context first.
 */
export function UiSplit({ shown, main, aside, tabs, mainId, asideId, asideFirst }: { shown: "main" | "aside" | "form" | "both"; asideFirst?: boolean; main: ReactNode; aside: ReactNode; tabs?: ReactNode; mainId?: string; asideId?: string }) {
  if (shown === "form") return <div className="ui-form-help">
    <div id={mainId}>{main}</div>
    <aside id={asideId}>{aside}</aside>
  </div>;
  if (shown === "both" && !aside) return <>{main}</>;
  const side = <UiScrollArea className="ui-split__aside" id={asideId}>{aside}</UiScrollArea>;
  return <div className={`ui-split ui-split--${shown}`}>
    {asideFirst && side}
    <div className="ui-split__main" id={mainId}>{main}</div>
    {!asideFirst && side}
    {tabs}
  </div>;
}

/** Additional evidence stays accessible without taking over the reading order. */
export function UiDisclosure({title,children,onToggle,open,id}:{open?:boolean;id?:string;title:ReactNode;children:ReactNode;onToggle?:React.ReactEventHandler<HTMLDetailsElement>}){
  return (
    <div className="tw:contents tw:[&>details>summary]:flex tw:[&>details>summary]:min-h-11 tw:[&>details>summary]:items-center tw:[&>details>summary]:justify-between tw:[&>details>summary]:gap-3 tw:[&>details>summary]:list-none tw:[&>details>summary::-webkit-details-marker]:hidden tw:[&>details>summary]:after:me-1 tw:[&>details>summary]:after:size-2 tw:[&>details>summary]:after:shrink-0 tw:[&>details>summary]:after:rotate-45 tw:[&>details>summary]:after:border-b-2 tw:[&>details>summary]:after:border-r-2 tw:[&>details[open]>summary]:after:rotate-225">
      <details id={id} open={open} className="ui-disclosure" onToggle={onToggle}>
        <summary>{title}</summary>
        <UiStack>{children}</UiStack>
      </details>
    </div>
  );
}

export function UiFieldset({title,disabled,children}:{title:string;disabled?:boolean;children:ReactNode}){
 return <fieldset className="ui-fieldset" disabled={disabled}><legend>{title}</legend><UiStack>{children}</UiStack></fieldset>
}
