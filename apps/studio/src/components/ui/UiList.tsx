"use client";

import { useState, type ReactNode } from "react";
import { UiButton } from "./UiButton";

type Item = {
  id: string; title: string; description?: string; trailing?: ReactNode; disabled?: boolean;
  expanded?: boolean; onToggle?: () => void; detail?: ReactNode;
};

function Row({ item }: { item: Item }) {
  const [shown, setShown] = useState(false);
  const expanded = item.expanded ?? shown;
  const opens = item.detail != null || !!item.onToggle;
  const label = <><span className="ui-list__copy">{item.title}
    {item.description ? <span className="ui-section__description">{item.description}</span> : null}
  </span>{item.trailing}</>;
  return <li className="ui-list__row">
    {opens ? <UiButton variant="quiet" disabled={item.disabled} expanded={expanded}
      onClick={item.onToggle ?? (() => setShown(value => !value))}
      iconAfter={expanded ? "chevron-down" : "arrow-right"}>{label}</UiButton> : label}
    {item.detail != null ? <div className="ui-list__detail" hidden={!expanded}>{item.detail}</div> : null}
  </li>;
}

/** Independent disclosures unless the parent chooses which object to open. */
export function UiList({ items, label }: { items: readonly Item[]; label: string }) {
  return <ul className="ui-scope ui-list" aria-label={label}>
    {items.map(item => <Row key={item.id} item={item} />)}
  </ul>;
}
