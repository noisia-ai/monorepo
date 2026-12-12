"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { SIGNAL_FOCUS_CHOICES_V1, signalAttributeFilterShownV1, signalMentionCountryGroupsV1 } from "./signal-mention-attribute-choice";

type Options = { countries: string[]; category_focus_asked: boolean; current: boolean };

function countryName(code: string, locale: string) {
  try { return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code; } catch { return code; }
}

/**
 * The two per-mention filters of a page: the country a mention is placed in and whether it is about the category.
 * What they can offer is read once, apart from the page, from what is kept for the map the brand is served from. A
 * brand with nothing kept gets no control. The page decides what a choice reloads; nothing is filtered here.
 */
export function SignalMentionAttributeFilters({ workspaceId, country, focus, disabled = false, onChange }: {
  workspaceId: string;
  /** What the page was read with: a country code, `none` or nothing; and one of the relevance choices. */
  country: string; focus: string; disabled?: boolean;
  onChange: (choice: { country?: string; focus?: string }) => void;
}) {
  const t = useTranslations("SignalV2.attributeFilters"), locale = useLocale();
  const [options, setOptions] = useState<Options | null>(null);
  const [brandCountries, setBrandCountries] = useState<string[]>([]);
  // The choice just made stays on the control while the page reads it. Once the page is not reading, what it was read
  // with is the truth again: a reading that failed or that the page did not start leaves the control where it was.
  const [picked, setPicked] = useState<{ country?: string; focus?: string } | null>(null);
  useEffect(() => { if (!disabled && picked) setPicked(null); }, [disabled, picked]);
  const shown = signalAttributeFilterShownV1({ reading: disabled, picked, country, focus });
  const choose = (choice: { country?: string; focus?: string }) => { setPicked(choice); onChange(choice); };
  useEffect(() => {
    setOptions(null); setBrandCountries([]);
    const controller = new AbortController();
    void fetch(`/api/data-os/signal/${encodeURIComponent(workspaceId)}/mentions/attributes`, { cache: "no-store", signal: controller.signal }).then(async response => {
      const body = response.ok ? await response.json() as { options: Options | null; brand_countries?: string[] } : null;
      if (body?.options) { setOptions(body.options); setBrandCountries(Array.isArray(body.brand_countries) ? body.brand_countries : []); }
    }).catch(() => undefined);
    return () => controller.abort();
  }, [workspaceId]);
  const countries = signalMentionCountryGroupsV1(options?.countries ?? [], shown.country, brandCountries);
  const option = (value: string) => <option key={value} value={value}>{value === "none" ? t("noCountry") : countryName(value, locale)}</option>;
  // Until the options arrive the controls show only what was already chosen; with nothing chosen and nothing kept, nothing.
  if (!options && !country && (focus === "default" || focus === "all")) return null;
  return <div className="signal-v2-attribute-filters">
    <label className="signal-v2-filter"><span>{t("countryLabel")}</span>
      <select aria-label={t("countryLabel")} value={shown.country} disabled={disabled} onChange={event => choose({ country: event.target.value })}>
        <option value="">{t("allCountries")}</option>
        {/* The brand's own markets come first, under their name: the map places mentions in more than a hundred countries. */}
        {countries.brand.length ? <><optgroup label={t("brandMarkets")}>{countries.brand.map(option)}</optgroup>
          <optgroup label={t("otherCountries")}>{countries.rest.map(option)}</optgroup></> : countries.rest.map(option)}
      </select></label>
    <label className="signal-v2-filter"><span>{t("focusLabel")}</span>
      <select aria-label={t("focusLabel")} value={shown.focus} disabled={disabled} onChange={event => choose({ focus: event.target.value })}>
        {SIGNAL_FOCUS_CHOICES_V1.map(value => <option key={value} value={value}>{t(`focus.${value}`)}</option>)}
      </select></label>
    {shown.applying ? <small role="status">{t("applying")}</small> : null}
    {options ? <small role="note">{t(!options.category_focus_asked ? "focusNotAsked" : !options.current ? "behind" : "focusDefaultHelp")}</small> : null}
  </div>;
}
