"use client";

import { type ReactNode, useId, useMemo } from "react";
import { UiField } from "../ui/UiField";
import { UiSelectOne } from "../ui/UiChoice";
import { useTranslations } from "next-intl";
import { WorkspaceSelectField } from "./WorkspaceSelect";
import { workspaceTimezoneOptions } from "@/lib/timezone-catalog";

export function WorkspaceTimezoneField({ value, onChange, ariaLabel, disabled = false, hint, label,
  name = "timezone", surface = "workspace" }: {
  value: string; onChange: (value: string) => void; ariaLabel?: string; disabled?: boolean;
  hint?: ReactNode; label?: ReactNode; name?: string; surface?: "study" | "workspace";
}) {
  const t = useTranslations("BrandOs.form");
  const options = useMemo(() => workspaceTimezoneOptions(value), [value]);
  const search = useMemo(() => ({ placeholder: t("timezoneSearch"), empty: t("timezoneEmpty") }), [t]);
  const resolvedLabel = label ?? t("timezone");
  const id = useId();
  const choice = useTranslations("UiSystem.choice");
  if (surface === "workspace" && typeof resolvedLabel === "string") {
    return <UiField htmlFor={id} label={ariaLabel ?? resolvedLabel} hint={typeof hint === "string" ? hint : t("timezoneHelp")}>
      <UiSelectOne replaceOnly id={id} name={name} disabled={disabled} options={options} value={value}
        placeholder={search.placeholder} onChange={zone => { if (zone) onChange(zone); }}
        words={{ remove: name => choice("remove", {name}), custom: text => choice("custom", {text}), empty: search.empty }} />
    </UiField>;
  }
  return <WorkspaceSelectField ariaLabel={ariaLabel ?? String(resolvedLabel)} className={surface === "study" ? "new-study-field" : undefined}
    disabled={disabled} hint={hint ?? t("timezoneHelp")} label={resolvedLabel} name={name} onChange={onChange}
    options={options} search={search} value={value} />;
}
