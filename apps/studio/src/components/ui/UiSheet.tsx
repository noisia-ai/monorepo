import type { ReactNode } from "react";

/** A white surface. Its sections are separated by a hairline: one sheet, not a card per group. */
export function UiSheet({ children, label, as: Tag = "section", id }: { children: ReactNode; label?: string; as?: "section" | "aside" | "form" | "div"; id?: string }) {
  return <Tag className="ui-sheet" aria-label={label} id={id}>{children}</Tag>;
}

/** A part of a sheet: what it is about, and what can be done about it. A section without a title has none drawn. */
export function UiSection({ title, description, actions, children }: { title?: string; description?: string; actions?: ReactNode; children?: ReactNode }) {
  return <div className="ui-section">
    {title || actions ? <div className="ui-section__head">
      <div>{title ? <h3 className="ui-section__title">{title}</h3> : null}{description ? <p className="ui-section__description">{description}</p> : null}</div>
      {actions}
    </div> : null}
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
