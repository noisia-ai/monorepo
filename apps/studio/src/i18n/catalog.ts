import type { AppLocale } from "./locales";

export async function catalog(locale:AppLocale) {
  return locale==="en-US"?(await import("../../messages/en-US.json")).default
    :(await import("../../messages/es-MX.json")).default;
}
