"use client";

import { useState, useEffect } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { TopicDashboard } from "@noisia/db/signal-topics-dashboard";
import type { SignalListeningTopicMentionsV1 } from "@noisia/db";
import { UiButton, UiChipRow, UiEmpty, UiNotice, UiPageHeader, UiQuote, UiSection, UiSheet, UiSkeleton, UiStack } from "@/components/ui";
import { signalDisplayTextV1, signalPlatformNameV1, signalPublishedDayV1 } from "./signal-display-text";

type Page = Pick<SignalListeningTopicMentionsV1, "total" | "mentions"> & { name: { en: string; es: string } };
export function SignalMapMentions({ workspaceId, query, onClear }: { workspaceId: string; query: string; onClear: () => void }) {
  const t = useTranslations("Listening.map"), locale = useLocale();
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<Page | null>();
  const [retry, setRetry] = useState(0);
  const v4=new URLSearchParams(query).get("dashboard")==="1";
  useEffect(() => {
    const controller = new AbortController();
    setPage(undefined);
    const params=new URLSearchParams(query);
    if(v4){ params.set("detail",params.get("topic")??"");params.delete("topic"); }
    void fetch(`/api/data-os/signal/${encodeURIComponent(workspaceId)}/listening/map${v4?"":"/mentions"}?${params}&offset=${offset}`,
      { cache: "no-store", signal: controller.signal }).then(async response => {
      if(v4 && response.ok){
        const value=await response.json() as TopicDashboard, topic=value.groups[0]?.topics[0];
        if(!controller.signal.aborted)setPage(topic?{name:topic.name,total:offset+value.mentions.length+Number(value.more),
          mentions:value.mentions.map((m,i)=>({root_id:String(offset+i),by_person:false,platform:m.platform,text:m.text,published_at:m.published,url:m.url}))}:null);
        return;
      }
      const result = response.ok ? await response.json() as Page : null;
      if (!controller.signal.aborted) setPage(result);
    }).catch(() => { if (!controller.signal.aborted) setPage(null); });
    return () => controller.abort();
  }, [query, workspaceId, offset, retry,v4]);
  const last = offset + (page?.mentions.length ?? 0);
  return <UiStack>
    <UiPageHeader title={t("mentions")} context={page?.name[locale.startsWith("es") ? "es" : "en"]}
      action={<UiButton onClick={onClear}>{t("clear")}</UiButton>} />
    <UiSheet><UiSection><UiStack>
      {page === undefined ? <UiSkeleton label={t("loadingMentions")} /> :
        page === null ? <UiNotice tone="error">{t("failed")} <UiButton onClick={() => setRetry(n => n + 1)}>{t("retry")}</UiButton></UiNotice> :
        page.mentions.length ? page.mentions.map(item => <UiQuote key={item.root_id} href={item.url} source={t("source")}
          platform={item.platform ? signalPlatformNameV1(item.platform) : null}
          date={item.published_at ? signalPublishedDayV1(item.published_at, locale) : null}>{signalDisplayTextV1(item.text)}</UiQuote>)
        : <UiEmpty>{t("noMentions")}</UiEmpty>}
      {page && (offset || last < page.total) ? <UiChipRow>
        <UiButton disabled={!offset} onClick={() => setOffset(Math.max(0, offset - (v4?10:30)))}>{t("prev")}</UiButton>
        {!v4 && page.total ? t("range", { first: offset + 1, last, total: page.total }) : null}
        <UiButton disabled={last >= page.total} onClick={() => setOffset(last)}>{t("next")}</UiButton>
      </UiChipRow> : null}
    </UiStack></UiSection></UiSheet>
  </UiStack>;
}
