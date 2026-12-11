"use client";

import { useTranslations } from "next-intl";

/**
 * The words of the cold route skeleton. The skeleton has none, so a page that takes long to be read looked empty.
 * Both lines are in the page from the start and the stylesheet shows each only after its wait: a quick page never
 * flashes text, a slow one says it is loading, and one that passes a minute says so and offers to try again. A page
 * that is still being read is never called empty.
 */
export function RouteLoadingStatus() {
  const t = useTranslations("App");
  return <>
    <p className="app-route-bootstrap__status" role="status">{t("loading")}</p>
    <p className="app-route-bootstrap__status app-route-bootstrap__status--late">{t("loadingLate")}{" "}
      <button type="button" onClick={() => window.location.reload()}>{t("loadingRetry")}</button></p>
  </>;
}
