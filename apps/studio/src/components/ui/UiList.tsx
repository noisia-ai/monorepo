"use client";

import { useState, type ReactNode } from "react";
import { useWideDetail } from "./useUiIndexSelection";
import { UiReadingList } from "./UiTable";
import { UiSheet, UiSection } from "./UiSheet";
import { UiSkeleton } from "./UiEmpty";
import { UiButton, UiLinkButton } from "./UiButton";

type Item = {
  id: string; title: string; description?: string; meta?: string; trailing?: ReactNode; disabled?: boolean;
  detail?: ReactNode; tag?: ReactNode; href?:string; expanded?: boolean; onToggle?: () => void;
};

function Row({ item, preview }: { item: Item; preview?: () => void }) {
  const expanded = item.expanded;
  const label = <><span className="ui-list__copy">{item.title}{item.tag}
    {item.description ? <span className="ui-section__description">{item.description}</span> : null}
    {item.meta ? <span className="ui-section__description">{item.meta}</span> : null}
  </span>{item.trailing ? <span className="ui-list__value">{item.trailing}</span> : null}</>;
  return <li className="ui-list__row" onFocus={preview} onMouseEnter={preview}>
    {item.href && !item.disabled ? <UiLinkButton variant="quiet" href={item.href} iconAfter="arrow-right">{label}</UiLinkButton> : item.onToggle ? <UiButton variant="quiet" disabled={item.disabled} expanded={expanded}
      onClick={item.onToggle}
      iconAfter={item.trailing ? undefined : "arrow-right"}>{label}</UiButton> : label}
  </li>;
}

/** The index keeps one selected object and draws its detail in UiPanel. */
export function UiList({ items, label, loading, preview }: { preview?: boolean; items: readonly Item[]; label: string; loading?: boolean }) {
  const wide = useWideDetail();
  const [active, setActive] = useState<string>();
  if (loading && !items.length) return <ul className="ui-scope ui-list" aria-label={label} aria-busy="true">
    {Array.from({ length: 3 }, (_, i) => <li className="ui-list__row" key={i}>
      <UiSkeleton lines={2} />
    </li>)}
  </ul>;
  // Link lists (briefs and published studies) keep their destination. Only use
  // the projected fields on this page, without preloading any protected route.
  const linked = preview && wide && items.every(item => item.href && item.description);
  const current = linked ? items.find(item => item.id === active) ?? items[0] : null;
  const list = <ul className="ui-scope ui-list" aria-label={label}>
    {items.map(item => <Row key={item.id} item={item} preview={linked ? () => setActive(item.id) : undefined} />)}
  </ul>;
  if (!current) return list;
  return <UiReadingList preview={<UiSheet><UiSection title={current.title} description={current.description}>
    {current.detail ?? current.trailing}
  </UiSection></UiSheet>}>{list}</UiReadingList>;
}
