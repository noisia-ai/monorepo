"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { UiButton } from "./UiButton";
import { UiChip } from "./UiChoice";
import { UiSwitch } from "./UiField";
import { UiPanel } from "./UiIndex";
import { UiStack } from "./UiSheet";
import { UiAddChip } from "./UiTag";

type Filter = { label: string; active: boolean; onChange: (active: boolean) => void };

/** Binary filters take effect immediately, including on the phone's filter sheet. */
export function UiFilterBar({ filters, count, applying, onClear }: {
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

/** A disclosure for a whole group. All object detail belongs in the index panel. */
export function UiGroup({ title, counts, children, actions, collapsed = false }: {
  title: string; counts?: string; children: ReactNode; actions?: ReactNode; collapsed?: boolean;
}) {
  const [shown, setShown] = useState(!collapsed);
  const [menu, setMenu] = useState(false);
  const t = useTranslations("UiSystem.panel");
  return <div className="ui-group">
    <div className="ui-group__head">
      <UiButton variant="quiet" expanded={shown} onClick={() => { setShown(!shown); setMenu(false); }}>
        {title}{counts ? <span className="ui-section__description">{counts}</span> : null}
      </UiButton>
      {actions ? <UiButton variant="secondary" iconAfter="chevron-down" expanded={menu} onClick={() => setMenu(!menu)}>{t("more")}</UiButton> : null}
    </div>
    {menu && actions ? <div className="ui-group__menu">{actions}</div> : null}
    <div hidden={!shown}>{children}</div>
  </div>;
}
