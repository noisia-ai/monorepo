import tokens from "../../../../packages/ui-tokens/tokens.json";
import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import { StudioMessages } from "@/i18n/StudioMessages";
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

/**
 * A phone's browser paints its own strip above the page. It takes the colour of the top bar (workspace-shell.css), so
 * the bar and the strip read as one piece instead of a black bar under a white band.
 */
export const viewport: Viewport = { themeColor: tokens.color.ink };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();

  return (
    <html lang={locale}>
      <head>
        <link rel="preload" as="font" type="font/ttf" href="/fonts/ProductSans-Regular.ttf" crossOrigin="anonymous" />
        <link rel="preload" as="font" type="font/ttf" href="/fonts/ProductSans-Bold.ttf" crossOrigin="anonymous" />
      </head>
      <body className="ui-studio">
        <NextIntlClientProvider messages={null}>
          <StudioMessages scope="root">{children}</StudioMessages>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
