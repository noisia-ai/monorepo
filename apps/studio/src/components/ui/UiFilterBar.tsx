"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { FilterPill, Overlay, pill, item } from "./primitives/surfaces";
import { UiScrollArea } from "./UiScrollArea";
import { UiButton, UiIconButton } from "./UiButton";
import { UiChip } from "./UiChoice";
import { UiSwitch } from "./UiField";
import { UiPanel } from "./UiIndex";
import { UiStack } from "./UiSheet";
import { UiAddChip } from "./UiTag";

type Filter = { label: string; active: boolean; onChange: (active: boolean) => void };

/** Binary filters take effect immediately, including on the phone's filter sheet. */
export function UiFilterBar(
  props: { children: ReactNode; compact?: boolean; audience?: boolean } | Parameters<typeof BinaryFilters>[0],
) {
  if ("children" in props)
    return (
      <div data-ui-filter-bar={props.audience?"audience":""}
        className={
          props.compact ? "ui-filter-grid" : "tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:min-w-0"
        }
      >
        {props.children}
      </div>
    );
  return <BinaryFilters {...props} />;
}
function BinaryFilters({
  filters,
  count,
  applying,
  onClear,
}: {
  filters: readonly Filter[];
  count: string;
  applying?: boolean;
  onClear?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const t = useTranslations("UiSystem.panel");
  const active = filters.filter((filter) => filter.active);
  const clear =
    active.length && onClear ? (
      <UiButton variant="quiet" onClick={onClear}>
        {t("clear")}
      </UiButton>
    ) : null;
  const chips = active.map((filter) => (
    <UiChip key={filter.label} removeLabel={filter.label} onRemove={() => filter.onChange(false)}>
      {filter.label}
    </UiChip>
  ));
  return (
    <div className="ui-filters" data-ui-filter-bar="">
      {filters.length ? (
        <>
          <div className="ui-filters__phone">
            <UiButton onClick={() => setOpen(true)}>
              {t("filters")} · {active.length}
            </UiButton>
            {open ? (
              <UiPanel title={t("filters")} onClose={() => setOpen(false)}>
                <UiStack>
                  {filters.map((filter) => (
                    <UiSwitch
                      key={filter.label}
                      label={filter.label}
                      checked={filter.active}
                      onChange={filter.onChange}
                    />
                  ))}
                  {clear}
                </UiStack>
              </UiPanel>
            ) : null}
          </div>
          <div className="ui-filters__active">{chips}</div>
          <div className="ui-filters__wide">
            {filters
              .filter((filter) => !filter.active)
              .map((filter) => (
                <UiAddChip key={filter.label} label={filter.label} onOpen={() => filter.onChange(true)} />
              ))}
            {clear}
          </div>
        </>
      ) : null}
      <span className="ui-filters__count" role="status" aria-busy={applying}>
        {applying ? <span className="ui-spinner" aria-hidden /> : count}
      </span>
    </div>
  );
}

/** Selecting a group is separate from expanding it. A single action needs no menu. */
export function UiGroup({
  title,
  counts,
  children,
  actions,
  collapsed = false,
  onSelect,
  selected,
  expanded,
  onExpand,
}: {
  title: string;
  counts?: string;
  children: ReactNode;
  actions?: ReactNode;
  collapsed?: boolean;
  onSelect?: () => void;
  selected?: boolean;
  expanded?: boolean;
  onExpand?: (open: boolean) => void;
}) {
  const [local, setLocal] = useState(!collapsed);
  const shown = expanded ?? local;
  const toggle = () => {
    setLocal(!shown);
    onExpand?.(!shown);
  };
  const t = useTranslations("UiSystem.panel");
  return (
    <div className="ui-group">
      <div className="ui-group__head" data-selected={selected} data-open={shown}>
        {onSelect ? (
          <UiIconButton
            icon="chevron-down"
            label={t(shown ? "collapse" : "expand", { name: title })}
            expanded={shown}
            onClick={toggle}
          />
        ) : null}
        <UiButton
          variant="quiet"
          icon={onSelect ? undefined : "chevron-down"}
          expanded={onSelect ? undefined : shown}
          onClick={onSelect ?? toggle}
        >
          <span>
            {title}
            {counts ? <span className="ui-section__description">{counts}</span> : null}
          </span>
        </UiButton>
      </div>
      <div hidden={!shown}>
        {actions ? <div className="ui-group__menu">{actions}</div> : null}
        {children}
      </div>
    </div>
  );
}

/** A filter with the same control and vocabulary at both breakpoints. */
export function AdaptiveFilter({
  wide,
  label,
  value,
  children,
  disabled,
}: {
  wide?: boolean;
  label: string;
  value?: string;
  disabled?: boolean;
  children: (close: () => void, phone: boolean) => ReactNode;
}) {
  const [open, set] = useState(false),
    [phone, resize] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(min-width: 980px)"),
      sync = () => {
        resize(!m.matches);
        set(false);
      };
    sync();
    m.addEventListener("change", sync);
    return () => m.removeEventListener("change", sync);
  }, []);
  const close = () => set(false);
  if (phone)
    return (
      <>
        <button data-ui-control="UiFilterBar"
          className={wide ? pill+" tw:col-span-2" : pill}
          type="button"
          aria-label={value ? label + " · " + value : label}
          aria-expanded={open}
          onClick={() => set(true)}
          disabled={disabled}
        >
          <span className="tw:truncate">{value || label}</span>
        </button>
        <Overlay kind="drawer" open={open} onOpenChange={set} title={label}>
          {open && children(close, true)}
        </Overlay>
      </>
    );
  return (
    <FilterPill label={label} value={value} open={open} onOpenChange={(v) => set(v && !disabled)}>
      {open && children(close, false)}
    </FilterPill>
  );
}
/** Keep a filter and its explanation together in a single cell of the compact grid. */
export function UiFilterWithHelp({children}: {children: ReactNode}) {
  return <div className="tw:flex tw:min-w-0 tw:items-center tw:gap-1 tw:[&>:not([data-help])]:min-w-0">{children}</div>;
}

type Choice = { value: string; name: string; group?: string };
export function ChoiceFilter({
  label,
  options,
  value,
  change,
  disabled,
}: {
  label: string;
  options: Choice[];
  value: string;
  change: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <AdaptiveFilter
      label={label}
      disabled={disabled}
      value={value ? options.find((o) => o.value === value)?.name : undefined}
    >
      {(close) => (
        <UiScrollArea className="tw:grid tw:gap-1 tw:p-2 tw:max-h-[60dvh]">
          {options.map((o, i) => (
            <div key={o.value}>
              {o.group && options[i - 1]?.group !== o.group && (
                <div className="ui-secondary tw:px-3 tw:py-1">{o.group}</div>
              )}
              <button data-ui-control="UiFilterBar"
                type="button"
                className={item + " tw:w-full tw:aria-pressed:bg-secondary tw:aria-pressed:font-bold"}
                aria-pressed={o.value === value}
                disabled={disabled}
                onClick={() => {
                  close();
                  if (value !== o.value) change(o.value);
                }}
              >
                {o.name}
              </button>
            </div>
          ))}
        </UiScrollArea>
      )}
    </AdaptiveFilter>
  );
}
