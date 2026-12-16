"use client";
import { useState } from "react";
import { signalPlatformNameV1 } from "../signal-v2/signal-display-text";
import { useLocale, useTranslations } from "next-intl";
import { FunnelSimple, SlidersHorizontal, CaretRight } from "@phosphor-icons/react";
import {UiScrollArea} from "./UiScrollArea";
import { UiFilterBar } from "./UiFilterBar";
import { UiPeriod, UiPeriodEditor, listeningLabel, formatPeriod, type Period, type Comparison } from "./UiPeriod";
import { SignalSourceIcon } from "./SignalSourceIcon";
import { FilterPill, Overlay, pill, item, Divider } from "./primitives/surfaces";
import { Button } from "./primitives/button";
import { TextControl, Toggle, Picker } from "./primitives/inputs";
import { cn } from "@/lib/utils";

export type Selection = {
  period: Period;
  comparison: Comparison;
  custom: Period;
  networks: string[];
  countries: string[];
  language: string;
  author: string;
  passing: boolean;
};
type Options = { networks: string[]; countries: string[]; languages: string[] };
type Props = {
  phone: boolean;
  today: string;
  earliest: string;
  last?: string;
  timezone: string;
  options: Options;
  value: Selection;
  change: (value: Selection) => void;
};
export function UiAudienceChecks({
  values,
  chosen,
  onChange,
  network,
}: {
  values: string[];
  chosen: string[];
  onChange: (v: string[]) => void;
  network: boolean;
}) {
  const t = useTranslations("TopicsV4"),
    locale = useLocale(),
    [search, set] = useState("");
  const names = new Intl.DisplayNames(locale, { type: "region" });
  const label = (v: string) =>
    network ? signalPlatformNameV1(v) : /^[A-Z]{2}$/.test(v) ? (names.of(v) ?? v) : v;
  return (
    <div className="tw:grid tw:gap-1 tw:py-2">
      <TextControl label={t("search")} value={search} change={set} />
      <UiScrollArea className="tw:max-h-56">
        {[...new Set([...values, ...chosen])]
          .filter((v) => (v + " " + label(v)).toLowerCase().includes(search.toLowerCase()))
          .map((v) => (
            <Toggle
              key={v}
              label={
                <>
                  {network && <SignalSourceIcon platform={v} />}
                  {label(v)}
                </>
              }
              checked={chosen.includes(v)}
              onChange={(on) => onChange(on ? [...chosen, v] : chosen.filter((k) => k !== v))}
            />
          ))}
      </UiScrollArea>
    </div>
  );
}
export function UiAudienceFilters({ phone, today, earliest, last, timezone, value, options, change }: Props) {
  const t = useTranslations("TopicsV4"),
    tc = useTranslations("Controls"),
    locale = useLocale();
  const [open, setOpen] = useState(""),
    [draft, set] = useState(value);
  const show = (name: string) => {
    if (name && !open) set(value);
    setOpen(name);
  };
  const through = last ? (
    <span className="tw:text-ui-xs tw:text-muted-foreground">
      {t("through", {
        day: new Intl.DateTimeFormat(locale, {
          day: "numeric",
          month: "short",
          timeZone: "UTC",
          ...(last.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" as const } : {}),
        }).format(new Date(last)),
      })}
    </span>
  ) : null;
  const calendar = { phone, today, earliest, timezone };
  const all = earliest && today
    ? <Button variant="quiet" disabled={value.period.from===earliest && value.period.to===today} onClick={()=>change({...value,period:{from:earliest,to:today}})}>{tc("allPeriod")}</Button> : null;
  const apply = (v: Selection) => {
    change(v);
    show("");
  };
  const active =
    value.networks.length +
    value.countries.length +
    Number(!!value.author) +
    Number(!!value.language) +
    Number(value.passing);
  const footer = (
    <>
      <Button
        variant="quiet"
        onClick={() =>
          set({ ...draft, countries: [], networks: [], author: "", language: "", passing: false })
        }
      >
        {t("clear")}
      </Button>
      <Button variant="primary" onClick={() => apply(draft)}>
        {t("apply")}
      </Button>
    </>
  );
  const fields = (
    <div className="tw:grid tw:gap-3">
      <Toggle
        slider
        checked={draft.passing}
        label={t("passing")}
        onChange={(passing) => set({ ...draft, passing })}
      />
      <span className="tw:text-ui-xs tw:text-muted-foreground">{t("language")}</span>
      <Picker
        label={t("language")}
        items={[t("all"), ...options.languages]}
        value={draft.language || t("all")}
        change={(v) => set({ ...draft, language: v === t("all") ? "" : v })}
      />
      <TextControl label={t("author")} value={draft.author} change={(author) => set({ ...draft, author })} />
    </div>
  );
  const choices = (k: "networks" | "countries") => (
    <UiAudienceChecks
      network={k === "networks"}
      values={options[k]}
      chosen={draft[k]}
      onChange={(values) => set({ ...draft, [k]: values })}
    />
  );
  if (phone) {
    const period = open === "period",
      compare = open === "compare",
      list = ["networks", "countries"].includes(open);
    const row = (key: string, name: string, content: string) => (
      <button
        type="button"
        className={cn(item, "tw:w-full tw:justify-between tw:px-1")}
        onClick={() => show(key)}
      >
        {name}
        <span className="tw:flex tw:items-center tw:gap-1 tw:text-ui-xs tw:text-muted-foreground tw:truncate">
          {content}
          <CaretRight />
        </span>
      </button>
    );
    return (
      <UiFilterBar>
        <button type="button" className={pill} onClick={() => show("filters")}>
          <FunnelSimple />
          {t("filters")} · {active}
        </button>
        <span>{listeningLabel(value.period,locale,tc("monthShort"))}</span>
        {all}
        <Overlay
          kind="drawer"
          title={t(
            period
              ? "date"
              : compare
                ? "compare"
                : list
                  ? open === "networks"
                    ? "network"
                    : "country"
                  : "filters",
          )}
          open={!!open}
          onOpenChange={(v) => !v && show("")}
          footer={
            period || compare ? undefined : list ? (
              <Button variant="primary" onClick={() => show("filters")}>
                {t("apply")}
              </Button>
            ) : (
              footer
            )
          }
        >
          {period || compare ? (
            <UiPeriodEditor
              key={open}
              {...calendar}
              value={period ? draft.period : draft.custom}
              compare={compare ? draft.comparison : undefined}
              onCancel={() => show("filters")}
              onApply={(v, m) => {
                set(period ? { ...draft, period: v } : { ...draft, custom: v, comparison: m ?? "none" });
                show("filters");
              }}
            />
          ) : list ? (
            choices(open === "networks" ? "networks" : "countries")
          ) : (
            <>
              {row("period", t("date"), listeningLabel(draft.period, locale,tc("monthShort")))}
              {through}
              {row(
                "compare",
                t("compare"),
                draft.comparison === "custom" ? formatPeriod(draft.custom, locale) : tc(draft.comparison),
              )}
              {row("networks", t("network"), draft.networks.map(signalPlatformNameV1).join(", ") || t("all"))}
              {row("countries", t("country"), draft.countries.join(", ") || t("all"))}
              <Divider />
              {fields}
            </>
          )}
        </Overlay>
      </UiFilterBar>
    );
  }
  return (
    <UiFilterBar>
      <UiPeriod {...calendar} value={value.period} onApply={(period) => apply({ ...value, period })} />
      {all}
      {through}
      <UiPeriod
        {...calendar}
        value={value.custom}
        compare={value.comparison}
        onApply={(custom, m) => apply({ ...value, custom, comparison: m ?? "none" })}
      />
      {(["networks", "countries"] as const).map((k) => {
        const label = t(k === "networks" ? "network" : "country");
        return (
          <FilterPill
            key={k}
            label={label}
            value={value[k].length ? label + " · " + value[k].length : undefined}
            open={open === k}
            onOpenChange={(on) => show(on ? k : "")}
          >
            <div className="tw:w-64 tw:p-3">
              {choices(k)}
              <div className="tw:flex tw:justify-end tw:gap-2">
                <Button variant="quiet" onClick={() => set({ ...draft, [k]: [] })}>
                  {t("clear")}
                </Button>
                <Button variant="primary" onClick={() => apply(draft)}>
                  {t("apply")}
                </Button>
              </div>
            </div>
          </FilterPill>
        );
      })}
      <button type="button" className={pill} onClick={() => show("more")}>
        <SlidersHorizontal />
        {t("more")}
        {value.author || value.language || value.passing ? " •" : ""}
      </button>
      <Overlay
        kind="sheet"
        title={t("more")}
        open={open === "more"}
        onOpenChange={(v) => !v && show("")}
        footer={footer}
      >
        {fields}
      </Overlay>
    </UiFilterBar>
  );
}
