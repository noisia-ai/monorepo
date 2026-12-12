"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";

import { UiField, UiSelectMany } from "@/components/ui";
import { COUNTRY_CATALOG } from "@/lib/country-catalog";

const markets = COUNTRY_CATALOG.map(country => ({ value: country.code, label: country.name, keywords: [country.code] }));

/** Global clears the selection. Only ISO codes enter the form or the brand payload. */
export function BrandMarkets({ values, onChange }: { values: string[]; onChange: (values: string[]) => void }) {
  const t = useTranslations("BrandOs.form");
  const words = useTranslations("UiSystem.choice");
  const id = useId();
  return <UiField label={t("countries")} htmlFor={id}>
    <UiSelectMany id={id} name="countries" values={values}
      options={[{ value: "global", label: t("globalMarket") }, ...markets]}
      onChange={next => onChange(next.includes("global") ? [] : next)}
      words={{ remove: name => words("remove", { name }), custom: text => words("custom", { text }), empty: words("empty") }}
      placeholder={t("countryPlaceholder")} />
  </UiField>;
}
