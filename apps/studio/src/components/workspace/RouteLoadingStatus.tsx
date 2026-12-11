"use client";

import { useTranslations } from "next-intl";

/**
 * The one line of the cold route skeleton. The skeleton has no words, so a page that takes long to be read looked
 * empty. The line is in the page from the start and the stylesheet shows it only after a wait, so a quick page never
 * flashes text.
 */
export function RouteLoadingStatus() {
  const t = useTranslations("App");
  return <p className="app-route-bootstrap__status" role="status">{t("loading")}</p>;
}
