"use client";

import type { ReactNode } from "react";
import { UiSkeleton } from "./UiEmpty";
import { UiButton, UiLinkButton } from "./UiButton";

type Item = {
  id: string; title: string; description?: string; trailing?: ReactNode; disabled?: boolean;
  tag?: ReactNode; href?:string; expanded?: boolean; onToggle?: () => void;
};

function Row({ item }: { item: Item }) {
  const expanded = item.expanded;
  const label = <><span className="ui-list__copy">{item.title}{item.tag}
    {item.description ? <span className="ui-section__description">{item.description}</span> : null}
  </span>{item.trailing ? <span className="ui-list__value">{item.trailing}</span> : null}</>;
  return <li className="ui-list__row">
    {item.href && !item.disabled ? <UiLinkButton variant="quiet" href={item.href} iconAfter="arrow-right">{label}</UiLinkButton> : item.onToggle ? <UiButton variant="quiet" disabled={item.disabled} expanded={expanded}
      onClick={item.onToggle}
      iconAfter={item.trailing ? undefined : "arrow-right"}>{label}</UiButton> : label}
  </li>;
}

/** The index keeps one selected object and draws its detail in UiPanel. */
export function UiList({ items, label, loading }: { items: readonly Item[]; label: string; loading?: boolean }) {
  if (loading && !items.length) return <ul className="ui-scope ui-list" aria-label={label} aria-busy="true">
    {Array.from({ length: 3 }, (_, i) => <li className="ui-list__row" key={i}>
      <UiSkeleton lines={2} />
    </li>)}
  </ul>;
  return <ul className="ui-scope ui-list" aria-label={label}>
    {items.map(item => <Row key={item.id} item={item} />)}
  </ul>;
}
