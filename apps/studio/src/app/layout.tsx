import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale } from "next-intl/server";
import type { ReactNode } from "react";

import "./globals.css";
import "./workspace-shell.css";
import "@/components/ui/tokens.css";
import "@/components/ui/ui.css";

export const metadata: Metadata = {
  title: "Noisia Studio",
  description: "Internal research operations platform for Noisia."
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();

  return (
    <html lang={locale}>
      <body>
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
