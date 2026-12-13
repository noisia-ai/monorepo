"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { UiButton, UiIconButton } from "./UiButton";
import { UiChip } from "./UiChoice";
import { UiSwitch } from "./UiField";
import { UiPanel } from "./UiIndex";
import { UiStack } from "./UiSheet";
import { UiAddChip } from "./UiTag";

type Filter = { label: string; active: boolean; onChange: (active: boolean) => void };

/** Binary filters take effect immediately, including on the phone's filter sheet. */
export function UiFilterBar(props: {children:ReactNode} | Parameters<typeof BinaryFilters>[0]) {
 if("children" in props)return <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:min-w-0">{props.children}</div>;
 return <BinaryFilters {...props}/>;
}
function BinaryFilters({ filters, count, applying, onClear }: {
  filters: readonly Filter[]; count: string; applying?: boolean; onClear?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const t = useTranslations("UiSystem.panel");
  const active = filters.filter(filter => filter.active);
  const clear = active.length && onClear ? <UiButton variant="quiet" onClick={onClear}>{t("clear")}</UiButton> : null;
  const chips = active.map(filter => <UiChip key={filter.label} removeLabel={filter.label}
    onRemove={() => filter.onChange(false)}>{filter.label}</UiChip>);
  return <div className="ui-filters">
    {filters.length ? <>
      <div className="ui-filters__phone">
        <UiButton onClick={() => setOpen(true)}>{t("filters")} · {active.length}</UiButton>
        {open ? <UiPanel title={t("filters")} onClose={() => setOpen(false)}>
          <UiStack>{filters.map(filter => <UiSwitch key={filter.label} label={filter.label}
            checked={filter.active} onChange={filter.onChange} />)}{clear}</UiStack>
        </UiPanel> : null}
      </div>
      <div className="ui-filters__active">{chips}</div>
      <div className="ui-filters__wide">
        {filters.filter(filter => !filter.active).map(filter =>
          <UiAddChip key={filter.label} label={filter.label} onOpen={() => filter.onChange(true)} />)}
        {clear}
      </div>
    </> : null}
    <span className="ui-filters__count" role="status" aria-busy={applying}>
      {applying ? <span className="ui-spinner" aria-hidden /> : count}
    </span>
  </div>;
}

/** Selecting a group is separate from expanding it. A single action needs no menu. */
export function UiGroup({ title, counts, children, actions, collapsed = false, onSelect, selected, expanded, onExpand }: {
  title: string; counts?: string; children: ReactNode; actions?: ReactNode; collapsed?: boolean;
  onSelect?: () => void; selected?: boolean; expanded?: boolean; onExpand?: (open: boolean) => void;
}) {
  const [local, setLocal] = useState(!collapsed);
  const shown = expanded ?? local;
  const toggle = () => { setLocal(!shown); onExpand?.(!shown); };
  const t = useTranslations("UiSystem.panel");
  return <div className="ui-group">
    <div className="ui-group__head" data-selected={selected} data-open={shown}>
      {onSelect ? <UiIconButton icon="chevron-down" label={t(shown ? "collapse" : "expand", { name: title })}
        expanded={shown} onClick={toggle} /> : null}
      <UiButton variant="quiet" icon={onSelect ? undefined : "chevron-down"} expanded={onSelect ? undefined : shown}
        onClick={onSelect ?? toggle}>
        <span>{title}{counts ? <span className="ui-section__description">{counts}</span> : null}</span>
      </UiButton>
    </div>
    <div hidden={!shown}>{actions ? <div className="ui-group__menu">{actions}</div> : null}{children}</div>
  </div>;
}
