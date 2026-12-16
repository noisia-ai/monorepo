"use client";

import {UiQuestionPicker,UiShareBar,UiSeriesKey} from "../ui/UiQuestion";
import {UiSkeleton, UiStack, UiChart} from "../ui";
import {Card,UiHelp} from "../ui/primitives/surfaces";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { SignalListeningQuestionMetricsV1, SignalListeningStateV1 } from "@noisia/db";
import { listeningDistributionBaseV1, type ClientQuestionTables } from "@/lib/data-os/signal-listening-metrics-reader";
import { signalKeyAsWordsV1 } from "./signal-display-text";

type Metrics = (SignalListeningQuestionMetricsV1 | ClientQuestionTables) & { contract_version: "signal-listening-metrics-v1" };
const ratio = (part:number,total:number) => total ? part / total * 100 : 0;

/** Signal: a generic view of any question with options. Distribution, cross with topics and monthly trend. */
export function SignalListeningMetrics({ workspaceId, query = "", topicNames = {} }: { workspaceId: string; query?: string; topicNames?: Record<string, string> }) {
  const t = useTranslations("Listening.metrics"), locale = useLocale();
  const base = `/api/data-os/signal/${encodeURIComponent(workspaceId)}/listening`;
  const [questions, setQuestions] = useState<SignalListeningStateV1["configuration"]["questions"]>([]);
  const [selected, setSelected] = useState("");
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [failed, setFailed] = useState(false);
  // Reading one question of a large brand takes about half a minute. What was read is kept while the page is open, so
  // going back to a question already seen does not wait again. A page opened again reads again: nothing here gets old.
  const answers = useRef(new Map<string, Metrics>());

  useEffect(() => {
    const controller = new AbortController();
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

  const question = questions.find(item => item.key === selected);
  const options = useMemo(() => question?.options.map(option => option.key) ?? [], [question]);
  // An option is stored under its key. A reader gets it as words, with what it means on hover.
  const meaning = useMemo(() => new Map(question?.options.map(option => [option.key, option.definition]) ?? []), [question]);
  const optionName = (key: string) => signalKeyAsWordsV1(key, locale);
  const topics = useMemo(() => {
    const rows = new Map<string, Record<string, number>>();
    for (const row of metrics?.by_topic ?? []) rows.set(row.topic_key, { ...rows.get(row.topic_key), [row.option]: row.roots });
    return [...rows].map(([topic_key, counts]) => ({ topic_key, counts, total: Object.values(counts).reduce((sum, value) => sum + value, 0) }))
      .sort((a, b) => b.total - a.total).slice(0, 12);
  }, [metrics]);
  const periods = useMemo(() => {
    const rows = new Map<string, Record<string, number>>();
    for (const row of metrics?.trend ?? []) rows.set(row.period, { ...rows.get(row.period), [row.option]: row.roots });
    return [...rows].map(([period, counts]) => ({ period, counts, total: Object.values(counts).reduce((sum, value) => sum + value, 0) }))
      .sort((a, b) => a.period.localeCompare(b.period)).slice(-18);
  }, [metrics]);
  // Nothing to show until the brand defines a question: the widget stays out of the way.
  if (!questions.length) return null;
  const answered = metrics ? listeningDistributionBaseV1(metrics) : 0;

  const help=(title:string)=>({title,body:t("body"),reading:t("sharesHelp")});
  const percent=(n:number)=>(n/100).toLocaleString(locale,{style:"percent",maximumFractionDigits:1});
  const section=(title:string)=><h2 className="ui-section-title">{title} <UiHelp content={help(title)}/></h2>;
  const names=options.map(optionName);
  return <UiStack as="section" label={t("title")} gap={4}>
    {section(t("title"))}
    <UiQuestionPicker label={t("question")} questions={questions} selected={selected} onSelect={setSelected}/>
    {failed ? <p role="alert">{t("unavailable")}</p> :
      !metrics || metrics.question_key!==selected ? <Card><UiSkeleton label={t("question")} lines={6}/></Card> :
      answered === 0 ? <p>{t("empty")}</p> : <>
      {"answered" in metrics ? <p className="signal-v2-listening__note">{t(question?.scope === "all" ? "scopeAll" : "scopeConsumer", { count: metrics.answered.toLocaleString(locale) })}</p> : null}
      {section(t("distribution"))}
      <Card><UiStack gap={4}>
        {metrics.distribution.map(row=><UiShareBar key={row.option} name={optionName(row.option)}
          definition={meaning.get(row.option)} count={row.roots} total={answered}/>)}
      </UiStack></Card>
      {topics.length>0 && <>
        {section(t("byTopic"))}
        <UiSeriesKey names={names}/>
        {topics.map(row=>{
          const title=topicNames[row.topic_key] ?? signalKeyAsWordsV1(row.topic_key, locale);
          const rows=options.map((option,i)=>({name:names[i]!,value:ratio(row.counts[option]??0,row.total)}));
          return <Card key={row.topic_key} title={title} help={help(t("byTopic"))}>
            <UiChart label={title} plot={{kind:"stacked",rows}}/>
            <span className="ui-secondary">{rows.map(r=>r.name+" "+percent(r.value)).join(" · ")}</span>
          </Card>;
        })}
      </>}
      {periods.length>0 && <>
        {section(t("trend"))}
        <Card><UiStack>
          <UiSeriesKey names={names}/>
          <UiChart label={t("trend")} plot={{kind:"line",labels:periods.map(row=>row.period.slice(0,7)), tracks:options.map((option,i)=>({
            name:names[i]!,format:percent,data:periods.map(row=>ratio(row.counts[option]??0,row.total))
          }))}}/>
        </UiStack></Card>
      </>}
    </>}
  </UiStack>;
}
