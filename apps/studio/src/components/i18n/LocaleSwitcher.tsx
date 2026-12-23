"use client";

import { useEffect, useState, useTransition } from "react";

import { UiSelectField } from "@/components/ui/primitives/inputs";
import type { AppLocale } from "@/i18n/locales";

type LocaleSwitcherProps = {
  ariaLabel?: string;
  showLabel?: boolean;
  segmented?: boolean;
  locale: AppLocale;
  labels: Record<AppLocale, string>;
  action: (formData: FormData) => Promise<void>;
};

export function LocaleSwitcher({ ariaLabel = "Language", showLabel, segmented, locale, labels, action }: LocaleSwitcherProps) {
  const [isPending, startTransition] = useTransition();
  const [selectedLocale, setSelectedLocale] = useState(locale);

  useEffect(() => {
    setSelectedLocale(locale);
  }, [locale]);

  function selectLocale(nextLocale: string) {
    const previousLocale = selectedLocale;
    const next = nextLocale as AppLocale;
    setSelectedLocale(next);
    const formData = new FormData();
    formData.set("locale", next);
    // The server action invalidates the root layout after persisting the locale.
    startTransition(async () => {
      try {
        await action(formData);
      } catch {
        setSelectedLocale(previousLocale);
      }
    });
  }

  return (
    <UiSelectField
      segmented={segmented}
      hideLabel={!showLabel}
      label={ariaLabel}
      disabled={isPending}
      name="locale"
      onChange={selectLocale}
      options={Object.entries(labels).map(([value, label]) => ({ value, label }))}
      value={selectedLocale}
    />
  );
}
