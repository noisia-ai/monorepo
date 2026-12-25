"use client";

import {UiQuestionPicker,UiShareBar,UiSeriesKey} from "../ui/UiQuestion";
import {UiButton, UiChipRow, UiSkeleton, UiStack, UiChart, UiSwitch} from "../ui";
import {seriesColor} from "../ui/UiChart";
import {Card,UiHelp} from "../ui/primitives/surfaces";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { SignalListeningQuestionMetricsV1, SignalListeningStateV1 } from "@noisia/db";
import { listeningDistributionBaseV1, type ClientQuestionTables } from "@/lib/data-os/signal-listening-metrics-reader";
import { signalKeyAsWordsV1 } from "@/lib/data-os/signal-key-as-words";

type Metrics = (SignalListeningQuestionMetricsV1 | ClientQuestionTables) & { contract_version: "signal-listening-metrics-v1" };
const isMissing = (key: string) => /(?:^|[_ -])(?:no[_ -]especificad[oa]|unspecified|not[_ -]specified)$/iu.test(key);
const ratio = (part:number,total:number) => total ? part / total * 100 : 0;

/** Signal: a generic view of any question with options. Distribution, cross with topics and monthly trend. */
export function SignalListeningMetrics({ workspaceId, collected, query = "", topicNames = {}, topicTotals, monthlyVolume }: {
  workspaceId: string;
  collected: number;
  query?: string;
  topicNames?: Record<string, string>;
  topicTotals: Record<string, number>;
  monthlyVolume: { period_start: string; value: number | null }[];
}) {
  const t = useTranslations("Listening.metrics"), locale = useLocale();
  const base = `/api/data-os/signal/${encodeURIComponent(workspaceId)}/listening`;
  const [all, showAll] = useState(false);
  const [unspecified, includeUnspecified] = useState(false);
  const [questions, setQuestions] = useState<SignalListeningStateV1["configuration"]["questions"]>([]);
  const [selected, setSelected] = useState("");
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [failed, setFailed] = useState(false);
  // Reading one question of a large brand takes about half a minute. What was read is kept while the page is open, so
  // going back to a question already seen does not wait again. A page opened again reads again: nothing here gets old.
  const answers = useRef(new Map<string, Metrics>());

  useEffect(() => {
    const controller = new AbortController();
    showAll(false); includeUnspecified(false);
    setQuestions([]); setSelected(""); setMetrics(null); answers.current = new Map();
    void fetch(base, { cache: "no-store", signal: controller.signal }).then(async response => {
      if (!response.ok) return;
      const state = await response.json() as SignalListeningStateV1;
      const active = state.configuration.questions.filter(question => question.active);
      setQuestions(active); setSelected(active[0]?.key ?? "");
    }).catch(() => undefined);
    return () => controller.abort();
  }, [base]);
  useEffect(() => {
    if (!selected) return;
    const kept = answers.current.get(selected), read = answers.current;
    setFailed(false); if(kept)setMetrics(kept);
    if (kept) return;
    const controller = new AbortController();
    void fetch(`${base}/metrics?question=${encodeURIComponent(selected)}${query ? "&" + query : ""}`, { cache: "no-store", signal: controller.signal }).then(async response => {
      if (controller.signal.aborted) return;
      if (!response.ok) { setMetrics(null); setFailed(true); return; }
      const body = await response.json() as Metrics;
      if (controller.signal.aborted) return;
      read.set(selected, body); setMetrics(body);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [base, selected, query]);

  const unclear = useTranslations("SignalV2")("sentiment.unclear");
  const question = questions.find(item => item.key === selected);
  const options = useMemo(() => question?.options.map(option => option.key) ?? [], [question]);
  // An option is stored under its key. A reader gets it as words, with what it means on hover.
  const meaning = useMemo(() => new Map(question?.options.map(option => [option.key, option.definition]) ?? []), [question]);
  const optionName = (key: string) => signalKeyAsWordsV1(key, locale);
  const cross = options.filter(key => unspecified || !isMissing(key));
  const topics = useMemo(() => {
    const rows = new Map<string, Record<string, number>>();
    for (const row of metrics?.by_topic ?? []) if (unspecified || !isMissing(row.option)) rows.set(row.topic_key, { ...rows.get(row.topic_key), [row.option]: row.roots });
    return [...rows].map(([topic_key, counts]) => ({ topic_key, counts, total: Object.values(counts).reduce((sum, value) => sum + value, 0) }))
      .filter(row => row.total > 0).sort((a, b) => b.total - a.total);
  }, [metrics, unspecified]);
  const periods = useMemo(() => {
    const rows = new Map<string, Record<string, number>>();
    for (const row of metrics?.trend ?? []) rows.set(row.period, { ...rows.get(row.period), [row.option]: row.roots });
    return [...rows].map(([period, counts]) => ({ period, counts, total: Object.values(counts).reduce((sum, value) => sum + value, 0) }))
      .sort((a, b) => a.period.localeCompare(b.period)).slice(-18);
  }, [metrics]);
  // A weekly bucket may cross a month boundary. Only the page's daily or
  // monthly series can supply a denominator, and it must cover the same cut.
  const months = useMemo(() => {
    const totals = new Map<string, number>();
    let sum = 0;
    for (const point of monthlyVolume) {
      if (point.value == null || point.value < 0) return null;
      const month = point.period_start.slice(0,7);
      totals.set(month, (totals.get(month) ?? 0) + point.value);
      sum += point.value;
    }
    return sum === collected ? totals : null;
  }, [monthlyVolume, collected]);
  // Nothing to show until the brand defines a question: the widget stays out of the way.
  if (!questions.length) return null;
  const baseCount = metrics ? listeningDistributionBaseV1(metrics, collected) : 0;
  const team = metrics && "answered" in metrics;

  // Keep the entire line in one unit when even one monthly total is missing.
  const monthBase = (row: typeof periods[number]) => team ? row.total : months?.get(row.period.slice(0,7)) ?? 0;
  const trendShares = periods.every(row => monthBase(row) >= row.total && row.total > 0);
  const trendTitle = t(trendShares ? "trend" : "trendCounts");
  const help=(title:string)=>({title,body:t("body"),reading:t(team ? "sharesHelp" : "collectedSharesHelp")});
  const percent=(n:number)=>(n/100).toLocaleString(locale,{style:"percent",maximumFractionDigits:1});
  const section=(title:string)=><h2 className="ui-section-title">{title} <UiHelp content={help(title)}/></h2>;
  const gap = (total: number, known: number) => team ? 0 : Math.max(0, total - known);
  const remainder = gap(baseCount, metrics?.distribution.reduce((sum, item) => sum + item.roots, 0) ?? 0);
  const names=options.map(optionName);
  const missingTrend = trendShares && periods.some(row => gap(monthBase(row), row.total) > 0);
  const tracks = missingTrend ? [...options, null] : options;
  if (missingTrend) names.push(unclear);
  return <UiStack as="section" label={t("title")} gap={4}>
    {section(t("title"))}
    <UiQuestionPicker label={t("question")} questions={questions} selected={selected} onSelect={key=>{setSelected(key);showAll(false);includeUnspecified(false);}}/>
    {failed ? <p role="alert">{t("unavailable")}</p> :
      !metrics || metrics.question_key!==selected ? <Card><UiSkeleton label={t("question")} lines={6}/></Card> :
      !baseCount || !metrics.distribution.length ? <p>{t("empty")}</p> : <>
      {"answered" in metrics ? <p className="ui-secondary">{t(question?.scope === "all" ? "scopeAll" : "scopeConsumer", { count: metrics.answered.toLocaleString(locale) })}</p> : null}
      {section(t("distribution"))}
      <Card><UiStack gap={4}>
        {metrics.distribution.map(row=><UiShareBar key={row.option} name={optionName(row.option)}
          definition={meaning.get(row.option)} series={Math.max(0,options.indexOf(row.option))} count={row.roots} total={baseCount}/>)}
        {remainder > 0 && <UiShareBar name={unclear} series={options.length} count={remainder} total={baseCount}/>}
      </UiStack></Card>
      {metrics.by_topic.length>0 && <>
        {section(t("byTopic"))}
        {options.some(isMissing) && <UiSwitch label={t("unspecified")} checked={unspecified} onChange={includeUnspecified}/>}
        {topics.length ? <UiSeriesKey names={cross.map(optionName)} series={cross.map(key=>options.indexOf(key))}/> : <p>{t("empty")}</p>}
        {(all ? topics : topics.slice(0,5)).map(row=>{
          const title=topicNames[row.topic_key] ?? signalKeyAsWordsV1(row.topic_key, locale);
          const total = team ? row.total : topicTotals[row.topic_key];
          const shares = total !== undefined && total >= row.total;
          const rows=cross.map(option=>{
            const count=row.counts[option]??0;
            return {name:optionName(option),color:seriesColor(options.indexOf(option)),value:shares ? ratio(count,total) : count};
          });
          if (shares && gap(total, row.total) > 0) rows.push({
            name: unclear, color: seriesColor(options.length), value: ratio(total - row.total, total)
          });
          return <Card key={row.topic_key} title={title} help={help(t("byTopic"))}>
            {shares && <UiChart label={title} plot={{kind:"stacked",rows,percent:true}}/>}
            <span className="ui-secondary">{rows.map(r=>r.name+" "+(shares ? percent(r.value) : r.value.toLocaleString(locale))).join(" · ")}</span>
          </Card>;
        })}
        {topics.length > 5 && <UiChipRow><UiButton expanded={all} onClick={()=>showAll(!all)}>
          {all ? t("fewer") : t("allTopics",{count:topics.length})}
        </UiButton></UiChipRow>}
      </>}
      {periods.length>1 && <>
        {section(trendTitle)}
        <Card><UiStack>
          <UiSeriesKey names={names}/>
          <UiChart label={trendTitle} plot={{kind:"line",labels:periods.map(row=>row.period.slice(0,7)), tracks:tracks.map((option,i)=>({
            name:names[i]!,format:trendShares ? percent : undefined,data:periods.map(row=>{
              const count=option === null ? gap(monthBase(row), row.total) : row.counts[option]??0;
              if (!trendShares) return count;
              return ratio(count, monthBase(row));
            })
          }))}}/>
        </UiStack></Card>
      </>}
    </>}
  </UiStack>;
}
