"use client";

import type { ReactNode } from "react";
import { UiButton } from "./UiButton";

type Item = {
  id: string; title: string; description?: string; trailing?: ReactNode; disabled?: boolean;
  expanded?: boolean; onToggle?: () => void;
};

function Row({ item }: { item: Item }) {
  const expanded = item.expanded;
  const label = <><span className="ui-list__copy">{item.title}
    {item.description ? <span className="ui-section__description">{item.description}</span> : null}
  </span>{item.trailing}</>;
  return <li className="ui-list__row">
    {item.onToggle ? <UiButton variant="quiet" disabled={item.disabled} expanded={expanded}
      onClick={item.onToggle}
      iconAfter="arrow-right">{label}</UiButton> : label}
  </li>;
}

/** The index keeps one selected object and draws its detail in UiPanel. */
export function UiList({ items, label }: { items: readonly Item[]; label: string }) {
  return <ul className="ui-scope ui-list" aria-label={label}>
    {items.map(item => <Row key={item.id} item={item} />)}
  </ul>;
}
