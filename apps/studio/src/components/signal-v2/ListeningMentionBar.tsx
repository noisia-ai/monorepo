"use client";
import { useState, useEffect, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";
import { UiButton, UiChipRow, UiStack, UiFilterBar, UiNotice, UiSection } from "../ui";
import { AdaptiveFilter } from "../ui/UiFilterBar";
import { TextControl, UiSelectField, Picker } from "../ui/primitives/inputs";
import { UiPeriodEditor, referencePeriod, formatPeriod, type Comparison, type Period } from "../ui/UiPeriod";
import { ListeningPhoneFilters,SignalMentionAttributeFilters } from "./SignalMentionAttributeFilters";
import { SignalDataScopeFilter } from "./SignalDataScopeFilter";
import { UiAudienceChecks } from "../ui/UiAudienceFilters";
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

function More({ native, change, close }: { native: Meta; change: Change; close: () => void }) {
  const words = useTranslations("TopicsV4"),
    t = useTranslations("SignalV2"),
    lang = useLocale().startsWith("es") ? "es" : "en";
  const f = native.filters;
  const [author, setAuthor] = useState(f.author ?? "");
  const [topic, setTopic] = useState(f.topic ?? "");
  const [query, setQuery] = useState(f.search_query ?? "");
  const [platforms, setPlatforms] = useState(f.platforms);
  const [language, setLanguage] = useState(f.language ?? "");
  const [sentiment, setSentiment] = useState(f.sentiment);
  const [sort, setSort] = useState(native.sort_direction);
  const topics = native.available_topics ?? [];
  const names = topics.map((item, i) => String(i + 1) + ". " + item.name[lang]);
  const languages = [...new Set([...(native.available_languages ?? []), ...(f.language ? [f.language] : [])])];
  const tones = ["positive", "negative", "neutral", "unclassified"] as const;
  return (
    <UiSection>
      <UiStack>
        <TextControl label={t("mentions.search.label")} clearLabel={t("mentions.search.clear")}
          placeholder={t("mentions.search.placeholder")} value={query} change={setQuery} />
        <UiSelectField label={t("mentions.table.sentiment")} value={sentiment ?? ""}
          options={[{value:"",label:words("all")}, ...tones.map(value=>({value,label:t(`mentions.sentiment.${value}`)}))]}
          onChange={v => setSentiment(tones.find(value => value === v))} />
        {topics.length > 0 && <>
          <strong>{t("mentionFilters.topic")}</strong>
          <Picker search label={t("mentionFilters.topic")} items={[words("all"), ...names]}
            value={names[topics.findIndex(v => v.key === topic)] ?? words("all")}
            change={v => setTopic(topics[names.indexOf(v)]?.key ?? "")} />
        </>}
        {Boolean(native.available_platforms?.length || f.platforms.length) && <>
          <strong>{words("network")}</strong>
          <UiAudienceChecks network values={native.available_platforms ?? []} chosen={platforms} onChange={setPlatforms}/>
        </>}
        {languages.length > 0 && <UiSelectField label={words("language")} value={language}
          options={[{value:"",label:words("all")}, ...languages.map(value=>({value,label:value.toUpperCase()}))]}
          onChange={setLanguage}/>}
        <TextControl label={words("author")} value={author} change={setAuthor} />
        <UiSelectField label={t("mentions.sort.label")} options={[
          { value: "desc", label: t("mentions.sort.publishedDesc") },
          { value: "asc", label: t("mentions.sort.publishedAsc") },
        ]} value={sort} onChange={v=>setSort(v === "asc" ? "asc" : "desc")} />
        <UiChipRow>
          <UiButton onClick={() => {
            setAuthor(""); setTopic(""); setQuery(""); setPlatforms([]); setLanguage("");
            setSentiment(undefined); setSort("desc");
          }}>{words("clear")}</UiButton>
          <UiButton variant="primary" disabled={author.length>120 || query.length>300 || platforms.length>20}
            onClick={() => {
              close();
              change({ author:author.trim(), topic, search_query:query.trim() || null, platforms, language, sentiment },
                sort === "asc" ? "publishedAsc" : "publishedDesc");
            }}>{words("apply")}</UiButton>
        </UiChipRow>
      </UiStack>
    </UiSection>
  );
}

export function ListeningMentionBar({ phone,brandName, count, native, disabled, workspaceId, change, timezone, query, onDenied }: Props) {
  const locale = useLocale(),
    t = useTranslations("SignalV2"),
    words = useTranslations("TopicsV4"),
    c = useTranslations("Controls");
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
  const active = [f.author, f.topic, f.sentiment, f.search_query, f.platforms.length, f.language,
    native.sort_direction === "asc"].filter(Boolean).length;
  return (
    <UiStack gap={2}>
      {phone && period ? <ListeningPhoneFilters scope="mentions" workspaceId={workspaceId} disabled={disabled}
        earliest={native.available_dates.date_from??period.from} today={native.available_dates.date_to??period.to}
        timezone={timezone} networks={native.available_platforms} languages={native.available_languages}
        value={{period,comparison:compare?.mode??"none",custom:compare?.custom??referencePeriod(period,"previous")!,
          networks:f.platforms,countries:f.country_choice?[f.country_choice]:[],language:f.language??"",author:f.author??"",
          passing:f.focus_choice==="all",extra:{q:f.search_query??"",sentiment:f.sentiment??"",topic:f.topic??"",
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
          change({date_from:v.period.from,date_to:v.period.to,country_choice:v.countries[0]??"",focus_choice:v.passing?"all":"default",
            platforms:v.networks,author:v.author.trim(),language:v.language,search_query:v.extra?.q?.trim()||null,
            topic:v.extra?.topic??"",sentiment:(v.extra?.sentiment||undefined) as Filters["sentiment"]},
            v.extra?.sort==="asc"?"publishedAsc":"publishedDesc");
        }}/> : <>
      <UiFilterBar compact>
        {period ? (
          <>
            <AdaptiveFilter
              label={c("period")}
              value={f.date_from || f.date_to ? formatPeriod(period, locale) : t("mentions.native.allDates")}
              disabled={disabled}
            >
              {(close, phone) => (
                <UiPeriodEditor
                  phone={phone}
                  value={period}
                  earliest={native.available_dates.date_from ?? period.from}
                  today={native.available_dates.date_to ?? period.to}
                  timezone={timezone}
                  onCancel={close}
                  onApply={(p) => {
                    close();
                    change({ date_from: p.from, date_to: p.to });
                  }}
                />
              )}
            </AdaptiveFilter>
            <AdaptiveFilter
              label={c("compare")}
              value={ref ? formatPeriod(ref, locale) : undefined}
              disabled={disabled}
            >
              {(close, phone) => (
                <UiPeriodEditor
                  phone={phone}
                  value={ref ?? period}
                  compare={compare?.mode ?? "none"}
                  earliest={native.available_dates.date_from ?? period.from}
                  today={native.available_dates.date_to ?? period.to}
                  timezone={timezone}
                  onCancel={close}
                  onApply={(custom, mode) => {
                    close();
                    set({ mode: mode ?? "none", custom });
                  }}
                />
              )}
            </AdaptiveFilter>
          </>
        ) : (
          t("mentions.native.allDates")
        )}
        {native.mention_attributes && (
          <SignalMentionAttributeFilters adaptive workspaceId={workspaceId} disabled={disabled}
            country={f.country_choice ?? ""} focus={f.focus_choice ?? "default"}
            onChange={v => change(v.country !== undefined ? {country_choice:v.country} : {focus_choice:v.focus})}/>
        )}
        {from && to && <SignalDataScopeFilter adaptive brandName={brandName} disabled={disabled}
          coverageFrom={from} coverageThrough={to} mentionCount={count}
          copy={{body:t("mentionFilters.scope"), coverage:t("dataScope.coverage"), mentions:t("dataScope.mentions"),
            eyebrow:t("dataScope.eyebrow"), open:t("dataScope.open")}}/>}
        <AdaptiveFilter label={words("more")} disabled={disabled}
          value={active ? words("more") + " · " + active : undefined}>
          {(close) => <More native={native} change={change} close={close} />}
        </AdaptiveFilter>
      </UiFilterBar>
      <UiChipRow>
        {(f.date_from || f.date_to) && (
          <UiButton disabled={disabled} onClick={() => change({ date_from: null, date_to: null })}>
            {t("mentions.native.allDates")}
          </UiButton>
        )}
        {t("workspaceTopics.workspaceTimezone", { timezone })}
      </UiChipRow>
      </>}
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
