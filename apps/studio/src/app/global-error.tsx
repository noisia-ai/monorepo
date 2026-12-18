"use client";

import "./globals.css";
import "@/components/ui/tokens.css";
import "@/components/ui/ui.css";
import { StudioRecovery } from "@/components/StudioRecovery";

export default function GlobalError({ reset }: { reset: () => void }) {
  const locale = typeof document !== "undefined" && document.documentElement.lang === "es-MX" ? "es-MX" : "en-US";
  return <html lang={locale}><body className="ui-studio">
    <StudioRecovery locale={locale} state="failed" retry={reset} />
  </body></html>;
}
