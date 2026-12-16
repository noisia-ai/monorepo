"use client";
import { useState, useEffect, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { UiStack, UiFilterBar, UiNotice } from "../ui";
import { referencePeriod, formatPeriod, type Comparison, type Period } from "../ui/UiPeriod";
import { ListeningFilters } from "./SignalMentionAttributeFilters";
import { SignalDataScopeFilter } from "./SignalDataScopeFilter";
import type { SignalNativeMentionsMetadata as Meta, SignalMentionsViewData } from "./SignalV2Mentions";
type Filters = Meta["filters"];
type Change = (query: Partial<Filters>, sort?: "publishedAsc" | "publishedDesc") => void;
type Props = {
  phone?:boolean;
  brandName: string;
  count: number;
  native: Meta;
  disabled: boolean;
  workspaceId: string;
  change: Change;
  timezone: string;
  query: string;
  onDenied: () => void;
};

export function ListeningMentionBar({ phone,brandName, count, native, disabled, workspaceId, change, timezone, query, onDenied }: Props) {
  const locale = useLocale(),
    t = useTranslations("SignalV2"),
    words = useTranslations("TopicsV4");
  const f = native.filters;
  const from = f.date_from || native.available_dates.date_from,
    to = f.date_to || native.available_dates.date_to;
  const [compare, set] = useState<{ mode: Comparison; custom: Period }>();
  const period = from && to ? { from, to } : null;
  const ref = period && compare ? referencePeriod(period, compare.mode, compare.custom) : null;
  const denied = useRef(onDenied);
  denied.current = onDenied;
  const [result, keep] = useState<{ url: string; count: number | null }>();
  const params = new URLSearchParams(query);
  if (ref) {
    params.set("start", ref.from);
    params.set("end", ref.to);
    params.set("limit", "1");
  }
  const url = ref ? `/api/data-os/signal/${encodeURIComponent(workspaceId)}/mentions?${params}` : "";
  useEffect(() => {
    if (!url) {
      keep(undefined);
      return;
    }
    const controller = new AbortController();
    void fetch(url, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (controller.signal.aborted) return;
        if ([401, 403, 404, 409].includes(response.status)) {
          denied.current();
          return;
        }
        if (!response.ok) throw new Error();
        const value = (await response.json()) as SignalMentionsViewData;
        if (controller.signal.aborted) return;
        if (value.native?.workspace_id !== workspaceId || !value.native.is_current) {
          denied.current();
          return;
        }
        keep({ url, count: value.total_count });
      })
      .catch(() => {
        if (!controller.signal.aborted) keep({ url, count: null });
      });
    return () => controller.abort();
  }, [url, workspaceId]);
  return (
    <UiStack gap={2}>
      {period ? <ListeningFilters attributes={!!native.mention_attributes} phone={!!phone} last={native.available_dates.date_to??period.to}
        data={<SignalDataScopeFilter adaptive brandName={brandName} disabled={disabled} coverageFrom={period.from} coverageThrough={period.to} mentionCount={count}
          copy={{body:t("mentionFilters.scope"), coverage:t("dataScope.coverage"), mentions:t("dataScope.mentions"), eyebrow:t("dataScope.eyebrow"), open:t("dataScope.open")}}/>} scope="mentions" workspaceId={workspaceId} disabled={disabled}
        earliest={native.available_dates.date_from??period.from} today={native.available_dates.date_to??period.to}
        timezone={timezone} networks={native.available_platforms} languages={native.available_languages}
        value={{period,comparison:compare?.mode??"none",custom:compare?.custom??referencePeriod(period,"previous")!,
          networks:f.platforms,countries:f.country_choice?[f.country_choice]:[],language:f.language??"",author:f.author??"",
          focus:f.focus_choice??"default",passing:f.focus_choice==="all",extra:{q:f.search_query??"",sentiment:f.sentiment??"",topic:f.topic??"",
            sort:native.sort_direction==="asc"?"asc":""}}}
        extraFields={[
          {key:"q",label:t("mentions.search.label")},
          {key:"sentiment",label:t("mentions.table.sentiment"),choices:[{value:"",name:words("all")},
            ...["positive","negative","neutral","unclassified"].map(value=>({value,name:t("mentions.sentiment."+value)}))]},
          {key:"topic",label:t("mentionFilters.topic"),choices:[{value:"",name:words("all")},
            ...(native.available_topics??[]).map(row=>({value:row.key,name:row.name[locale.startsWith("es")?"es":"en"]}))]},
          {key:"sort",label:t("mentions.sort.label"),choices:[{value:"",name:t("mentions.sort.publishedDesc")},{value:"asc",name:t("mentions.sort.publishedAsc")}]},
        ]}
        change={v=>{
          set({mode:v.comparison,custom:v.custom});
          change({date_from:v.period.from,date_to:v.period.to,country_choice:v.countries[0]??"",focus_choice:phone?(v.passing?"all":"default"):v.focus??"default",
            platforms:v.networks,author:v.author.trim(),language:v.language,search_query:v.extra?.q?.trim()||null,
            topic:v.extra?.topic??"",sentiment:(v.extra?.sentiment||undefined) as Filters["sentiment"]},
            v.extra?.sort==="asc"?"publishedAsc":"publishedDesc");
        }}/> : <UiFilterBar>{t("mentions.native.allDates")}</UiFilterBar>}
      {ref && (
        <UiNotice>
          {formatPeriod(ref, locale)} ·{" "}
          {result?.url !== url
            ? t("actions.loading")
            : result.count === null
              ? t("mentions.errors.load")
              : t("mentions.summary", { count: result.count })}
        </UiNotice>
      )}
    </UiStack>
  );
}
