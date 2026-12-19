"use client";

import { NextIntlClientProvider, useLocale } from "next-intl";
import { use, type ReactNode } from "react";
import { resolveRequestLocale, type AppLocale } from "./locales";

// A locale is static content, independent of the person and the brand. Serve
// one hashed asset per language instead of serializing it in every Flight tree.
// Keep the promise stable across suspensions and across soft navigation.
const load = {
  "en-US": () => import("../../messages/en-US.json"),
  "es-MX": () => import("../../messages/es-MX.json"),
};
type Catalog = ReturnType<(typeof load)[AppLocale]>;
const pending: Partial<Record<AppLocale, Catalog>> = {};

export function StudioMessages({children}: {children: ReactNode}) {
  const locale = resolveRequestLocale(useLocale());
  const messages = use(pending[locale] ??= load[locale]()).default;
  return <NextIntlClientProvider locale={locale} messages={messages}>
    {children}
  </NextIntlClientProvider>;
}
