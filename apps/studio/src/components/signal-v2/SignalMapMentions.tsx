"use client";

import { useState, useEffect } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { SignalListeningTopicMentionsV1 } from "@noisia/db";
import { UiButton, UiChipRow, UiEmpty, UiLinkButton, UiNotice, UiPageHeader, UiQuote, UiSection, UiSheet, UiSkeleton, UiStack } from "@/components/ui";
import { signalDisplayTextV1, signalPlatformNameV1, signalPublishedDayV1 } from "./signal-display-text";

type Page = Pick<SignalListeningTopicMentionsV1, "total" | "mentions"> & { name: { en: string; es: string } };
export function SignalMapMentions({ workspaceId, query, clear }: { workspaceId: string; query: string; clear: string }) {
  const t = useTranslations("Listening.map"), locale = useLocale();
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<Page | null>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setPage(undefined);
    void fetch(`/api/data-os/signal/${encodeURIComponent(workspaceId)}/listening/map/mentions?${query}&offset=${offset}`,
      { cache: "no-store", signal: controller.signal }).then(async response => {
      const result = response.ok ? await response.json() as Page : null;
      if (!controller.signal.aborted) setPage(result);
    }).catch(() => { if (!controller.signal.aborted) setPage(null); });
    return () => controller.abort();
  }, [query, workspaceId, offset, retry]);
  const last = offset + (page?.mentions.length ?? 0);
  return <UiStack>
    <UiPageHeader title={t("mentions")} context={page?.name[locale.startsWith("es") ? "es" : "en"]}
      action={<UiLinkButton href={clear}>{t("clear")}</UiLinkButton>} />
    <UiSheet><UiSection><UiStack>
      {page === undefined ? <UiSkeleton label={t("loadingMentions")} /> :
        page === null ? <UiNotice tone="error">{t("failed")} <UiButton onClick={() => setRetry(n => n + 1)}>{t("retry")}</UiButton></UiNotice> :
        page.mentions.length ? page.mentions.map(item => <UiQuote key={item.root_id} href={item.url} source={t("source")}
          platform={item.platform ? signalPlatformNameV1(item.platform) : null}
          date={item.published_at ? signalPublishedDayV1(item.published_at, locale) : null}>{signalDisplayTextV1(item.text)}</UiQuote>)
        : <UiEmpty>{t("noMentions")}</UiEmpty>}
      {page && (offset || last < page.total) ? <UiChipRow>
        <UiButton disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 30))}>{t("prev")}</UiButton>
        {page.total ? t("range", { first: offset + 1, last, total: page.total }) : null}
        <UiButton disabled={last >= page.total} onClick={() => setOffset(last)}>{t("next")}</UiButton>
      </UiChipRow> : null}
    </UiStack></UiSection></UiSheet>
  </UiStack>;
}
